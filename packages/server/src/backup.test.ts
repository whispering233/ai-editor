// 自动备份与恢复测试（B2.2 + B2.5）：
// 备份管道（有变更才备份/同毫秒去重/保留策略）、备份管理端点（列表/立即备份/restore）、
// 定时器生命周期（open 启/close 停/无变更跳过）；自定义名称/命名唯一化（旧命名不解析 + 开项目兜底备份）
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { zipSync } from "fflate";
import type { OutlineFileTree, ProjectFileConfig } from "@whispering233/ai-editor-shared";
import { parseBackupFileName } from "@whispering233/ai-editor-shared";
import {
  AGENTS_FILE_NAME,
  closeDatabase,
  createEntity,
  createPracticePiece,
  createPracticeSample,
  DATA_DB_FILE_NAME,
  listPracticePieces,
  listPracticeSamples,
  openDatabase,
  OUTLINE_FILE_NAME,
  PROJECT_FILE_NAME,
  readAgentsFile,
  readProjectFile,
  SCHEMA_VERSION,
  setUserVersion,
  writeAgentsFile,
  writeOutlineFile,
  writeProjectFile,
} from "@whispering233/ai-editor-db";
import { errorHandler } from "./middleware/error.js";
import { defaultDeviceName } from "./device-name.js";
import { initCloudState, writeCloudConfig } from "./cloud/state.js";
import { HttpError } from "./middleware/error.js";
import {
  closeProject,
  getCurrentProject,
  setCurrentProject,
} from "./project-context.js";
import { originCheckMiddleware } from "./origin-check.js";
import { projectRoutes } from "./routes/project.js";
import { setProjectRoot } from "./workspace.js";
import { beginActiveChat } from "./chat-runtime.js";
import { BACKUPS_DIR_NAME, createBackupZip, ensureParseableBackup, isAllowedBackupEntry, listBackups, maybeAutoBackup, pruneBackups, renameBackup, validateBackupPackage, writeBackup, writeProjectFilesFromBackup, writeRawBackupFile } from "./backup.js";
import { unzipSync } from "fflate";

/** 旧会话格式（v1 扁平 JSONL）夹具写入：备份管道只按目录条目处理 sessions/，与文件内容格式无关 */
function legacySessionsDir(root: string): string {
  return join(root, "sessions");
}

function appendLegacySessionMessage(
  root: string,
  sessionId: string,
  row: { id: string; role: string; content?: string | null; created_at: string },
): void {
  mkdirSync(legacySessionsDir(root), { recursive: true });
  const file = join(legacySessionsDir(root), `${sessionId}.jsonl`);
  if (!existsSync(file)) {
    writeFileSync(
      file,
      `${JSON.stringify({ type: "session", version: 1, id: sessionId, created_at: row.created_at })}\n`,
    );
  }
  appendFileSync(
    file,
    `${JSON.stringify({ type: "message", id: row.id, role: row.role, content: row.content ?? null, created_at: row.created_at })}\n`,
  );
}

/** 读旧会话文件的消息行（跳过 header 行/空行） */
function readLegacySessionLines(root: string, sessionId: string): Array<Record<string, unknown>> {
  const file = join(legacySessionsDir(root), `${sessionId}.jsonl`);
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .slice(1)
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

const HOST_HEADERS = { host: "127.0.0.1:3456" }; // 来源校验 host 白名单
const T0 = "2026-08-01T10:00:00Z";

let tmpRoot: string;
const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = mkdtempSync(join(tmpRoot, "bk-"));
  tmpDirs.push(dir);
  return dir;
}

/** 组装带中间件的测试 app */
function buildApp(): Hono {
  const app = new Hono();
  app.onError(errorHandler());
  app.use("*", originCheckMiddleware());
  app.route("/api/v1/project", projectRoutes);
  return app;
}

/** 合法项目配置（手工构造；缺省不含 backup_frequency_minutes——读侧兜底 10） */
function makeConfig(id: string, name: string): ProjectFileConfig {
  return {
    id,
    name,
    language: "zh",
    schema_version: SCHEMA_VERSION,
    current_position: null,
    created_at: T0,
    updated_at: T0,
  };
}

/** 含非软删/软删节点的正常大纲（供 initProjectDir 与恢复断言用） */
function makeOutlineTree(): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "第一卷",
        updated_at: T0,
        children: [
          {
            id: "ch-1",
            type: "chapter",
            title: "第一章",
            updated_at: T0,
            children: [{ id: "sc-1", type: "scene", title: "场景一", updated_at: T0 }],
          },
        ],
      },
    ],
  };
}

/** 构造「正常（版本匹配）项目」：project.json + outline.json + data.db（user_version=SCHEMA_VERSION） */
function initProjectDir(dir: string, config: ProjectFileConfig, outline: OutlineFileTree = makeOutlineTree()): void {
  mkdirSync(dir, { recursive: true });
  writeProjectFile(dir, config);
  writeOutlineFile(dir, outline);
  const db = openDatabase(join(dir, DATA_DB_FILE_NAME));
  setUserVersion(db, SCHEMA_VERSION);
  closeDatabase(db);
}

/** 手工打包一本书目录三文件为 zip（造「包内 kind ≠ 目标工作区」等异构恢复场景用） */
function bookZipBytes(dir: string): Uint8Array {
  return zipSync({
    [PROJECT_FILE_NAME]: readFileSync(join(dir, PROJECT_FILE_NAME)),
    [OUTLINE_FILE_NAME]: readFileSync(join(dir, OUTLINE_FILE_NAME)),
    [DATA_DB_FILE_NAME]: readFileSync(join(dir, DATA_DB_FILE_NAME)),
  });
}

/** 三文件 sha256（判据「三文件内容不变」的比对口径：逐文件字节指纹；**不比字节绝对性**——类型校验在覆盖前快照之后，快照的 wal_checkpoint 会重写 data.db 字节） */
function threeFileSha256(dir: string): Record<string, string> {
  const digest = (file: string): string => createHash("sha256").update(readFileSync(join(dir, file))).digest("hex");
  return {
    [PROJECT_FILE_NAME]: digest(PROJECT_FILE_NAME),
    [OUTLINE_FILE_NAME]: digest(OUTLINE_FILE_NAME),
    [DATA_DB_FILE_NAME]: digest(DATA_DB_FILE_NAME),
  };
}

/** 本用例开过的项目：open 会替换单例，前一个若不再关就是句柄泄漏（Windows 上临时目录删不掉） */
const openedProjects: NonNullable<ReturnType<typeof getCurrentProject>>[] = [];

/** open 一个项目并返回测试 app（setCurrentProject 联动启动自动备份调度） */
async function openProject(dir: string): Promise<Hono> {
  const app = buildApp();
  const res = await app.request("/api/v1/project/open", {
    method: "POST",
    headers: HOST_HEADERS,
    body: JSON.stringify({ path: dir }),
  });
  expect(res.status).toBe(200);
  const opened = getCurrentProject();
  if (opened !== null) openedProjects.push(opened);
  return app;
}

/** 当前项目 .backups/ 下可解析的备份文件名列表（按文件名升序 = 时间升序） */
function backupFileNames(dir: string): string[] {
  let files: string[];
  try {
    files = readdirSync(join(dir, BACKUPS_DIR_NAME));
  } catch {
    return []; // .backups/ 不存在
  }
  return files.filter((f) => parseBackupFileName(f) !== null).sort();
}

/** 唯一格式假备份名（列表/保留策略/改名只解析文件名，不读 zip 内容）：`i` = 秒序（同日递增 = 时间递增） */
function fakeBackupName(i: number): string {
  return `20260813-${String(i).padStart(6, "0")}000-自动-设备-人物0-设定0-章0.zip`;
}

/** .backups/ 最新备份时间（文件名解析） */
function latestBackupTime(dir: string): Date {
  const names = backupFileNames(dir);
  expect(names.length).toBeGreaterThan(0);
  return (parseBackupFileName(names[names.length - 1]) as NonNullable<ReturnType<typeof parseBackupFileName>>).time; // 升序取最后一个
}

beforeEach(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), "ai-editor-backup-"));
  setCurrentProject(null);
  setProjectRoot(null);
});

