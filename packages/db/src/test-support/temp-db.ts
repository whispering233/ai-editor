// 测试装配基座：临时目录与库连接
//
// 只搬「与所测行为无关的装配不变量」：临时目录的建 / 删、连接在用例结束后的关闭。
// 迁移用例仍直用 `openDatabase` + `setUserVersion`（那是被测口径，见 `docs/design/build.md`
// 「测试装配（test-support）」）。
//
// 清理一律带 `maxRetries` + `retryDelay`：Windows 上目录仍被 SQLite 句柄占着时
// `rmSync({ force: true })` 只吞 ENOENT、其余抛 EPERM（POSIX 不报）。

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";

import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { DATA_DB_FILE_NAME } from "../queries/migration.js";

const RM_OPTIONS = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 } as const;

export interface TempDb {
  /** 本用例的临时目录（首次访问创建，用例结束删除） */
  readonly dir: string;
  /** `<dir>/data.db`（迁移用例传给 `runMigrations` 的路径） */
  readonly dbPath: string;
  /** 在临时目录里开一个库并登记关闭（缺省 `data.db`；旧版本 fixture 也走它） */
  open(name?: string): Db;
  /** 登记用例自建的连接（如绕过 `openDatabase` 手工建的旧版库），用例结束一并关闭 */
  track(db: Db): Db;
}

/** 每个用例一份临时目录 + 连接登记表；模块顶层调用一次即可 */
export function tempDb(prefix: string): TempDb {
  let dir: string | undefined;
  let opened: Db[] = [];
  const ensureDir = (): string => (dir ??= mkdtempSync(join(tmpdir(), prefix)));

  afterEach(() => {
    for (const db of opened) closeDatabase(db);
    opened = [];
    if (dir !== undefined) rmSync(dir, RM_OPTIONS);
    dir = undefined;
  });

  return {
    get dir(): string {
      return ensureDir();
    },
    get dbPath(): string {
      return join(ensureDir(), DATA_DB_FILE_NAME);
    },
    open(name = DATA_DB_FILE_NAME): Db {
      const db = openDatabase(join(ensureDir(), name));
      opened.push(db);
      return db;
    },
    track(db: Db): Db {
      opened.push(db);
      return db;
    },
  };
}
