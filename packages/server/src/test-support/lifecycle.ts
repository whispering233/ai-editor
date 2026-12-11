// 测试装配基座：teardown 生命周期（**本目录唯一注册 afterEach 的地方**）——用 LIFO 栈固定顺序：**必须**先关句柄、再删目录。
// 为什么集中：Windows 上 `-wal` / `-shm` 还占着目录时 `rmSync` 抛 EPERM；各模块各注册会把顺序交给 import 顺序（vitest 按注册逆序跑），表现为「偶发 EPERM / 偶发连接泄漏」。见 docs/design/build.md §测试装配。

import { afterEach } from "vitest";

type Cleanup = () => void | Promise<void>;

const stack: Cleanup[] = [];

/** 登记一条 teardown（LIFO：后登记者先执行 ⇒ 句柄先关、目录后删） */
export function onCleanup(fn: Cleanup): void {
  stack.push(fn);
}

afterEach(async () => {
  // LIFO：pop 出来的就是「后登记者先执行」
  const pending: Cleanup[] = [];
  while (stack.length > 0) {
    const fn = stack.pop();
    if (fn !== undefined) pending.push(fn);
  }
  const errors: unknown[] = [];
  for (const fn of pending) {
    try {
      await fn();
    } catch (err) {
      errors.push(err);
    }
  }
  // 单条清理失败不阻断其余清理，但要在用例结束后把第一个错误抛出来（不静默吞）
  if (errors.length > 0) {
    throw errors[0];
  }
});
