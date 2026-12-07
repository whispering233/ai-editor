// pi 运行时：历史会话的上下文占用**估算**（2026-12）
//
// 契约 = docs/api/80-api-chat.md「会话用量字段」；口径 = docs/design/20-context.md §2.1。
//
// 为什么需要它：实时帧的占用来自 pi `getContextUsage()`（provider 上报的实测值），而历史会话没有
// 那次请求的现场——pi 的 `estimateProjectedContextTokens` 走的是未导出的内部路径，**公开的只有**
// pi-ai 的 `estimateContextTokens(...)`（`exports["./utils/*"]`）。所以本模块的职责就一条：
// 「把磁盘上的会话按 pi 的压缩感知重放变成消息数组，交给 pi-ai 估算」。
//
// **不自建估算器**：chars→token 的换算是 pi 的口径（`CHARS_PER_TOKEN = 3.5`），自己再写一份就是
// 第二事实源；中文场景本来就会系统性偏离，两份偏离还会互相打架。
// **结果必须带 `estimated` 标记下发**（服务端置位）——估算值不得冒充实测，见 20-context.md §2.1。

import type { Message } from "@earendil-works/pi-ai";
import { estimateContextTokens } from "@earendil-works/pi-ai/utils/estimate";
import { buildSessionProjection, type SessionEntry } from "@earendil-works/pi-coding-agent";

/**
 * 估算某条分支的上下文占用量。
 *
 * @param entries 会话文件的全部条目（`SessionManager.getEntries()`）
 * @param leafId 目标叶子（缺省 = 活动叶子）；历史预览也走同一函数，只看那一条分支
 * @returns 估算 token 数；`<= 0`（空会话 / 投影为空）→ null，调用方据此不给占用数字
 */
export function estimateSessionContextTokens(
  entries: readonly SessionEntry[],
  leafId?: string | null,
): number | null {
  const projection = buildSessionProjection([...entries], leafId ?? undefined);
  // `AgentMessage` 比 pi-ai 的 `Message` 宽（多 `custom` / `branchSummary` / `compactionSummary`
  // 三种 role）。这里**刻意**不筛掉它们：pi 自己的 `estimateProjectedContextTokens` 也是把同一个
  // 数组原样交给 `estimateContextTokens`（估算器按 role 分派，未知 role 走 assistant 分支逐块计字）。
  // 收窄成 `Message[]` 只是为了让 TS 签名对上，运行时形状与 pi 完全一致。
  // SAFETY: `AgentMessage[]` 与 `Message[]` 的运行时形状由 pi 的会话投影保证（同一数组 pi 内部
  // 直接传给 `estimateContextTokens`）；差异只在类型层面多三种 role，估算器按 role 分派、不会读到缺字段。
  const { tokens } = estimateContextTokens(projection.messages as unknown as readonly Message[]);
  return tokens > 0 ? tokens : null;
}