afterEach(() => {
  vi.useRealTimers(); // 复位 fake timers（部分用例使用）
  for (const project of openedProjects.splice(0)) closeProject(project);
  const cur = getCurrentProject();
  if (cur !== null) {
    closeProject(cur);
    setCurrentProject(null);
  }
  setProjectRoot(null);
  for (const dir of tmpDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

// ============ maybeAutoBackup（有变更才备份） ============

describe("maybeAutoBackup（有变更才备份）", () => {
  it(".backups/ 为空 → 备份；随后无变更 → 跳过（不产生垃圾备份）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, { ...makeConfig("proj-m", "变更判定"), backup_frequency_minutes: 5 });
    await openProject(dir);
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;

    expect(maybeAutoBackup(project)).toBe(true); // 首次：无上次备份时刻 → 需要备份
    expect(backupFileNames(dir)).toHaveLength(1);

    expect(maybeAutoBackup(project)).toBe(false); // 三文件 mtime 未变 → 跳过
    expect(backupFileNames(dir)).toHaveLength(1);
  });

  it("任一文件 mtime 晚于上次备份时刻 → 备份（mtime 判定，1s 容差内不误报）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, { ...makeConfig("proj-m2", "变更判定"), backup_frequency_minutes: 5 });
    await openProject(dir);
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;
    maybeAutoBackup(project);

 // 备份完成后 checkpoint 刷新了 data.db mtime（毫秒，落在文件名秒时间 + 1s 容差内）
 // → 不误判为变更
    expect(maybeAutoBackup(project)).toBe(false);

 // 用户修改 outline.json：mtime 置为「上次备份时刻 + 2s」（超出 1s 容差）→ 判定有变更
    const last = latestBackupTime(dir);
    const later = new Date(last.getTime() + 2000);
    utimesSync(join(dir, OUTLINE_FILE_NAME), later, later);
    expect(maybeAutoBackup(project)).toBe(true);
    expect(backupFileNames(dir)).toHaveLength(2);
  });

  it("频率关闭（null / 0 / 非枚举值）→ 不备份（B2.1 疑问裁决 2：读侧非枚举按关闭）", async () => {
    for (const freq of [null, 0, 7]) {
      const dir = makeTmpDir();
      initProjectDir(dir, { ...makeConfig("proj-off", "关闭备份"), backup_frequency_minutes: freq });
      await openProject(dir);
      const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;
      expect(maybeAutoBackup(project)).toBe(false);
      expect(backupFileNames(dir)).toHaveLength(0);
    }
  });

  it("仅 data.db-wal 变更触发备份（F2：WAL 模式下普通写事务只追加 -wal 伴生文件、主文件 mtime 不动）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, { ...makeConfig("proj-wal", "wal 变更"), backup_frequency_minutes: 5 });
    await openProject(dir);
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;

    expect(maybeAutoBackup(project)).toBe(true); // 首备（.backups/ 为空）
    expect(backupFileNames(dir)).toHaveLength(1);

 // 模拟 WAL 写入：-wal 文件 mtime 置为「上次备份 + 2s」（超出 1s 容差；三主文件不碰）
    const walPath = join(dir, `${DATA_DB_FILE_NAME}-wal`);
    writeFileSync(walPath, ""); // 确保 wal 存在（SQLite 连接打开时可能尚无 wal 文件）
    const later = new Date(latestBackupTime(dir).getTime() + 2000);
    utimesSync(walPath, later, later);
    expect(maybeAutoBackup(project)).toBe(true); // 检测到 wal 变更 → 备份
    expect(backupFileNames(dir)).toHaveLength(2);
 // 备份管道 wal_checkpoint(TRUNCATE) 已把 wal mtime 刷新到备份时刻（容差内）→ 不持续误报；
 // 空 wal 文件（0 字节）存在且 mtime ≈ 备份时刻 → 判定无变更（wal 缺失语义见下用例）
    expect(maybeAutoBackup(project)).toBe(false);
    expect(backupFileNames(dir)).toHaveLength(2);
  });

  // Windows 上不能删「仍被打开连接」的 WAL（句柄占着 ⇒ EPERM），该场景本机无法构造 ⇒ 跳过。
  // 语义本身由「无未 checkpoint 的写不产生垃圾备份」这条在 Linux CI 上守。
  it.skipIf(process.platform === "win32")("data.db-wal 缺失 ≠ 变更（F2：无未 checkpoint 的写属正常状态，不产生垃圾备份）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, { ...makeConfig("proj-wal-miss", "wal 缺失"), backup_frequency_minutes: 5 });
    await openProject(dir);
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;

    expect(maybeAutoBackup(project)).toBe(true); // 首备
    expect(backupFileNames(dir)).toHaveLength(1);

 // 删除 wal 文件（期间无任何 DB 操作，SQLite 不会重建路径）→ 判定无变更
    rmSync(join(dir, `${DATA_DB_FILE_NAME}-wal`), { force: true });
    expect(maybeAutoBackup(project)).toBe(false);
    expect(backupFileNames(dir)).toHaveLength(1);
  });

  it("sessions/ 内文件新增与删除都**不**触发备份（纯本地目录，不进任何 zip）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, { ...makeConfig("proj-dir-del", "目录删除"), backup_frequency_minutes: 5 });
    await openProject(dir);
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;

    expect(maybeAutoBackup(project)).toBe(true); // 首备
    expect(backupFileNames(dir)).toHaveLength(1);

 // 造一份本地会话文件（含目录自身 mtime 前移，删除场景的检出依据）：显式置 mtime（避开 1s 容差）
    const sessDir = join(dir, "sessions");
    mkdirSync(sessDir, { recursive: true });
    writeFileSync(join(sessDir, "sess_a.jsonl"), "{}\n");
    const added = new Date(latestBackupTime(dir).getTime() + 2000);
    utimesSync(join(sessDir, "sess_a.jsonl"), added, added);
    utimesSync(sessDir, added, added);
    expect(maybeAutoBackup(project)).toBe(false); // 新增文件不产生备份
    expect(backupFileNames(dir)).toHaveLength(1);

 // 删除该文件：只有 sessions/ 目录自身 mtime 变化 → 仍不触发
    rmSync(join(sessDir, "sess_a.jsonl"));
    const removed = new Date(latestBackupTime(dir).getTime() + 4000);
    utimesSync(sessDir, removed, removed);
    expect(maybeAutoBackup(project)).toBe(false);
    expect(backupFileNames(dir)).toHaveLength(1);
  });
});

// ============ writeBackup / 保留策略 ============

describe("writeBackup 与保留策略", () => {
  it("同毫秒连续备份不覆盖：文件名时间戳 +1 毫秒去重（保持 <YYYYMMDD-HHmmssSSS>.zip 格式）", () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-dedup", "去重"));
 // 固定系统时间：两次 writeBackup 落在同一毫秒 → 第二个文件名 +1ms
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 7, 13, 10, 15, 30, 0));
    const project = {
      root: dir,
      config: readProjectFile(dir) as ProjectFileConfig,
      db: openDatabase(join(dir, DATA_DB_FILE_NAME)),
    };
    try {
      const a = writeBackup(project);
      const b = writeBackup(project);
 // 当前格式：<时间戳>-自动-<设备>-人物0-设定0-章1.zip；同毫秒第二次 +1ms 去重
      const parsedA = parseBackupFileName(a.fileName);
      const parsedB = parseBackupFileName(b.fileName);
      expect(parsedA).not.toBeNull();
      expect(parsedB).not.toBeNull();
      expect(a.fileName).toMatch(/^\d{8}-\d{9}-自动-.+-人物0-设定0-章1\.zip$/);
      expect(parsedB!.time.getTime() - parsedA!.time.getTime()).toBe(1);
      expect(parsedA!.device).toBe(defaultDeviceName());
      expect(parsedA!.stats).toEqual({ characters: 0, settings: 0, chapters: 1 });
      expect(existsSync(join(dir, BACKUPS_DIR_NAME, a.fileName))).toBe(true);
      expect(existsSync(join(dir, BACKUPS_DIR_NAME, b.fileName))).toBe(true);
    } finally {
      closeDatabase(project.db);
    }
  });

  it("自定义名称备份（kind 缺省 auto → 文件名 自动 + 标签段，名称原样进响应；trim/剥 .zip 规范化）", () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-named", "自定义名"));
    const project = {
      root: dir,
      config: readProjectFile(dir) as ProjectFileConfig,
      db: openDatabase(join(dir, DATA_DB_FILE_NAME)),
    };
    try {
      const a = writeBackup(project, { name: "  定稿.zip  " });
      expect(a.fileName).toMatch(/^\d{8}-\d{9}-自动-.+-定稿-人物0-设定0-章1\.zip$/);
      expect(a.kind).toBe("auto"); // kind 缺省 auto
      expect(a.name).toBe("定稿");
      expect(a.device).toBe(defaultDeviceName());
      expect(a.stats).toEqual({ characters: 0, settings: 0, chapters: 1 });
      expect(parseBackupFileName(a.fileName)).toMatchObject({ kind: "auto", name: "定稿" });
      expect(existsSync(join(dir, BACKUPS_DIR_NAME, a.fileName))).toBe(true);
 // 同毫秒同名称再备份 → +1ms 去重且名称保留
      const b = writeBackup(project, { name: "定稿" });
      expect(b.fileName).toMatch(/^\d{8}-\d{9}-自动-.+-定稿-人物0-设定0-章1\.zip$/);
      expect(b.fileName).not.toBe(a.fileName);
      expect(b.kind).toBe("auto");
      expect(b.name).toBe("定稿");
    } finally {
      closeDatabase(project.db);
    }
  });

  it("manual kind：无名称 → 手动段 + 设备 + 统计；带名称 → 追加标签段", () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-kind", "kind 段"));
    const project = {
      root: dir,
      config: readProjectFile(dir) as ProjectFileConfig,
      db: openDatabase(join(dir, DATA_DB_FILE_NAME)),
    };
    try {
      const a = writeBackup(project, { kind: "manual" });
      expect(a.fileName).toMatch(/^\d{8}-\d{9}-手动-.+-人物0-设定0-章1\.zip$/);
      expect(a.kind).toBe("manual");
      expect(a).not.toHaveProperty("name");
      const b = writeBackup(project, { kind: "manual", name: "定稿" });
      expect(b.fileName).toMatch(/^\d{8}-\d{9}-手动-.+-定稿-人物0-设定0-章1\.zip$/);
      expect(b.kind).toBe("manual");
      expect(b.name).toBe("定稿");
    } finally {
      closeDatabase(project.db);
    }
  });

  it("自定义名称非法 → 400 VALIDATION_ERROR（路径分隔符/超长/纯点）", () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-badname", "非法名"));
    const project = {
      root: dir,
      config: readProjectFile(dir) as ProjectFileConfig,
      db: openDatabase(join(dir, DATA_DB_FILE_NAME)),
    };
    try {
      for (const bad of ["a/b", "a\\b", "a:b", "..", "a".repeat(31), "a\nb"]) {
        expect(() => writeBackup(project, { name: bad })).toThrow(/备份名称非法/);
      }
 // 非法名称不产出备份文件
      expect(backupFileNames(dir)).toHaveLength(0);
    } finally {
      closeDatabase(project.db);
    }
  });

  it("备份标签等于 WebDAV 应用密码 → 400（凭据不得进文件名段，与设备名同一不变式）", () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-pw-label", "标签即密码"));
    initCloudState(dir); // 创作根 = 本临时目录（cloud.json 写在 <root>/.ai-editor/）
    try {
      writeCloudConfig({ url: "https://dav.example.com/dav", username: "u", password: "atqrrh2u3k8mp57p" });
      const project = {
        root: dir,
        config: readProjectFile(dir) as ProjectFileConfig,
        db: openDatabase(join(dir, DATA_DB_FILE_NAME)),
      };
      try {
        expect(() => writeBackup(project, { name: "atqrrh2u3k8mp57p" })).toThrow(/备份名称不能与 WebDAV 应用密码相同/);
        expect(() => writeBackup(project, { name: " atqrrh2u3k8mp57p " })).toThrow(/应用密码相同/); // trim 后同值
        expect(backupFileNames(dir)).toHaveLength(0); // 拦在写盘前，零产出
        expect(writeBackup(project, { name: "定稿" }).fileName).toContain("-定稿-"); // 普通标签照常
      } finally {
        closeDatabase(project.db);
      }
    } finally {
      initCloudState(null); // 复位（模块级状态：不影响其它用例的设备名解析）
    }
  });

  it("保留策略：超出 20 份删除最旧（按文件名时间戳排序）", () => {
    const dir = makeTmpDir();
    const backupsDir = join(dir, BACKUPS_DIR_NAME);
    mkdirSync(backupsDir, { recursive: true });
 // 手工造 25 份唯一格式假备份（秒序递增，i=0 最旧）
    for (let i = 0; i < 25; i++) {
      writeFileSync(join(backupsDir, fakeBackupName(i)), `fake-${i}`);
    }
    pruneBackups(backupsDir);
    const remaining = readdirSync(backupsDir).sort();
    expect(remaining).toHaveLength(20);
    expect(remaining[0]).toBe(fakeBackupName(5)); // 最旧 5 份（i=0-4）被删
    expect(remaining[19]).toBe(fakeBackupName(24));
  });

  it("旧命名与非时间戳文件不参与保留判定（留盘不动）", () => {
    const dir = makeTmpDir();
    const backupsDir = join(dir, BACKUPS_DIR_NAME);
    mkdirSync(backupsDir, { recursive: true });
    for (let i = 0; i < 21; i++) {
      writeFileSync(join(backupsDir, fakeBackupName(i)), "x");
    }
    writeFileSync(join(backupsDir, "notes.txt"), "非法文件"); // 不在可解析命名格式内
    writeFileSync(join(backupsDir, "20260813-101500.zip"), "旧命名"); // 旧秒级：不解析 ⇒ 不参与清理
    pruneBackups(backupsDir);
    expect(existsSync(join(backupsDir, "notes.txt"))).toBe(true); // 非法文件不参与清理
    expect(existsSync(join(backupsDir, "20260813-101500.zip"))).toBe(true); // 旧命名不参与清理
    expect(readdirSync(backupsDir).filter((f) => f.endsWith(".zip"))).toHaveLength(21);
  });
});

