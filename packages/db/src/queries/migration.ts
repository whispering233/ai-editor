// @whispering233/ai-editor-db schema 演进：`user_version` 三态分流（匹配 / 未来版本拒绝 / 旧版本迁移或重建）与全新空库短路的**单源口径** = docs/design/10-data-model.md §7。
// 触发点 = `ensureSchemaCompatible`（open 时检测）；`project.json` 的 `schema_version` 只管 JSON 结构、**不参与重建判定**。

import Database from "better-sqlite3";
import { copyFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { createTables, getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { OUTLINE_FILE_NAME, writeOutlineFile } from "../storage/outline.js";
import { MIGRATIONS, type Migration, type MigrationContext } from "../migrations/index.js";

/** data.db 文件名（项目根目录，与 server middleware 的常量一致） */
export const DATA_DB_FILE_NAME = "data.db";

/** 删库重建的结果（供上层 open 流程提示客户端）。三种 `rebuilt: false` 形态：版本匹配、前向迁移（`migrated: true`）、
 * **全新空库对齐版本号**（`migrated` / `fromVersion` 缺省、`backups` 空）——上层只在 `rebuilt`/`migrated` 为真时附提示。 */
export interface MigrationResult {
 /** 是否发生了删库重建 */
  rebuilt: boolean;
 /** 是否发生了前向迁移（有迁移路径的旧版本经 runMigrations 升级） */
  migrated?: boolean;
 /** 重建/迁移前的旧版本号（rebuilt/migrated 时有值） */
  fromVersion?: number;
 /** 重建/迁移后的版本号（恒等于 SCHEMA_VERSION） */
  toVersion: number;
 /** 重建/迁移产生的备份文件绝对路径（data.db.v{n}.bak / outline.json.v{n}.bak / 迁移快照） */
  backups: string[];
}

/** 重建流程的返回：新连接 + 结果（见 rebuildProjectStorage 注释） */
export interface RebuildOutput {
 /** 重建后的有效连接（旧连接已关闭）；未重建时为原连接 */
  db: Db;
  result: MigrationResult;
}

/** data.db user_version 高于当前程序版本（拒绝打开专用错误）：用户装新版后回退旧版时，按「不匹配即重建」会把数据
 * 重建清零（备份只配合旧版本回滚，普通用户不可自救）⇒ 改为拒绝打开，**不触发任何重建/备份/写操作**，数据文件原封
 * 不动；上层（server open 路由）转 409 提示升级程序。独立于 import 侧的 SCHEMA_VERSION_MISMATCH（备份导入校验）。 */
export class SchemaVersionError extends Error {
 /** 项目 data.db 的实际 user_version（未来版本） */
  readonly version: number;
 /** 当前程序支持的版本 */
  readonly current: number;
  constructor(version: number, current: number) {
    super(`项目 data.db 版本 (${version}) 高于当前程序版本 (${current})，请升级程序后打开`);
    this.name = "SchemaVersionError";
    this.version = version;
    this.current = current;
  }
}

// ============ 全新空库判据 ===========

/** 库内 schema 快照（比对用，见 docs/design/10-data-model.md §7）：`objects` = 规范化后的 `type:name:sql` 清单（SQLite 把 CREATE 原文存入 `sqlite_master`、会去掉 `IF NOT EXISTS`，**两侧同规则**折叠空白 + 小写）；`tables` = 表名清单（空库判据的检查对象，**不硬编码表名**）。 */
interface SchemaSnapshot {
  objects: string[];
  tables: string[];
}

/** schema 文本规范化（比对用：空白折叠 + 小写） */
function normalizeSqlText(sql: string): string {
  return sql.replace(/\s+/g, " ").trim().toLowerCase();
}

/** 读取库内 schema 快照（排除 sqlite_* 内部对象；ORDER BY 保证两侧顺序一致） */
function readSchemaSnapshot(db: Db): SchemaSnapshot {
  const rows = db
    .prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")
    .all() as Array<{ type: string; name: string; sql: string | null }>;
  return {
    objects: rows.map((r) => `${r.type}:${r.name}:${normalizeSqlText(r.sql ?? "")}`),
    tables: rows.filter((r) => r.type === "table").map((r) => r.name),
  };
}

/** 当前 DDL 的 schema 快照：内存库现建一份（与 openDatabase 建出的空库同源） */
function currentSchemaSnapshot(): SchemaSnapshot {
  const reference = new Database(":memory:");
  try {
    createTables(reference);
    return readSchemaSnapshot(reference);
  } finally {
    reference.close();
  }
}

/** 「全新空库」判据（docs/design/10-data-model.md §7 的短路条款）：**表结构 = 当前 DDL** 且**所有业务表无行** ⇒ 只需对齐版本号。
 * **有意的保守边界**：表结构不符（旧 CHECK / 缺列 / 遗留表）或有数据行 → **不**判为全新空库，仍走重建兜底（否则会把旧结构当新库写版本号，后续写入撞 CHECK）。 */
function isEmptyFreshLibrary(db: Db): boolean {
  const current = currentSchemaSnapshot();
  const actual = readSchemaSnapshot(db);
  if (actual.objects.join("\n") !== current.objects.join("\n")) return false;
  return current.tables.every((table) => {
    // 插值仅来自 currentSchemaSnapshot() 的 sqlite_master 表名（内存库现建本仓 DDL 的产物，非请求输入）⇒ 无注入面
    // pi-lens-ignore: sql-injection
    const row = db.prepare(`SELECT COUNT(*) AS c FROM "${table}"`).get() as { c: number };
    return row.c === 0;
  });
}

/** schema 版本检测 + 对齐的高层入口（open 流程调用）：三态分流与短路条款**单源** = docs/design/10-data-model.md §7（迁移集可经 `opts.migrations` 注入，测试用）。
 * `user_version` 高于程序版本时**拒绝打开**：关闭连接并抛 `SchemaVersionError`，**不触发任何重建 / 备份 / 写操作**（数据原封不动，无句柄泄漏）；迁移失败时版本停在前一迁移后（快照保留）。 */
export function ensureSchemaCompatible(
  db: Db,
  dir: string,
  dbPath: string,
  opts: { migrations?: readonly Migration[] } = {},
): RebuildOutput {
  const current = getUserVersion(db);
  if (current === SCHEMA_VERSION) {
    return { db, result: { rebuilt: false, toVersion: SCHEMA_VERSION, backups: [] } };
  }
 // 未来版本拒绝打开（先关连接防句柄泄漏，再抛错；数据文件零触碰）
  if (current > SCHEMA_VERSION) {
    closeDatabase(db);
    throw new SchemaVersionError(current, SCHEMA_VERSION);
  }
 // 旧版本——全新空库先短路，否则有迁移路径 → 前向迁移，无路径 → 重建兜底
  if (current === 0 && isEmptyFreshLibrary(db)) {
 /* 缺 data.db 的书由 openDatabase 就地建出空库：无数据可迁、无数据可备——
 * 只写版本号；**不重建、不备份、不碰 outline.json**（旧逻辑会把有内容的大纲重置为空树）*/
    setUserVersion(db, SCHEMA_VERSION);
    return { db, result: { rebuilt: false, toVersion: SCHEMA_VERSION, backups: [] } };
  }
  if (hasMigrationPath(current, SCHEMA_VERSION, opts.migrations ?? MIGRATIONS)) {
    try {
      const { snapshot } = runMigrations(db, {
        migrations: opts.migrations ?? MIGRATIONS,
        targetVersion: SCHEMA_VERSION,
        dbPath,
        projectRoot: dir, // 写文件类迁移（006 会话导出）需要项目目录
      });
      return {
        db,
        result: {
          rebuilt: false,
          migrated: true,
          fromVersion: current,
          toVersion: SCHEMA_VERSION,
          backups: snapshot === null ? [] : [snapshot],
        },
      };
    } catch (err) {
 // ora-3 S2：迁移中途失败 → 关闭本次打开的连接（对比 拒绝分支与重建分支
 // 均关连接；迁移失败语义 = open 未生效，不留句柄）后 rethrow
      closeDatabase(db);
      throw err;
    }
  }
  return rebuildProjectStorage(db, dir, dbPath, current);
}

/** 判定 (fromVersion, targetVersion] 内是否有**连续迁移链**（纯函数）：每个版本号都恰好有迁移条目 → true。
 * 连续性是硬要求——跳版本迁移意味着中间版本的数据形态未经处理，**不得**走迁移路径。 */
export function hasMigrationPath(
  fromVersion: number,
  targetVersion: number,
  migrations: readonly Migration[] = MIGRATIONS,
): boolean {
 // from >= target 无迁移需求（相等/未来版本由调用方分支处理），视为「无需求即有路径」
  if (fromVersion >= targetVersion) return true;
  for (let v = fromVersion + 1; v <= targetVersion; v++) {
    if (!migrations.some((m) => m.version === v)) return false;
  }
  return true;
}

/** 前向执行缺失的增量迁移（快照 / 每迁移一事务 / 失败回滚口径见 docs/design/10-data-model.md §7）：`up(db, ctx)` + `setUserVersion` 原子提交 ⇒ 迁移成功即版本已写、失败版本未变。
 * **写文件类迁移的文件写入不在事务回滚范围内**——只能靠幂等收敛（按表内容整文件重写），详见迁移文件注释。 */
export function runMigrations(
  db: Db,
  opts: {
    migrations?: readonly Migration[];
    targetVersion?: number;
    dbPath?: string;
    projectRoot?: string;
  } = {},
): { applied: Migration[]; snapshot: string | null } {
  const migrations = (opts.migrations ?? MIGRATIONS).slice().sort((a, b) => a.version - b.version);
  const targetVersion = opts.targetVersion ?? SCHEMA_VERSION;
  const fromVersion = getUserVersion(db);
  const pending = migrations.filter((m) => m.version > fromVersion && m.version <= targetVersion);
  if (pending.length === 0) return { applied: [], snapshot: null };

 // 1. 迁移前快照（整批一次）：checkpoint 把 WAL 合并进主文件（连接打开期间写入的数据
 // 在 WAL 中，直接复制主文件会缺数据）→ 复制带时间戳快照
  let snapshot: string | null = null;
  if (opts.dbPath !== undefined) {
    checkpointWal(db);
    snapshot = snapshotDbFile(opts.dbPath, fromVersion);
  }

 // 2. 逐个执行（每迁移一个事务，up + setUserVersion 原子）
  const ctx: MigrationContext = { projectRoot: opts.projectRoot ?? "" };
  const applied: Migration[] = [];
  for (const m of pending) {
    db.transaction(() => {
      m.up(db, ctx);
      setUserVersion(db, m.version);
    })();
    applied.push(m);
  }
  return { applied, snapshot };
}

/** 迁移前快照 data.db → `data.db.v{n}.{YYYYMMDDHHmmssSSSZ}.bak`：复用 rebuild 备份的复制语义（copyFileSync 复制主文件），
 * 命名带 UTC 时间戳（含毫秒：20260804T173000.123Z）——同版本多次迁移/重试各自留档，不覆盖。 WAL 一致性同 backupDbFile：调用方需先 checkpoint（runMigrations 已做）。 */
export function snapshotDbFile(dbPath: string, fromVersion: number): string {
  const ts = new Date().toISOString().replace(/[-:]/g, ""); // 20260804T173000.123Z（保留毫秒）
  const backupPath = `${dbPath}.v${fromVersion}.${ts}.bak`;
  copyFileSync(dbPath, backupPath);
  return backupPath;
}

/** WAL checkpoint（TRUNCATE）：把 WAL 内容合并回主文件并截断（busy>0 说明有其他连接在写——MVP 单进程单连接，不检查）。
 * 供**导出前**调用—— 保证 data.db 主文件为完整快照，导出 zip 内的 data.db 无需附带 -wal/-shm。 */
export function checkpointWal(db: Db): void {
  db.pragma("wal_checkpoint(TRUNCATE)");
}

/**
 * 删库重建全流程（checkpoint + 关连接 → 备份 data.db / outline.json 为 `.v{n}.bak` → 删旧库 → 重建空库 → 重置 outline.json）：语义见 docs/design/10-data-model.md §7。
 * 步骤 4 与 5 之间崩溃 = 盘上无 data.db、下次 open 自动重建（旧库已留档）；.bak 名字不带时间戳 ⇒ 同版本号重复重建会覆盖旧份（MVP 接受）。
 */
export function rebuildProjectStorage(db: Db, dir: string, dbPath: string, oldVersion: number): RebuildOutput {
 // 1. WAL 合并回主文件后关闭连接（busy>0 说明有其他连接在写——MVP 单进程单连接，不检查）
  checkpointWal(db);
  closeDatabase(db);

 // 2/3. 备份（复制而非 rename：原文件在重建流程中继续使用/删除）
  const dbBackup = backupDbFile(dbPath, oldVersion);
  const outlineBackup = backupOutlineFile(dir, oldVersion);

 // 4. 删除旧库文件（含 WAL/SHM 伴生文件）
  rmSync(dbPath, { force: true });
  rmSync(`${dbPath}-wal`, { force: true });
  rmSync(`${dbPath}-shm`, { force: true });

 // 5. 重建空库并写版本号（openDatabase 自动建表 + WAL + synchronous=FULL）
  const fresh = openDatabase(dbPath);
  setUserVersion(fresh, SCHEMA_VERSION);

 // 6. 重置 outline.json 为最小空树（顶层 schema_version 同步写入）
  const emptyTree: OutlineFileTree = { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] };
  writeOutlineFile(dir, emptyTree);

  const backups = [dbBackup, ...(outlineBackup === null ? [] : [outlineBackup])];
  return {
    db: fresh,
    result: { rebuilt: true, fromVersion: oldVersion, toVersion: SCHEMA_VERSION, backups },
  };
}

/** 备份 data.db 主文件 → `data.db.v{n}.bak`（带版本号、**不覆盖旧备份**）：调用方**必须**在连接关闭前先做 `wal_checkpoint(TRUNCATE)`（`rebuildProjectStorage` 已做）——checkpoint 后主文件即完整快照，`-wal/-shm` 已合并，无需复制。 */
export function backupDbFile(dbPath: string, oldVersion: number): string {
  const backupPath = `${dbPath}.v${oldVersion}.bak`;
  copyFileSync(dbPath, backupPath);
  return backupPath;
}

/** 备份 outline.json → `outline.json.v{n}.bak`（重建时同步重置并留档）：用**复制**而非 rename——复制保留原始字节，rename 会把原文件移走、与「随后重置为空树」相斥。
 * 文件不存在（异常状态）→ 跳过备份返回 null，重置仍照常执行。 */
export function backupOutlineFile(dir: string, oldVersion: number): string | null {
  const src = join(dir, OUTLINE_FILE_NAME);
  if (!existsSync(src)) return null;
  const backupPath = join(dir, `${OUTLINE_FILE_NAME}.v${oldVersion}.bak`);
  copyFileSync(src, backupPath);
  return backupPath;
}
