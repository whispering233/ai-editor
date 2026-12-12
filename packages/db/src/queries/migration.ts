import Database from "better-sqlite3";
import { copyFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { createTables, getUserVersion, SCHEMA_VERSION, setUserVersion } from "../schema.js";
import { OUTLINE_FILE_NAME, writeOutlineFile } from "../storage/outline.js";
import { MIGRATIONS, type Migration, type MigrationContext } from "../migrations/index.js";

export const DATA_DB_FILE_NAME = "data.db";

export interface MigrationResult {
  rebuilt: boolean;
  migrated?: boolean;
  fromVersion?: number;
  toVersion: number;
  backups: string[];
}

export interface RebuildOutput {
  db: Db;
  result: MigrationResult;
}

export class SchemaVersionError extends Error {
  readonly version: number;
  readonly current: number;
  constructor(version: number, current: number) {
    super(`项目 data.db 版本 (${version}) 高于当前程序版本 (${current})，请升级程序后打开`);
    this.name = "SchemaVersionError";
    this.version = version;
    this.current = current;
  }
}

interface SchemaSnapshot {
  objects: string[];
  tables: string[];
}

function normalizeSqlText(sql: string): string {
  return sql.replace(/\s+/g, " ").trim().toLowerCase();
}

function readSchemaSnapshot(db: Db): SchemaSnapshot {
  const rows = db
    .prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")
    .all() as Array<{ type: string; name: string; sql: string | null }>;
  return {
    objects: rows.map((r) => `${r.type}:${r.name}:${normalizeSqlText(r.sql ?? "")}`),
    tables: rows.filter((r) => r.type === "table").map((r) => r.name),
  };
}

function currentSchemaSnapshot(): SchemaSnapshot {
  const reference = new Database(":memory:");
  try {
    createTables(reference);
    return readSchemaSnapshot(reference);
  } finally {
    reference.close();
  }
}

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
  if (current > SCHEMA_VERSION) {
    closeDatabase(db);
    throw new SchemaVersionError(current, SCHEMA_VERSION);
  }
  if (current === 0 && isEmptyFreshLibrary(db)) {
    setUserVersion(db, SCHEMA_VERSION);
    return { db, result: { rebuilt: false, toVersion: SCHEMA_VERSION, backups: [] } };
  }
  if (hasMigrationPath(current, SCHEMA_VERSION, opts.migrations ?? MIGRATIONS)) {
    try {
      const { snapshot } = runMigrations(db, {
        migrations: opts.migrations ?? MIGRATIONS,
        targetVersion: SCHEMA_VERSION,
        dbPath,
        projectRoot: dir,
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
      closeDatabase(db);
      throw err;
    }
  }
  return rebuildProjectStorage(db, dir, dbPath, current);
}

export function hasMigrationPath(
  fromVersion: number,
  targetVersion: number,
  migrations: readonly Migration[] = MIGRATIONS,
): boolean {
  if (fromVersion >= targetVersion) return true;
  for (let v = fromVersion + 1; v <= targetVersion; v++) {
    if (!migrations.some((m) => m.version === v)) return false;
  }
  return true;
}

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

  let snapshot: string | null = null;
  if (opts.dbPath !== undefined) {
    checkpointWal(db);
    snapshot = snapshotDbFile(opts.dbPath, fromVersion);
  }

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

export function snapshotDbFile(dbPath: string, fromVersion: number): string {
  const ts = new Date().toISOString().replace(/[-:]/g, "");
  const backupPath = `${dbPath}.v${fromVersion}.${ts}.bak`;
  copyFileSync(dbPath, backupPath);
  return backupPath;
}

export function checkpointWal(db: Db): void {
  db.pragma("wal_checkpoint(TRUNCATE)");
}

export function rebuildProjectStorage(db: Db, dir: string, dbPath: string, oldVersion: number): RebuildOutput {
  checkpointWal(db);
  closeDatabase(db);

  const dbBackup = backupDbFile(dbPath, oldVersion);
  const outlineBackup = backupOutlineFile(dir, oldVersion);

  rmSync(dbPath, { force: true });
  rmSync(`${dbPath}-wal`, { force: true });
  rmSync(`${dbPath}-shm`, { force: true });

  const fresh = openDatabase(dbPath);
  setUserVersion(fresh, SCHEMA_VERSION);

  const emptyTree: OutlineFileTree = { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] };
  writeOutlineFile(dir, emptyTree);

  const backups = [dbBackup, ...(outlineBackup === null ? [] : [outlineBackup])];
  return {
    db: fresh,
    result: { rebuilt: true, fromVersion: oldVersion, toVersion: SCHEMA_VERSION, backups },
  };
}

export function backupDbFile(dbPath: string, oldVersion: number): string {
  const backupPath = `${dbPath}.v${oldVersion}.bak`;
  copyFileSync(dbPath, backupPath);
  return backupPath;
}

export function backupOutlineFile(dir: string, oldVersion: number): string | null {
  const src = join(dir, OUTLINE_FILE_NAME);
  if (!existsSync(src)) return null;
  const backupPath = join(dir, `${OUTLINE_FILE_NAME}.v${oldVersion}.bak`);
  copyFileSync(src, backupPath);
  return backupPath;
}