// ============ 备份管理端点（「备份管理」节） ============

describe("GET /project/backups 与 POST /project/backup", () => {
  it("GET /backups：时间倒序（最新在前）+ fileName/size/createdAt；.backups/ 不存在 → 空数组", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-list", "列表"));
    const app = await openProject(dir);
 // 空 .backups/ → 空数组
    const emptyRes = await app.request("/api/v1/project/backups", { headers: HOST_HEADERS });
    expect(emptyRes.status).toBe(200);
    expect((await emptyRes.json()).data.backups).toEqual([]);

 // 手工造 3 份不同时间的唯一格式备份（内容随意，列表不校验内容）
    const backupsDir = join(dir, BACKUPS_DIR_NAME);
    mkdirSync(backupsDir, { recursive: true });
    writeFileSync(join(backupsDir, "20260813-120000000-自动-设备-人物0-设定0-章0.zip"), "a");
    writeFileSync(join(backupsDir, "20260813-140000000-自动-设备-人物0-设定0-章0.zip"), "c");
    writeFileSync(join(backupsDir, "20260813-130000000-自动-设备-人物0-设定0-章0.zip"), "b");
    writeFileSync(join(backupsDir, "notes.txt"), "非法文件不展示");

    const res = await app.request("/api/v1/project/backups", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const backups = (await res.json()).data.backups;
    expect(backups).toHaveLength(3);
    expect(backups[0]).toEqual({
      fileName: "20260813-140000000-自动-设备-人物0-设定0-章0.zip",
      size: 1,
      createdAt: new Date(2026, 7, 13, 14, 0, 0).toISOString(),
      kind: "auto",
      device: "设备",
      stats: { characters: 0, settings: 0, chapters: 0 },
    });
    expect(backups[1].fileName).toBe("20260813-130000000-自动-设备-人物0-设定0-章0.zip");
    expect(backups[2].fileName).toBe("20260813-120000000-自动-设备-人物0-设定0-章0.zip");
  });

  it("POST /backup：立即备份返回 { backup: { fileName, size, createdAt, kind, device, stats } }，文件落盘且 createdAt 与文件名解析一致（手动备份落中文类型段）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-now", "立即备份"));
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/backup", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = await res.json();
    const backup = body.data.backup;
    expect(backup.fileName).toMatch(/^\d{8}-\d{9}-手动-.+-人物0-设定0-章1\.zip$/); // 毫秒精度 + manual 类型段 + 设备 + 统计
    expect(backup.kind).toBe("manual");
    expect(backup.device).toBe(defaultDeviceName());
    expect(backup.stats).toEqual({ characters: 0, settings: 0, chapters: 1 });
    expect(typeof backup.size).toBe("number");
    expect(backup.size).toBeGreaterThan(0);
 // createdAt 由文件名时间戳解析（无状态语义）
    expect(backup.createdAt).toBe(parseBackupFileName(backup.fileName)?.time.toISOString());
    expect(existsSync(join(dir, BACKUPS_DIR_NAME, backup.fileName))).toBe(true);
  });

  it("练习工作区：备份文件名不带人物/设定/章统计段（写入侧按 kind 分支）", async () => {
    const dir = join(makeTmpDir(), "practice", "仿写练习"); // 目录映射 = practice/（open 直接给路径，目录语义同其他用例）
    initProjectDir(
      dir,
      { ...makeConfig("proj-practice-bk", "仿写练习"), kind: "practice" },
      { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] },
    );
    const app = await openProject(dir);

 // 手动备份（端点）：无统计段（练习数据在专属表，不参与人物/设定/章计数）
    const res = await app.request("/api/v1/project/backup", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const manual = (await res.json()).data.backup;
    expect(manual).not.toHaveProperty("stats");
    expect(manual.fileName).toMatch(/^\d{8}-\d{9}-手动-.+\.zip$/);
    expect(manual.fileName).not.toMatch(/-人物\d+-设定\d+-章\d+\.zip$/);
    expect(parseBackupFileName(manual.fileName)?.stats).toBeUndefined();
    expect(existsSync(join(dir, BACKUPS_DIR_NAME, manual.fileName))).toBe(true);

 // 可列出 + 可恢复（白名单 = parseBackupFileName，练习区形态同样合法）
    expect(listBackups(getCurrentProject()!).map((b) => b.fileName)).toContain(manual.fileName);
    const restored = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: { ...HOST_HEADERS, "content-type": "application/json" },
      body: JSON.stringify({ fileName: manual.fileName }),
    });
    expect(restored.status).toBe(200);

 // 自动备份（同一管道）：类型段换「自动」，同样无统计段
    const auto = writeBackup(getCurrentProject()!, { kind: "auto" });
    expect(auto).not.toHaveProperty("stats");
    expect(auto.fileName).toMatch(/^\d{8}-\d{9}-自动-.+\.zip$/);
    expect(auto.fileName).not.toMatch(/-人物\d+-设定\d+-章\d+\.zip$/);
    expect(readProjectFile(dir)?.kind).toBe("practice"); // 备份不改 project.json
  });

  it("POST /backup 带自定义名称：文件名带标签段 + 响应 name 字段", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-named-ep", "端点自定义名"));
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/backup", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "交编辑前" }),
    });
    expect(res.status).toBe(200);
    const backup = (await res.json()).data.backup;
    expect(backup.fileName).toMatch(/^\d{8}-\d{9}-手动-.+-交编辑前-人物0-设定0-章1\.zip$/);
    expect(backup.kind).toBe("manual");
    expect(backup.name).toBe("交编辑前");
    expect(existsSync(join(dir, BACKUPS_DIR_NAME, backup.fileName))).toBe(true);

 // GET /backups 列表项带 name 与 kind
    const listRes = await app.request("/api/v1/project/backups", { headers: HOST_HEADERS });
    const backups = (await listRes.json()).data.backups;
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatchObject({ fileName: backup.fileName, kind: "manual", name: "交编辑前" });
  });

  it("GET /backups 的 device/stats 与项目实际存量一致（HTTP 层非零统计：2 人物 / 1 设定 / 1 章）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-stats-http", "统计非零"));
    const app = await openProject(dir);
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;
 // 造真实存量（走 db 层：2 人物 + 1 设定；夹具大纲自带 1 章）
    createEntity(project.db, { type: "character", name: "张三" });
    createEntity(project.db, { type: "character", name: "李四" });
    createEntity(project.db, { type: "setting", name: "灵气" });
    createEntity(project.db, { type: "location", name: "青云山" }); // 不计入统计段

    const created = await app.request("/api/v1/project/backup", { method: "POST", headers: HOST_HEADERS });
    expect(created.status).toBe(200);
    const backup = (await created.json()).data.backup;
    expect(backup.device).toBe(defaultDeviceName());
    expect(backup.stats).toEqual({ characters: 2, settings: 1, chapters: 1 });
    expect(backup.fileName).toMatch(/-人物2-设定1-章1\.zip$/);

 // 列表端点回一样的统计（HTTP 黑盒：非全零）
    const listRes = await app.request("/api/v1/project/backups", { headers: HOST_HEADERS });
    const listed = (await listRes.json()).data.backups[0];
    expect(listed).toMatchObject({ fileName: backup.fileName, device: backup.device, stats: backup.stats });
  });

  it("配置了云端设备名时，备份文件名用配置值（而非 hostname 派生）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-device-cfg", "设备名配置"));
 // 云端配置载体 = 创作根 `.ai-editor/cloud.json`（本用例把临时目录同时当作创作根）
    initCloudState(dir);
    try {
      writeCloudConfig({ device: "家里的台式机" });
      const project = {
        root: dir,
        config: readProjectFile(dir) as ProjectFileConfig,
        db: openDatabase(join(dir, DATA_DB_FILE_NAME)),
      };
      try {
        const info = writeBackup(project, { kind: "manual" });
        expect(info.device).toBe("家里的台式机");
        expect(info.fileName).toContain("-手动-家里的台式机-");
        // 收到标签时设备段仍在前（段序固定）
        const named = writeBackup(project, { kind: "manual", name: "定稿" });
        expect(named.fileName).toContain("-手动-家里的台式机-定稿-");
      } finally {
        closeDatabase(project.db);
      }
    } finally {
      initCloudState(null); // 复位（模块级状态：不影响其它用例的设备名解析）
    }
  });

  it("POST /backup 名称非法 → 400 VALIDATION_ERROR（路由层 zod 校验 + writeBackup sanitize）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-badname-ep", "端点非法名"));
    const app = await openProject(dir);
    for (const bad of ["a/b", "a: b", "..", "a".repeat(31)]) {
      const res = await app.request("/api/v1/project/backup", {
        method: "POST",
        headers: HOST_HEADERS,
        body: JSON.stringify({ name: bad }),
      });
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
    }
 // 无任何备份产出
    const listRes = await app.request("/api/v1/project/backups", { headers: HOST_HEADERS });
    expect((await listRes.json()).data.backups).toEqual([]);
  });

  it("GET /backups：旧命名份不出现在列表（文件留盘不识别）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-legacy", "旧命名"));
    const app = await openProject(dir);
    const backupsDir = join(dir, BACKUPS_DIR_NAME);
    mkdirSync(backupsDir, { recursive: true });
    writeFileSync(join(backupsDir, "20260813-120000.zip"), "legacy"); // 旧秒级
    writeFileSync(join(backupsDir, "20260813-130000999-初稿.zip"), "named"); // 旧带名称（无类型段）
    writeFileSync(join(backupsDir, "20260813-140000000-m-定稿.zip"), "letter"); // 旧单字母类型段

    const res = await app.request("/api/v1/project/backups", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect((await res.json()).data.backups).toEqual([]); // 旧命名一律不解析
  });

  it("无当前项目时备份端点 → 409 NO_PROJECT_OPEN（与 /config 一致）", async () => {
    const app = buildApp();
 // GET 不带 body；POST 带请求体
    const getRes = await app.request("/api/v1/project/backups", { headers: HOST_HEADERS });
    expect(getRes.status).toBe(409);
    const postBackupRes = await app.request("/api/v1/project/backup", { method: "POST", headers: HOST_HEADERS });
    expect(postBackupRes.status).toBe(409);
    const renameRes = await app.request("/api/v1/project/backup/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: "20260813-101500000-手动-设备-人物0-设定0-章0.zip", name: "新名" }),
    });
    expect(renameRes.status).toBe(409);
    const restoreRes = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: "x.zip" }),
    });
    expect(restoreRes.status).toBe(409);
  });
});

