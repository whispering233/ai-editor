// 历史会话的上下文占用**估算**（实时帧的占用来自 pi getContextUsage，历史会话没有现场）：磁盘会话按 pi 的压缩感知重放后交给 pi-ai 的
// estimateContextTokens——**不自建估算器**（chars→token 是 pi 的口径）；结果**必须带 estimated 标记**下发，估算值不得冒充实测。见 docs/design/20-context.md §2.1。

import { estimateContextTokens } from "@earendil-works/pi-ai/utils/estimate";
import { buildSessionProjection, convertToLlm, type SessionEntry } from "@earendil-works/pi-coding-agent";

/** 估算某条分支的上下文占用 token 数；`<= 0`（空会话 / 投影为空）→ null（调用方据此不给占用数字）。
 * `entries` = `SessionManager.getEntries()`；`leafId` 缺省 = 活动叶子（历史预览也走同一函数，只看那一条分支）。 */
export function estimateSessionContextTokens(
  entries: readonly SessionEntry[],
  leafId?: string | null,
): number | null {
  const projection = buildSessionProjection([...entries], leafId ?? undefined);
  // **必须先 `convertToLlm`**：投影带着 pi-ai 估算器不认的 role（未知 role 会 `TypeError: content is not iterable`）；
  // 用 pi 自己的转换（压缩摘要拼成 user 文本、bash 执行转文本），换算口径才与发给模型的那份上下文一致。
  const { tokens } = estimateContextTokens(convertToLlm(projection.messages));
  return tokens > 0 ? tokens : null;
}
