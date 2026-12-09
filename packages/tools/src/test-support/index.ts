// tools 测试装配基座（唯一入口）
//
// 只搬「与所测行为无关的装配不变量」：每个用例一份临时目录（= 书籍目录，`outline.json` 的落点）
// + 一份空 `data.db`，用例结束关连接、删目录。fixture 形状（大纲树 / 实体）、断言顺序与断言取值
// 留在用例里（DAMP，不是 DRY）。约定见 `docs/design/build.md`「测试装配（test-support）」：
// 每个导出最多 2 个参数、变体传数据不传开关；导出名不以 `use` 开头（仓库只开
// `react-hooks/rules-of-hooks`，顶层调用会被误判成 Hook）。
// 清理带 `maxRetries`：Windows 上目录仍被 SQLite 句柄占着时 `force` 只吞 ENOENT、其余抛 EPERM。

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach } from "vitest";
import { closeDatabase, openDatabase, type Db } from "@whispering233/ai-editor-db";

export interface ToolFixture {
  /** 本用例的临时书籍目录（工具的 `outlineDir`；用例结束删除） */
  readonly dir: string;
  /** `<dir>/data.db` 连接（用例结束关闭） */
  readonly db: Db;
}

/**
 * 每个用例一份临时目录 + 空库。模块顶层调用一次；用例自己的 `beforeEach` 排在它之后，
 * 可以放心往里写 fixture（大纲树 / project.json / 实体）。
 */
export function tempToolFixture(prefix: string): ToolFixture {
  let dir: string | undefined;
  let db: Db | undefined;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), prefix));
    db = openDatabase(join(dir, "data.db"));
  });
  afterEach(() => {
    if (db !== undefined) closeDatabase(db);
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    db = undefined;
    dir = undefined;
  });

  const read = <Value>(value: Value | undefined, field: string): Value => {
    if (value === undefined) throw new Error(`tempToolFixture: \`${field}\` 在 beforeEach 之后才能读`);
    return value;
  };
  return {
    get dir(): string {
      return read(dir, "dir");
    },
    get db(): Db {
      return read(db, "db");
    },
  };
}