// ============ renameBackup（只改名称段，时间戳与 kind 保持） ============

describe("renameBackup", () => {
 /** 打开一个项目并返回其 ProjectContext（供 renameBackup 直接调用） */
  async function openProjectCtx(dir: string) {
    await openProject(dir);
    return getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;
  }

  it("成功改名：类型/时间戳/设备/统计保持、只改标签段、文件确实改名", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-rn1", "改名"));
    const project = await openProjectCtx(dir);
    const a = writeBackup(project, { kind: "manual", name: "旧名" });
    const res = renameBackup(project, a.fileName, "新名");
    const parsedA = parseBackupFileName(a.fileName);
    const parsedRes = parseBackupFileName(res.fileName);
    expect(parsedA).not.toBeNull();
    expect(parsedRes).not.toBeNull();
    expect(res.fileName).not.toBe(a.fileName);
    expect(parsedRes!.time).toEqual(parsedA!.time); // 时间戳段不变
    expect(parsedRes!.kind).toBe("manual");
    expect(parsedRes!.device).toBe(parsedA!.device); // 设备段不变
    expect(parsedRes!.stats).toEqual(parsedA!.stats); // 统计段不变
    expect(parsedRes!.name).toBe("新名");
    expect(res.kind).toBe("manual");
    expect(res.name).toBe("新名");
    expect(res.createdAt).toBe(a.createdAt);
    expect(res.size).toBe(a.size);
    expect(res.device).toBe(a.device);
    expect(res.stats).toEqual(a.stats);
 // 文件确实改名：旧名消失、新名存在
    expect(existsSync(join(dir, BACKUPS_DIR_NAME, a.fileName))).toBe(false);
    expect(existsSync(join(dir, BACKUPS_DIR_NAME, res.fileName))).toBe(true);
  });

  it("练习区：重命名收敛为无统计段形态（存量旧名的 -人物0-设定0-章0 被去掉）", async () => {
    const dir = join(makeTmpDir(), "practice", "仿写练习");
    initProjectDir(
      dir,
      { ...makeConfig("proj-rn-practice", "仿写练习"), kind: "practice" },
      { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] },
    );
    const project = await openProjectCtx(dir);
    const backupsDir = join(dir, BACKUPS_DIR_NAME);
    mkdirSync(backupsDir, { recursive: true });
    const legacy = "20260813-101500000-手动-设备-旧名-人物0-设定0-章0.zip";
    writeFileSync(join(backupsDir, legacy), "legacy");

    const res = renameBackup(project, legacy, "新名");
    expect(res.fileName).toBe("20260813-101500000-手动-设备-新名.zip");
    expect(res).not.toHaveProperty("stats");
    expect(parseBackupFileName(res.fileName)?.stats).toBeUndefined();
    expect(existsSync(join(backupsDir, legacy))).toBe(false);
    expect(existsSync(join(backupsDir, res.fileName))).toBe(true);
  });

  it("幂等：重命名为相同名称 → 不报错、文件不动、返回当前条目（重新 stat 的 size）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-rn2", "幂等"));
    const project = await openProjectCtx(dir);
    const a = writeBackup(project, { kind: "manual", name: "旧名" });
    const res = renameBackup(project, a.fileName, "旧名");
    expect(res.fileName).toBe(a.fileName);
    expect(res.kind).toBe("manual");
    expect(res.name).toBe("旧名");
    expect(res.size).toBe(a.size);
    expect(existsSync(join(dir, BACKUPS_DIR_NAME, a.fileName))).toBe(true); // 文件原样保留
  });

  it("清除名称：manual → 无标签段（name 缺省）；auto → 无标签段（name 空串）；设备/统计段保持", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-rn3", "清名"));
    const project = await openProjectCtx(dir);
 // manual：请求未传 name → 清除标签段
    const m = writeBackup(project, { kind: "manual", name: "名" });
    const mRes = renameBackup(project, m.fileName);
    expect(parseBackupFileName(mRes.fileName)).toMatchObject({ kind: "manual", device: m.device, stats: m.stats });
    expect(parseBackupFileName(mRes.fileName)?.name).toBeUndefined();
    expect(mRes.kind).toBe("manual");
    expect(mRes).not.toHaveProperty("name");
    expect(existsSync(join(dir, BACKUPS_DIR_NAME, m.fileName))).toBe(false);
    expect(existsSync(join(dir, BACKUPS_DIR_NAME, mRes.fileName))).toBe(true);
 // auto：name 传空串 → 清除标签段
    const a = writeBackup(project, { kind: "auto", name: "名" });
    const aRes = renameBackup(project, a.fileName, "");
    expect(parseBackupFileName(aRes.fileName)).toMatchObject({ kind: "auto", device: a.device, stats: a.stats });
    expect(parseBackupFileName(aRes.fileName)?.name).toBeUndefined();
    expect(aRes.kind).toBe("auto");
    expect(aRes).not.toHaveProperty("name");
    expect(existsSync(join(dir, BACKUPS_DIR_NAME, aRes.fileName))).toBe(true);
  });

  it("纯空白名称 → 清除名称段（与空串/缺省同语义，oracle P2-5）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-rn3b", "空白清名"));
    const project = await openProjectCtx(dir);
    const m = writeBackup(project, { kind: "manual", name: "名" });
    const res = renameBackup(project, m.fileName, "   ");
    expect(parseBackupFileName(res.fileName)?.name).toBeUndefined();
    expect(parseBackupFileName(res.fileName)).toMatchObject({ kind: "manual", device: m.device, stats: m.stats });
    expect(res.kind).toBe("manual");
    expect(res).not.toHaveProperty("name");
    expect(existsSync(join(dir, BACKUPS_DIR_NAME, m.fileName))).toBe(false);
    expect(existsSync(join(dir, BACKUPS_DIR_NAME, res.fileName))).toBe(true);
  });

  it("目标文件名已存在 → 409 BACKUP_TARGET_EXISTS（oracle P1-1：rename 不静默覆盖）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-rn409", "目标冲突"));
    const project = await openProjectCtx(dir);
    const backupsDir = join(dir, BACKUPS_DIR_NAME);
    mkdirSync(backupsDir, { recursive: true });
 // 同毫秒双 manual：T-手动-设备-来源.zip（源）与 T-手动-设备-目标.zip（已存在目标）——改名撞名场景
    writeFileSync(join(backupsDir, "20260813-101500000-手动-设备-来源-人物0-设定0-章0.zip"), "src");
    writeFileSync(join(backupsDir, "20260813-101500000-手动-设备-目标-人物0-设定0-章0.zip"), "target");
    let err: unknown;
    try {
      renameBackup(project, "20260813-101500000-手动-设备-来源-人物0-设定0-章0.zip", "目标");
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(HttpError);
    const he = err as HttpError;
    expect(he.status).toBe(409);
    expect(he.code).toBe("BACKUP_TARGET_EXISTS");
    expect(he.message).toContain("目标备份文件名已存在");
 // 数据零损失：源文件未被移动、目标文件原内容未被覆盖
    expect(existsSync(join(backupsDir, "20260813-101500000-手动-设备-来源-人物0-设定0-章0.zip"))).toBe(true);
    expect(readFileSync(join(backupsDir, "20260813-101500000-手动-设备-目标-人物0-设定0-章0.zip"), "utf8")).toBe("target");
  });

  it("格式合法但备份不存在 → 404 VALIDATION_ERROR", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-rn404", "缺失"));
    const project = await openProjectCtx(dir);
    let err: unknown;
    try {
      renameBackup(project, "20260813-101500000-手动-设备-人物0-设定0-章0.zip", "新名");
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(HttpError);
    const he = err as HttpError;
    expect(he.status).toBe(404);
    expect(he.code).toBe("VALIDATION_ERROR");
    expect(he.message).toContain("备份不存在");
  });

  it("文件名格式非法 → 400 VALIDATION_ERROR（防路径穿越白名单）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-rn400", "非法名"));
    const project = await openProjectCtx(dir);
    for (const bad of ["../20260813-101500.zip", "a/20260813-101500.zip", "20260813-101500.zip/..", "20260813-10150.zip", "notes.txt", ""]) {
      let err: unknown;
      try {
        renameBackup(project, bad, "新名");
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(HttpError);
      const he = err as HttpError;
      expect(he.status).toBe(400);
      expect(he.code).toBe("VALIDATION_ERROR");
      expect(he.message).toContain("文件名格式非法");
    }
  });

  it("新名称非法 → 400 VALIDATION_ERROR（路径分隔符/超长/纯点；文案同 writeBackup）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-rn400b", "非法名"));
    const project = await openProjectCtx(dir);
    const a = writeBackup(project, { kind: "manual", name: "旧名" });
    for (const bad of ["a/b", "a\\b", "a:b", "..", "a".repeat(31), "a\nb"]) {
      let err: unknown;
      try {
        renameBackup(project, a.fileName, bad);
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(HttpError);
      const he = err as HttpError;
      expect(he.status).toBe(400);
      expect(he.code).toBe("VALIDATION_ERROR");
      expect(he.message).toContain("备份名称非法");
    }
 // 非法名称不产生改名副作用（原文件仍在）
    expect(existsSync(join(dir, BACKUPS_DIR_NAME, a.fileName))).toBe(true);
  });

  it("新标签等于 WebDAV 应用密码 → 400（与 writeBackup 同守卫），原文件不动", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-rn-pw", "改名为密码"));
    const project = await openProjectCtx(dir);
    const a = writeBackup(project, { kind: "manual", name: "旧名" });
    initCloudState(dir); // 创作根 = 本临时目录
    try {
      writeCloudConfig({ url: "https://dav.example.com/dav", username: "u", password: "atqrrh2u3k8mp57p" });
      expect(() => renameBackup(project, a.fileName, "atqrrh2u3k8mp57p")).toThrow(/备份名称不能与 WebDAV 应用密码相同/);
      expect(existsSync(join(dir, BACKUPS_DIR_NAME, a.fileName))).toBe(true);
    } finally {
      initCloudState(null); // 复位
    }
  });
});

