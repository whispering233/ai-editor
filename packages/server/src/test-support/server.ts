// 测试装配基座：经 `startServer` 装配真实 app
//
// 用途 = 守卫挂载点、SPA 兜底、启动/待命流程这类**只有 index.ts 才装得出来**的行为；
// 手搭 Hono 会漏掉「少挂一组 / 顺序挂错」，那正是这些用例要咬的缺陷。
// 端口恒 `0`（系统分配）：分段隔离的端口窗口留给 `index.test.ts` 的端口策略用例独占。

import { startServer } from "../index.js";
import type { ServerHandle } from "../index.js";
import type { TestBook } from "./book.js";
import { onCleanup } from "./lifecycle.js";

/** 启动真实服务并登记关闭（teardown 顺序由 `lifecycle.ts` 的 LIFO 栈保证） */
export async function bootTestServer(book: TestBook): Promise<ServerHandle> {
  const handle = await startServer(book.root, { port: 0 });
  onCleanup(async () => {
    await handle.close();
  });
  return handle;
}
