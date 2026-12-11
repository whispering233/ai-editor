// 执行类工具：Delta（`add_delta`）。executor **直写 db 绕过 REST 校验**，故三道兜底都在本文件内、同一事务内、校验先于写入：锚点仅章（`requireChapterNode`）、`assertFactFieldsSetOnly`（拒非 `set` 的 hook.status 变更，理由见 docs/design/10-data-model.md §4）、`assertRemovedCharacterFields`（拒 character 的 `status` / `abilities`，仅手工构造 proposal 可达）。
// 两道兜底的字段白名单单源 = shared 常量（与提案层同源）；`description` 取 **`proposal.summary`**（args 不带该字段）；`order` 由 db 层全局单调生成（`insertDelta` 事务内 MAX+1），此处无 order 入参。

import { insertDelta } from "@whispering233/ai-editor-db";
import type { DeltaChange } from "@whispering233/ai-editor-shared";
import { assertFactFieldsSetOnly, assertRemovedCharacterFields } from "../proposal/delta.js";
import { requireChapterNode } from "../proposal/types.js";
import { requireArray, requireString, type ExecutorFn } from "./types.js";

/** add_delta（add_delta(node_id, target, changes) → id） */
export const executeAddDelta: ExecutorFn = (ctx, proposal) => {
  const args = proposal.args;
  const nodeId = requireString(args, "node_id");
  const targetType = requireString(args, "target_type");
  const changes = requireArray(args, "changes") as DeltaChange[]; // 提案层 schema 已校验 deltaChangeSchema
 // 章级兜底：节点存在且未软删 + type === "chapter"（卷/场景拒绝）
  requireChapterNode(ctx, nodeId, "变更记录锚点");
 // 事实字段兜底：与提案层共用同一白名单与文案（executor 直写 db 绕过提案层）
  assertFactFieldsSetOnly(targetType, changes);
 // character 已移除字段兜底：同源守卫，补齐两层同口径
  assertRemovedCharacterFields(targetType, changes);
  const row = insertDelta(ctx.db, {
    nodeId,
    targetType,
    targetId: requireString(args, "target_id"),
    changes,
    description: proposal.summary,
  });
  return { id: row.id };
};