// ============ POST /project/backup/restore ============

describe("POST /project/backup/restore", () => {
  it("全流程：覆盖前自动快照 → 校验 → 原子替换 → 数据回滚 + 快照留档 + 连接可用", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-r", "恢复书"));
    const app = await openProject(dir);
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;

 // 备份当前状态
    const bkp = writeBackup(project);
 // 修改内容（language + 大纲）
    const changedOutline: OutlineFileTree = { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] };
    writeProjectFile(dir, { ...makeConfig("proj-r", "恢复书"), language: "en" });
    writeOutlineFile(dir, changedOutline);

 // restore 旧备份
    const res = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: bkp.fileName }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual({
      restored: true,
      snapshot: { fileName: expect.any(String), createdAt: expect.any(String) },
    });

 // 数据回滚：project.json 回到 zh、大纲恢复（非空树）
    expect(readProjectFile(dir)?.language).toBe("zh");
    expect(readFileSync(join(dir, OUTLINE_FILE_NAME), "utf8")).toContain("第一卷");
 // 覆盖前快照已生成并留档（后悔药，参与保留策略）
    expect(existsSync(join(dir, BACKUPS_DIR_NAME, body.data.snapshot.fileName))).toBe(true);
 // 备份文件本身仍在（restore 不删除源备份）
    expect(existsSync(join(dir, BACKUPS_DIR_NAME, bkp.fileName))).toBe(true);

 // 替换后连接可用：config 端点正常、可继续立即备份
    const cfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect(cfg.status).toBe(200);
    const again = await app.request("/api/v1/project/backup", { method: "POST", headers: HOST_HEADERS });
    expect(again.status).toBe(200);
  });

  it("包内 kind ≠ 当前工作区 kind（novel 包 → 练习工作区）→ 400 KIND_MISMATCH，三文件 sha256 不变 + 练习数据行数不变", async () => {
    const dir = join(makeTmpDir(), "practice", "仿写练习");
    initProjectDir(
      dir,
      { ...makeConfig("proj-kind-target", "仿写练习"), kind: "practice" },
      { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] },
    );
 // 练习数据（范文样本 + 自由练习篇；恢复被拒后行数必须不变）
    const seedDb = openDatabase(join(dir, DATA_DB_FILE_NAME));
    createPracticeSample(seedDb, { excerptLabel: "节选", text: "范文正文" });
    createPracticePiece(seedDb, { topicSource: "user", topic: "题目" });
    closeDatabase(seedDb);

    const app = await openProject(dir);

 // 包 = novel 工作区的备份（显式 kind: novel），手工放进本工作区 .backups/
    const srcDir = makeTmpDir();
    initProjectDir(srcDir, { ...makeConfig("proj-kind-src", "小说包"), kind: "novel" });
    const fileName = "20260813-101500000-自动-设备-人物0-设定0-章0.zip";
    writeRawBackupFile(dir, fileName, bookZipBytes(srcDir));

    const before = threeFileSha256(dir);
    const res = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("KIND_MISMATCH");
    expect(body.error.message).toBe("备份包的工作区类型（小说）与当前工作区（文风练习）不符");
 // 判据 1：三文件内容不变（sha256 逐文件比对——类型校验在覆盖前快照之后，快照只可能 checkpoint data.db）
    expect(threeFileSha256(dir)).toEqual(before);
 // 练习数据行数不变（专属表直查）
    const checkDb = openDatabase(join(dir, DATA_DB_FILE_NAME));
    try {
      expect(listPracticeSamples(checkDb)).toHaveLength(1);
      expect(listPracticePieces(checkDb)).toHaveLength(1);
    } finally {
      closeDatabase(checkDb);
    }
 // 被拒后连接仍可用（未被关闭/悬挂）
    expect((await app.request("/api/v1/project/config", { headers: HOST_HEADERS })).status).toBe(200);
  });

  it("旧包（缺 kind）→ 小说工作区：正常恢复，且盘上被**补写** kind: \"novel\"（kind 引入前只存在小说工作区）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-legacy-kind", "旧包恢复"));
    expect(readProjectFile(dir)?.kind).toBeUndefined(); // 前置：目标自身也是旧形态
    const app = await openProject(dir);
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;
    const bkp = writeBackup(project); // 包内 project.json 同样缺 kind（旧包）
    writeProjectFile(dir, { ...(readProjectFile(dir) as ProjectFileConfig), language: "en" });

    const res = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: bkp.fileName }),
    });
    expect(res.status).toBe(200);
    expect(readProjectFile(dir)?.language).toBe("zh"); // 数据回滚（恢复真发生）
    expect(readProjectFile(dir)?.kind).toBe("novel"); // 旧包被补写显式 kind（写侧只写显式值）
    expect(readProjectFile(dir)?.id).toBe("proj-legacy-kind"); // id 保留（身份不变）
    expect(getCurrentProject()?.config.kind).toBe("novel"); // 内存 config 同步为盘上值
  });

  it("旧包（缺 kind）→ 练习工作区：400 KIND_MISMATCH（缺字段即小说包，异类型不受理）", async () => {
    const dir = join(makeTmpDir(), "practice", "旧包练习");
    initProjectDir(
      dir,
      { ...makeConfig("proj-legacy-practice", "旧包练习"), kind: "practice" },
      { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] },
    );
    const app = await openProject(dir);

    const srcDir = makeTmpDir();
    initProjectDir(srcDir, makeConfig("proj-legacy-src", "旧包源")); // 无 kind 键
    expect(readProjectFile(srcDir)?.kind).toBeUndefined();
    const fileName = "20260813-101500000-自动-设备-人物0-设定0-章0.zip";
    writeRawBackupFile(dir, fileName, bookZipBytes(srcDir));

    const before = threeFileSha256(dir);
    const res = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("KIND_MISMATCH");
    expect(body.error.message).toBe("备份包的工作区类型（小说）与当前工作区（文风练习）不符");
    expect(threeFileSha256(dir)).toEqual(before);
  });

  it("覆盖时保留当前项目 id（id 是书的身份）；name 归一为目录名", async () => {
    const dirA = makeTmpDir();
    initProjectDir(dirA, makeConfig("proj-A", "书A"));
    await openProject(dirA);

 // 异项目备份：项目 B 的备份文件 copy 进 A 的 .backups/（手工构造跨项目恢复场景）
    const dirB = makeTmpDir();
    initProjectDir(dirB, makeConfig("proj-B", "书B"));
    const ctxB = {
      root: dirB,
      config: readProjectFile(dirB) as ProjectFileConfig,
      db: openDatabase(join(dirB, DATA_DB_FILE_NAME)),
    };
    const bkpB = writeBackup(ctxB);
    closeDatabase(ctxB.db);
    const backupsDirA = join(dirA, BACKUPS_DIR_NAME);
    mkdirSync(backupsDirA, { recursive: true });
    copyFileSync(join(dirB, BACKUPS_DIR_NAME, bkpB.fileName), join(backupsDirA, bkpB.fileName));

    const res = await buildApp().request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: bkpB.fileName }),
    });
    expect(res.status).toBe(200);
 // id 保留当前项目（proj-A）；name 归一为当前目录名（审核裁决：与 import 覆盖一致，
 // 维持「目录名 = 书名」不变式——id 是身份、name 是展示名，不再随备份包）
    expect(readProjectFile(dirA)?.id).toBe("proj-A");
    expect(readProjectFile(dirA)?.name).toBe(basename(dirA)); // 归一为目录名（makeTmpDir 随机目录）
    expect(readProjectFile(dirA)?.name).not.toBe("书B"); // 不再使用备份包内 name
  });

  it("跨项目恢复：无会话归属迁移（会话随目录走，不再依赖 project_id）", async () => {
    const dirA = makeTmpDir();
    initProjectDir(dirA, makeConfig("proj-mig-a", "迁移书A"));
    await openProject(dirA);

 // 异项目备份 B（含 B 自己的会话文件——sessions/ 不进包，此处只验证恢复不因本机会话而失败）
    const dirB = makeTmpDir();
    initProjectDir(dirB, makeConfig("proj-mig-b", "迁移书B"));
    appendLegacySessionMessage(dirB, "sess_b", { id: "m-b1", role: "user", content: "B 的消息 1", created_at: T0 });
    appendLegacySessionMessage(dirB, "sess_b", { id: "m-b2", role: "assistant", content: "B 的消息 2", created_at: T0 });
    const ctxB = {
      root: dirB,
      config: readProjectFile(dirB) as ProjectFileConfig,
      db: openDatabase(join(dirB, DATA_DB_FILE_NAME)),
    };
    const bkpB = writeBackup(ctxB);
    closeDatabase(ctxB.db);
    const backupsDirA = join(dirA, BACKUPS_DIR_NAME);
    mkdirSync(backupsDirA, { recursive: true });
    copyFileSync(join(dirB, BACKUPS_DIR_NAME, bkpB.fileName), join(backupsDirA, bkpB.fileName));

    const res = await buildApp().request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: bkpB.fileName }),
    });
    expect(res.status).toBe(200);

 // 库内无 chat_messages 表（对话历史已出库）；恢复不因该表缺失而失败
    const dbA = openDatabase(join(dirA, DATA_DB_FILE_NAME));
    try {
      const tables = dbA.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>;
      expect(tables.map((t) => t.name)).not.toContain("chat_messages");
    } finally {
      closeDatabase(dbA);
    }
  });

  it("同项目恢复：会话文件不参与三文件替换（sessions/ 是纯本地目录，恢复不写不删）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-same", "同项目"));
    const app = await openProject(dir);
 // 当前项目写一条会话消息后备份（zip id = 当前 id）
    appendLegacySessionMessage(dir, "sess_1", { id: "m-1", role: "user", content: "消息", created_at: T0 });
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;
    const bkp = writeBackup(project);

    const res = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: bkp.fileName }),
    });
    expect(res.status).toBe(200);
 // 会话文件仍在（三文件替换不触碰 sessions/）
    expect(readLegacySessionLines(dir, "sess_1").map((r) => r.id)).toEqual(["m-1"]);
  });

  it("P1-2：文件替换失败日志输出已替换/未替换清单与覆盖前快照名", () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-log", "日志"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
 // 构造缺 outline.json 的 entries（绕过校验直接调用——模拟替换中途失败：
 // project.json 已替换成功、outline.json 抛错）
      const entries = {
        "project.json": new TextEncoder().encode(JSON.stringify(makeConfig("proj-log", "日志"))),
        "data.db": new Uint8Array([1, 2, 3]),
      } as unknown as Record<string, Uint8Array>;
      expect(() => writeProjectFilesFromBackup(dir, entries, { name: "日志", snapshotFileName: "20260813-000000.zip" })).toThrow();
      const log = errorSpy.mock.calls.map((c) => String(c[0])).join("\n");
      expect(log).toContain("project.json"); // 已替换清单
      expect(log).toContain("outline.json"); // 未替换清单
      expect(log).toContain("20260813-000000.zip"); // 覆盖前快照名
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("文件名白名单：路径分隔符/.. 拒绝 400（防路径穿越）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-x", "穿越"));
    const app = await openProject(dir);
    for (const bad of ["../20260813-101500.zip", "a/20260813-101500.zip", "..\\20260813-101500.zip", "20260813-101500.zip/..", ""]) {
      const res = await app.request("/api/v1/project/backup/restore", {
        method: "POST",
        headers: HOST_HEADERS,
        body: JSON.stringify({ fileName: bad }),
      });
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("格式合法但备份不存在 → 404 VALIDATION_ERROR", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-404", "缺失"));
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: "20260813-101500000-自动-设备-人物0-设定0-章0.zip" }), // 唯一格式合法，.backups/ 内不存在
    });
    const body = await res.json();
    expect(res.status).toBe(404);
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toContain("备份不存在");
  });

  it("坏包（缺文件）→ 400，数据零触碰（outline/project 未被污染）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-bad", "坏包"));
    const app = await openProject(dir);
 // 造坏包：只含 project.json 的 zip
    const badZip = zipSync({ [PROJECT_FILE_NAME]: readFileSync(join(dir, PROJECT_FILE_NAME)) });
    const backupsDir = join(dir, BACKUPS_DIR_NAME);
    mkdirSync(backupsDir, { recursive: true });
    writeFileSync(join(backupsDir, "20260813-101500000-自动-设备-人物0-设定0-章0.zip"), badZip);

    const outlineBefore = readFileSync(join(dir, OUTLINE_FILE_NAME), "utf8");
    const configBefore = readFileSync(join(dir, PROJECT_FILE_NAME), "utf8");
    const res = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: "20260813-101500000-自动-设备-人物0-设定0-章0.zip" }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toContain("缺少文件");
 // 数据零触碰（快照管道只 checkpoint data.db，不碰 outline/project）
    expect(readFileSync(join(dir, OUTLINE_FILE_NAME), "utf8")).toBe(outlineBefore);
    expect(readFileSync(join(dir, PROJECT_FILE_NAME), "utf8")).toBe(configBefore);
  });

  it("高版本备份（user_version > 当前）→ 409 SCHEMA_VERSION_MISMATCH，零触碰", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-high", "高版本"));
    const app = await openProject(dir);
 // 造高版本 data.db：复制当前库 → setUserVersion(SCHEMA_VERSION + 1) → 打包
    const highDbPath = join(dir, "high-version.db");
    copyFileSync(join(dir, DATA_DB_FILE_NAME), highDbPath);
    const db = openDatabase(highDbPath);
    setUserVersion(db, SCHEMA_VERSION + 1);
    closeDatabase(db);
    const highZip = zipSync({
      [PROJECT_FILE_NAME]: readFileSync(join(dir, PROJECT_FILE_NAME)),
      [OUTLINE_FILE_NAME]: readFileSync(join(dir, OUTLINE_FILE_NAME)),
      [DATA_DB_FILE_NAME]: readFileSync(highDbPath),
    });
    const backupsDir = join(dir, BACKUPS_DIR_NAME);
    mkdirSync(backupsDir, { recursive: true });
    writeFileSync(join(backupsDir, "20260813-101500000-自动-设备-人物0-设定0-章0.zip"), highZip);

    const outlineBefore = readFileSync(join(dir, OUTLINE_FILE_NAME), "utf8");
    const configBefore = readFileSync(join(dir, PROJECT_FILE_NAME), "utf8");
    const res = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: "20260813-101500000-自动-设备-人物0-设定0-章0.zip" }),
    });
    const body = await res.json();
    expect(res.status).toBe(409);
    expect(body.error.code).toBe("SCHEMA_VERSION_MISMATCH");
    expect(body.error.message).toContain("更高版本程序");
    expect(readFileSync(join(dir, OUTLINE_FILE_NAME), "utf8")).toBe(outlineBefore);
    expect(readFileSync(join(dir, PROJECT_FILE_NAME), "utf8")).toBe(configBefore);
 // 校验失败后连接仍有效（未悬挂）
    const cfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect(cfg.status).toBe(200);
  });

  it("自定义名称备份可恢复（可解析命名格式含标签段）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-named-restore", "命名恢复"));
    const app = await openProject(dir);
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;

 // 带标签备份当前状态（kind 缺省 auto）
    const bkp = writeBackup(project, { name: "定稿前" });
    expect(parseBackupFileName(bkp.fileName)).toMatchObject({ kind: "auto", name: "定稿前" });
    expect(bkp.fileName).toMatch(/^\d{8}-\d{9}-自动-.+-定稿前-人物\d+-设定\d+-章\d+\.zip$/);

 // 修改内容后按自定义名称恢复
    writeProjectFile(dir, { ...readProjectFile(dir)!, language: "en" });
    const res = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: bkp.fileName }),
    });
    expect(res.status).toBe(200);
    expect(readProjectFile(dir)?.language).toBe("zh"); // 数据回滚
  });

  it("旧命名份不可恢复（白名单只认可解析命名格式：旧秒级 → 400）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-legacy-restore", "旧命名恢复"));
    const app = await openProject(dir);
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;

 // 生成合法备份后改名为旧秒级格式文件名（模拟升级前遗留的历史备份，zip 内容合法）
    const bkp = writeBackup(project);
    const legacyName = "20260813-101500.zip";
    renameSync(join(dir, BACKUPS_DIR_NAME, bkp.fileName), join(dir, BACKUPS_DIR_NAME, legacyName));

 // 按旧格式名恢复 → 400（文件留盘但不可引用），数据未被覆盖
    writeProjectFile(dir, { ...readProjectFile(dir)!, language: "en" });
    const res = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: legacyName }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
    expect(readProjectFile(dir)?.language).toBe("en");
  });
});

