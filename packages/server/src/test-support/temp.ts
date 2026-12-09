// 测试装配基座：临时目录
//
// Windows 上 `rmSync(..., { force: true })` 只吞 ENOENT——目录仍被句柄占着（SQLite 的
// -wal/-shm、pi 的 session 追加流）时抛 EPERM，POSIX 上却合法 ⇒ 这类失败「本机红、CI 绿」。
// 所以清理一律带 `maxRetries` + `retryDelay`（约定出处：`docs/design/build.md`）。

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onCleanup } from "./lifecycle.js";

const RM_OPTIONS = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 } as const;

/** 建一个临时目录并登记清理（清理顺序由 `lifecycle.ts` 的 LIFO 栈保证） */
export function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  onCleanup(() => {
    rmSync(dir, RM_OPTIONS);
  });
  return dir;
}

export interface TempDirs {
  /** 新建一个临时目录（自动登记清理） */
  make(prefix?: string): string;
}

/** 用例自用的临时目录（书籍 fixture 用 `createTestBook`，不必经过这里） */
export function tempDirs(): TempDirs {
  return { make: (prefix = "ai-editor-case-") => makeTempDir(prefix) };
}