// ============ ensureParseableBackup（开项目升级兜底） ============

describe("ensureParseableBackup（开项目升级兜底）", () => {
  it(".backups/ 只剩旧命名 → 生成一份新格式备份并返回 true（该份可被 parseBackupFileName 解析）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-ensure", "旧命名兜底"));
    await openProject(dir);
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;
    const backupsDir = join(dir, BACKUPS_DIR_NAME);
    mkdirSync(backupsDir, { recursive: true });
    writeFileSync(join(backupsDir, "20260813-120000.zip"), "legacy"); // 旧秒级
    writeFileSync(join(backupsDir, "20260813-130000999-初稿.zip"), "named"); // 旧带名称

    expect(ensureParseableBackup(project)).toBe(true);
    const created = backupFileNames(dir);
    expect(created).toHaveLength(1);
    expect(parseBackupFileName(created[0] as string)).toMatchObject({ kind: "auto", device: defaultDeviceName() });
 // 旧命名份留盘不动（不重命名、不删除——重命名会谎报统计）
    expect(existsSync(join(backupsDir, "20260813-120000.zip"))).toBe(true);
    expect(existsSync(join(backupsDir, "20260813-130000999-初稿.zip"))).toBe(true);
  });

  it("已有可解析份（哪怕再放一个旧命名文件）→ 返回 false 且不新增文件", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-ensure2", "已有可解析份"));
    await openProject(dir);
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;
    writeBackup(project); // 先有一份新格式
    writeFileSync(join(dir, BACKUPS_DIR_NAME, "20260813-120000.zip"), "legacy"); // 旧命名混入
    const before = backupFileNames(dir);

    expect(ensureParseableBackup(project)).toBe(false);
    expect(backupFileNames(dir)).toEqual(before); // 不重复备份
  });

  it(".backups/ 为空或不存在 → 返回 false（无旧命名残留，不预生成备份）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-ensure3", "空目录"));
    await openProject(dir);
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;
    expect(ensureParseableBackup(project)).toBe(false);
    expect(backupFileNames(dir)).toEqual([]);
  });

  it("兜底失败（打包抛错）→ 只记日志返回 false，不向上抛", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-ensure4", "兜底失败"));
    await openProject(dir);
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;
    const brokenRoot = makeTmpDir(); // 三文件缺失的「项目目录」→ 打包必失败
    mkdirSync(join(brokenRoot, BACKUPS_DIR_NAME), { recursive: true });
    writeFileSync(join(brokenRoot, BACKUPS_DIR_NAME, "20260813-120000.zip"), "legacy");
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(ensureParseableBackup({ root: brokenRoot, config: project.config, db: project.db })).toBe(false);
      expect(errorSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("命名迁移兜底备份失败");
    } finally {
      errorSpy.mockRestore();
    }
  });
});

// ============ 自动定时器（跟随当前项目生命周期） ============

describe("自动定时器（open 启 / close 停 / 切换重启）", () => {
  it("open 后按频率自动备份：有变更才备份、无变更跳过、close 停止", async () => {
    vi.useFakeTimers();
    try {
      const dir = makeTmpDir();
      initProjectDir(dir, { ...makeConfig("proj-timer", "定时"), backup_frequency_minutes: 5 });
      const app = await openProject(dir);

 // 首个 tick：.backups/ 为空 → 备份
      vi.advanceTimersByTime(5 * 60_000);
      expect(backupFileNames(dir)).toHaveLength(1);

 // 无变更 → 跳过（不产生垃圾备份）
      vi.advanceTimersByTime(10 * 60_000);
      expect(backupFileNames(dir)).toHaveLength(1);

 // 有变更（outline.json mtime 置为上次备份 + 2s）→ 备份
      const last = latestBackupTime(dir);
      const later = new Date(last.getTime() + 2000);
      utimesSync(join(dir, OUTLINE_FILE_NAME), later, later);
      vi.advanceTimersByTime(5 * 60_000);
      expect(backupFileNames(dir)).toHaveLength(2);

 // close → 定时器停止
      const closeRes = await app.request("/api/v1/project/close", { method: "POST", headers: HOST_HEADERS });
      expect(closeRes.status).toBe(200);
      vi.advanceTimersByTime(30 * 60_000);
      expect(backupFileNames(dir)).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("频率关闭的项目：open 后定时器不排程（advance 后无备份）", async () => {
    vi.useFakeTimers();
    try {
      const dir = makeTmpDir();
      initProjectDir(dir, { ...makeConfig("proj-off-timer", "关闭"), backup_frequency_minutes: null });
      await openProject(dir);
      vi.advanceTimersByTime(120 * 60_000);
      expect(backupFileNames(dir)).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("切换项目：定时器重启（旧项目停止、新项目按自身频率排程）", async () => {
    vi.useFakeTimers();
    try {
      const dirA = makeTmpDir();
      initProjectDir(dirA, { ...makeConfig("proj-sw-a", "切换A"), backup_frequency_minutes: 5 });
      const dirB = makeTmpDir();
      initProjectDir(dirB, { ...makeConfig("proj-sw-b", "切换B"), backup_frequency_minutes: 30 });
      const app = await openProject(dirA);
 // A 的 tick（5 分钟）→ 备份 A
      vi.advanceTimersByTime(5 * 60_000);
      expect(backupFileNames(dirA)).toHaveLength(1);

 // 切到 B（open B 路由内部 setCurrentProject → 重启调度）
      const openB = await app.request("/api/v1/project/open", {
        method: "POST",
        headers: HOST_HEADERS,
        body: JSON.stringify({ path: dirB }),
      });
      expect(openB.status).toBe(200);
 // B 频率 30 分钟：5 分钟后 A 的调度已停（不产生新备份），B 未到 tick
      vi.advanceTimersByTime(5 * 60_000);
      expect(backupFileNames(dirA)).toHaveLength(1); // A 已停止
      expect(backupFileNames(dirB)).toHaveLength(0); // B 未到 30 分钟
 // 到 B 的 tick → 备份 B
      vi.advanceTimersByTime(25 * 60_000);
      expect(backupFileNames(dirB)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

// ============ sessions/ 是纯本地目录（不进任何 zip、恢复/导入不触碰） ============

describe("sessions/ 纯本地目录", () => {
  it("createBackupZip 无规则 → 恰好三文件：有/无 sessions/ 都不产生 sessions 条目", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-sess1", "会话备份"));
    await openProject(dir);
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;
    appendLegacySessionMessage(dir, "sess_a", { id: "m1", role: "user", content: "问题一", created_at: T0 });
    appendLegacySessionMessage(dir, "sess_b", { id: "m2", role: "user", content: "问题二", created_at: T0 });

    expect(Object.keys(unzipSync(createBackupZip(project))).sort()).toEqual(["data.db", "outline.json", "project.json"]);

 // 无 sessions/ 目录 → 条目集合相同（只由三文件决定）
    const dir2 = makeTmpDir();
    initProjectDir(dir2, makeConfig("proj-sess2", "无会话"));
    await openProject(dir2);
    const names2 = Object.keys(unzipSync(createBackupZip(getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>))).sort();
    expect(names2).toEqual(["data.db", "outline.json", "project.json"]);
  });

  it("GET /project/export 与原样管道一致：无规则时导出 zip 条目同样只有三文件", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-sess-export", "导出"));
    const app = await openProject(dir);
    appendLegacySessionMessage(dir, "sess_export", { id: "m1", role: "user", content: "不该出现", created_at: T0 });

    const res = await app.request("/api/v1/project/export", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const entries = unzipSync(new Uint8Array(await res.arrayBuffer()));
    expect(Object.keys(entries).sort()).toEqual(["data.db", "outline.json", "project.json"]);
  });

  it("存量旧包（含 sessions/**）：校验通过、搬入时条目被忽略、本机会话字节不变", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-sess4", "旧包"));
    const legacyEntries = {
      [PROJECT_FILE_NAME]: readFileSync(join(dir, PROJECT_FILE_NAME)),
      [OUTLINE_FILE_NAME]: readFileSync(join(dir, OUTLINE_FILE_NAME)),
      [DATA_DB_FILE_NAME]: readFileSync(join(dir, DATA_DB_FILE_NAME)),
      "sessions/sess_same.jsonl": new TextEncoder().encode("旧包内的会话\n"),
      "sessions/sess_from_backup.jsonl": new TextEncoder().encode("只在旧包里\n"),
    };

 // 旧包能被校验通过（sessions/ 属遗留白名单；条目内容一律忽略）
    const validated = validateBackupPackage(zipSync(legacyEntries));

 // 目标项目：本机已有会话（含本机独有文件）
    const dst = makeTmpDir();
    initProjectDir(dst, makeConfig("proj-sess4", "目标"));
    appendLegacySessionMessage(dst, "sess_same", { id: "m1", role: "user", content: "本机版本", created_at: T0 });
    appendLegacySessionMessage(dst, "sess_local", { id: "m2", role: "user", content: "本机独有", created_at: T0 });
    const beforeSame = readFileSync(join(legacySessionsDir(dst), "sess_same.jsonl"));
    const beforeLocal = readFileSync(join(legacySessionsDir(dst), "sess_local.jsonl"));

    writeProjectFilesFromBackup(dst, validated.entries, { name: "目标" });

 // 本机会话：不写不删（同名文件保持本机字节，本机独有文件仍在，旧包条目不被写进来）
    expect(readFileSync(join(legacySessionsDir(dst), "sess_same.jsonl")).equals(beforeSame)).toBe(true);
    expect(readFileSync(join(legacySessionsDir(dst), "sess_local.jsonl")).equals(beforeLocal)).toBe(true);
    expect(existsSync(join(legacySessionsDir(dst), "sess_from_backup.jsonl"))).toBe(false);
  });

  it("restore 端点：存量旧包恢复后本机 sessions/ 字节不变（本机独有会话不被删）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-sess-legacy", "旧包恢复"));
    const app = await openProject(dir);
    appendLegacySessionMessage(dir, "sess_same", { id: "m1", role: "user", content: "本机版本", created_at: T0 });
    appendLegacySessionMessage(dir, "sess_local", { id: "m2", role: "user", content: "本机独有", created_at: T0 });
    const beforeSame = readFileSync(join(legacySessionsDir(dir), "sess_same.jsonl"));
    const beforeLocal = readFileSync(join(legacySessionsDir(dir), "sess_local.jsonl"));

 // 手工造存量旧包（三文件 + 旧包内的会话条目，内容与本机不同）
    const legacyName = "20260101-000000000-手动-验证机-人物0-设定0-章0.zip";
    const backupsDir = join(dir, BACKUPS_DIR_NAME);
    mkdirSync(backupsDir, { recursive: true });
    writeFileSync(
      join(backupsDir, legacyName),
      zipSync({
        [PROJECT_FILE_NAME]: readFileSync(join(dir, PROJECT_FILE_NAME)),
        [OUTLINE_FILE_NAME]: readFileSync(join(dir, OUTLINE_FILE_NAME)),
        [DATA_DB_FILE_NAME]: readFileSync(join(dir, DATA_DB_FILE_NAME)),
        "sessions/sess_same.jsonl": new TextEncoder().encode("旧包版本\n"),
        "sessions/sess_from_backup.jsonl": new TextEncoder().encode("只在旧包里\n"),
      }),
    );

    const res = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: legacyName }),
    });
    expect(res.status).toBe(200);

    expect(readFileSync(join(legacySessionsDir(dir), "sess_same.jsonl")).equals(beforeSame)).toBe(true);
    expect(readFileSync(join(legacySessionsDir(dir), "sess_local.jsonl")).equals(beforeLocal)).toBe(true);
    expect(existsSync(join(legacySessionsDir(dir), "sess_from_backup.jsonl"))).toBe(false);
  });

  it("白名单：sessions/ 前缀接受；sessions/../ 与裸 sessions 拒绝", () => {
    expect(isAllowedBackupEntry("sessions/sess_a.jsonl")).toBe(true);
    expect(isAllowedBackupEntry("sessions/会话.jsonl")).toBe(true);
    expect(isAllowedBackupEntry("sessions")).toBe(false); // 目录条目本身不接受
    expect(isAllowedBackupEntry("sessions/../evil.jsonl")).toBe(false); // 路径穿越
    expect(isAllowedBackupEntry("sessions/a/../../evil.jsonl")).toBe(false);
  });

  it("白名单：AGENTS.md（可选条目）放行；其他项目根文件仍拒绝", () => {
    expect(isAllowedBackupEntry(AGENTS_FILE_NAME)).toBe(true);
    expect(isAllowedBackupEntry("agents.md")).toBe(false); // 逐字比对（不忽略大小写）
    expect(isAllowedBackupEntry("AGENTS.md.bak")).toBe(false);
  });

  it("validateBackupPackage：sessions/../ 穿越条目 → 400 未知条目拒绝", () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-sess5", "坏包"));
    const zip = zipSync({
      project: readFileSync(join(dir, PROJECT_FILE_NAME)),
      outline: readFileSync(join(dir, OUTLINE_FILE_NAME)),
      "data.db": readFileSync(join(dir, DATA_DB_FILE_NAME)),
      "sessions/../evil.jsonl": new TextEncoder().encode("x"),
    });
    expect(() => validateBackupPackage(zip)).toThrowError(/未知条目/);
  });
});

// ============ 项目规则随包搬运（AGENTS.md 存在才打包；恢复严格镜像） ============

describe("项目规则随包搬运（AGENTS.md）", () => {
  it("createBackupZip：规则存在 → 4 条目（含规则内容）；不存在 → 3 条目", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-rule-pack", "规则打包"));
    await openProject(dir);
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;

    expect(Object.keys(unzipSync(createBackupZip(project))).sort()).toEqual([DATA_DB_FILE_NAME, OUTLINE_FILE_NAME, PROJECT_FILE_NAME].sort());

    writeAgentsFile(dir, "规则正文");
    const entries = unzipSync(createBackupZip(project));
    expect(Object.keys(entries).sort()).toEqual([AGENTS_FILE_NAME, DATA_DB_FILE_NAME, OUTLINE_FILE_NAME, PROJECT_FILE_NAME].sort());
    expect(new TextDecoder().decode(entries[AGENTS_FILE_NAME])).toBe("规则正文");
  });

  it("restore 旧包（包内无 AGENTS.md）→ 删除本机规则文件（严格镜像）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-rule-old", "旧包无规则"));
    writeAgentsFile(dir, "本机独有规则");
    const app = await openProject(dir);
    const fileName = fakeBackupName(11);
    mkdirSync(join(dir, BACKUPS_DIR_NAME), { recursive: true });
    writeFileSync(join(dir, BACKUPS_DIR_NAME, fileName), bookZipBytes(dir)); // 三文件（不含规则）

    const res = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName }),
    });

    expect(res.status).toBe(200);
    expect(readAgentsFile(dir)).toBeNull();
  });

  it("restore 含规则的包 → 项目规则被覆盖为包内版本（无规则包不涉本机时也不报错）", async () => {
 // 源项目（有规则） vs 目标项目（有另一份规则）：同一 project id（覆盖恢复按 id 命中）
    const src = makeTmpDir();
    initProjectDir(src, makeConfig("proj-rule-new", "源书"));
    writeAgentsFile(src, "包内规则\n");
    const dst = makeTmpDir();
    initProjectDir(dst, makeConfig("proj-rule-new", "目标书"));
    writeAgentsFile(dst, "本机旧规则");
    const app = await openProject(dst);
    const fileName = fakeBackupName(12);
    mkdirSync(join(dst, BACKUPS_DIR_NAME), { recursive: true });
    writeFileSync(
      join(dst, BACKUPS_DIR_NAME, fileName),
      zipSync({
        [PROJECT_FILE_NAME]: readFileSync(join(src, PROJECT_FILE_NAME)),
        [OUTLINE_FILE_NAME]: readFileSync(join(src, OUTLINE_FILE_NAME)),
        [DATA_DB_FILE_NAME]: readFileSync(join(src, DATA_DB_FILE_NAME)),
        [AGENTS_FILE_NAME]: readFileSync(join(src, AGENTS_FILE_NAME)),
      }),
    );

    const res = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName }),
    });

    expect(res.status).toBe(200);
    expect(readAgentsFile(dst)).toBe("包内规则\n");
  });

  it("包内无规则且本机也无规则（ENOENT 容忍）→ 恢复不报错", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-rule-none", "双方无规则"));
    const app = await openProject(dir);
    const fileName = fakeBackupName(13);
    mkdirSync(join(dir, BACKUPS_DIR_NAME), { recursive: true });
    writeFileSync(join(dir, BACKUPS_DIR_NAME, fileName), bookZipBytes(dir));

    const res = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName }),
    });

    expect(res.status).toBe(200);
    expect(readAgentsFile(dir)).toBeNull();
  });
});

// ============ 书级提示词随包搬运（prompts.json 存在才打包；恢复严格镜像） ============

describe("书级提示词随包搬运（prompts.json）", () => {
  const PROMPTS = "prompts.json";

  it("createBackupZip：存在 → 条目含提示词内容；不存在 → 不含该条目", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-prompts-pack", "提示词打包"));
    await openProject(dir);
    const project = getCurrentProject() as NonNullable<ReturnType<typeof getCurrentProject>>;

    expect(Object.keys(unzipSync(createBackupZip(project)))).not.toContain(PROMPTS);

    writeFileSync(join(dir, PROMPTS), JSON.stringify({ version: 1, enabled: true, prompts: { novel: "书级覆盖" } }));
    const entries = unzipSync(createBackupZip(project));
    expect(Object.keys(entries).sort()).toEqual(
      [DATA_DB_FILE_NAME, OUTLINE_FILE_NAME, PROJECT_FILE_NAME, PROMPTS].sort(),
    );
    expect(new TextDecoder().decode(entries[PROMPTS])).toContain("书级覆盖");
  });

  it("白名单：prompts.json 放行，变体与大小写差异拒绝", () => {
    expect(isAllowedBackupEntry(PROMPTS)).toBe(true);
    expect(isAllowedBackupEntry("prompts.json.bak")).toBe(false);
    expect(isAllowedBackupEntry("Prompts.json")).toBe(false);
  });

  it("validateBackupPackage：带 prompts.json 的包有效（不报未知条目）", () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-prompts-valid", "带提示词包"));
    const zip = zipSync({
      [PROJECT_FILE_NAME]: readFileSync(join(dir, PROJECT_FILE_NAME)),
      [OUTLINE_FILE_NAME]: readFileSync(join(dir, OUTLINE_FILE_NAME)),
      [DATA_DB_FILE_NAME]: readFileSync(join(dir, DATA_DB_FILE_NAME)),
      [PROMPTS]: new TextEncoder().encode(JSON.stringify({ prompts: { novel: "x" } })),
    });
    expect(validateBackupPackage(zip).kind).toBe("novel");
  });

  it("restore：包内有 → 覆盖本机；包内无 → 删除本机（严格镜像）", async () => {
    const src = makeTmpDir();
    initProjectDir(src, makeConfig("proj-prompts-mirror", "源"));
    writeFileSync(join(src, PROMPTS), JSON.stringify({ version: 1, enabled: true, prompts: { novel: "包内提示词" } }));
    const dst = makeTmpDir();
    initProjectDir(dst, makeConfig("proj-prompts-mirror", "目标"));
    writeFileSync(join(dst, PROMPTS), JSON.stringify({ version: 1, enabled: true, prompts: { novel: "本机旧" } }));
    const app = await openProject(dst);

    const withPrompts = fakeBackupName(21);
    mkdirSync(join(dst, BACKUPS_DIR_NAME), { recursive: true });
    writeFileSync(
      join(dst, BACKUPS_DIR_NAME, withPrompts),
      zipSync({
        [PROJECT_FILE_NAME]: readFileSync(join(src, PROJECT_FILE_NAME)),
        [OUTLINE_FILE_NAME]: readFileSync(join(src, OUTLINE_FILE_NAME)),
        [DATA_DB_FILE_NAME]: readFileSync(join(src, DATA_DB_FILE_NAME)),
        [PROMPTS]: readFileSync(join(src, PROMPTS)),
      }),
    );
    const restored = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: withPrompts }),
    });
    expect(restored.status).toBe(200);
    expect(JSON.parse(readFileSync(join(dst, PROMPTS), "utf8")).prompts).toEqual({ novel: "包内提示词" });

    const noPrompts = fakeBackupName(22);
    writeFileSync(join(dst, BACKUPS_DIR_NAME, noPrompts), bookZipBytes(dst));
    const restoredOld = await app.request("/api/v1/project/backup/restore", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: noPrompts }),
    });
    expect(restoredOld.status).toBe(200);
    expect(existsSync(join(dst, PROMPTS))).toBe(false);
  });

  it("有在途对话 → 409 CHAT_BUSY（覆盖会消费运行时，不许静默掐断一轮回复）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-prompts-busy", "在途恢复"));
    const app = await openProject(dir);
    const fileName = fakeBackupName(23);
    mkdirSync(join(dir, BACKUPS_DIR_NAME), { recursive: true });
    writeFileSync(join(dir, BACKUPS_DIR_NAME, fileName), bookZipBytes(dir));

    const chat = beginActiveChat(dir);
    try {
      const res = await app.request("/api/v1/project/backup/restore", {
        method: "POST",
        headers: HOST_HEADERS,
        body: JSON.stringify({ fileName }),
      });
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("CHAT_BUSY");
    } finally {
      chat.release();
    }
  });
});

// ============ writeRawBackupFile（云端导入把 zip 原样落进新书 .backups/） ============

describe("writeRawBackupFile", () => {
  it("非法名（穿越/子路径/反斜杠/缺 .zip/随意名）→ 抛错且盘上无落点", () => {
    const dir = makeTmpDir();
    const illegal = ["../../evil.zip", "sub/好名.zip", "sub\\好名.zip", "20260813-101530123-自动-设备-人物0-设定0-章0", "随便名"];
    for (const fileName of illegal) {
      expect(() => writeRawBackupFile(dir, fileName, new Uint8Array([1, 2, 3])), `fileName=${fileName}`).toThrowError(
        HttpError,
      );
    }
    let code: string | undefined;
    try {
      writeRawBackupFile(dir, "../../evil.zip", new Uint8Array([1]));
    } catch (err) {
      code = (err as HttpError).code;
    }
    expect(code).toBe("VALIDATION_ERROR"); // 与 rename/restore 同一道 assertBackupFileNameFormat
    expect(readdirSync(dir)).toEqual([]); // 未建 .backups/、未落任何文件
    expect(existsSync(join(tmpRoot, "evil.zip"))).toBe(false); // 未逃出项目目录
  });

  it("合法名 → 原样落盘（字节一致）；同名已存在 → 保留原有那份（不覆盖）", () => {
    const dir = makeTmpDir();
    const fileName = fakeBackupName(1);

    writeRawBackupFile(dir, fileName, new Uint8Array([1, 2, 3]));

    const landed = join(dir, BACKUPS_DIR_NAME, fileName);
    expect([...readFileSync(landed)]).toEqual([1, 2, 3]);
    writeRawBackupFile(dir, fileName, new Uint8Array([9, 9])); // 同名再写一份不同的
    expect([...readFileSync(landed)]).toEqual([1, 2, 3]); // 原份保留（导入不覆盖已有备份）
  });
});
