// 执行类工具：参考资料
// execute_create_reference——propose_create_reference 确认后经 executeProposal 调度，
// 复用 executeCreateEntity（type='reference' + data 合并），补 data.type 缺省 material。
// 与 S6.7 其他执行工具同：不注册 registry（LLM 不可见）。
//
// 正文装载（卡 12.9，与 12.7a 的服务端约定一致）：
// - 提案的 `data.content` = **纯文本摘录**（可含换行），落库时从 entities.data 拆出
//   （`data` 只留 type/url/tags 等短字段）
// - 真相 = `document_records.content`：按行拆为**段落块**（shared `plainTextToParagraphBlocks`
//   ——每行一个 paragraph；不引 @blocknote，服务端不解析块语义，也不做 markdown 转换，
//   作者在编辑器里自行排版）
// - `content_text` = **由块内容重算**（shared `blocksToPlainMd`）——对齐 docs/db/10-db-novel.md
//   「投影单一写入人」：投影只能从真相派生，提交的纯文本不得直接当投影落库
//   （提交文本的单换行 ≠ 投影的块间空行，直落会让工具读到的文本与编辑器所见不一致）
// - 同一事务写入：实体行与文档行要么都在，要么都不在

import { DEFAULT_REFERENCE_TYPE, blocksToPlainMd, plainTextToParagraphBlocks } from "@whispering233/ai-editor-shared";
import { nowIso, upsertDocument, withTransaction } from "@whispering233/ai-editor-db";
import type { ExecutorResult, ExecutorFn } from "./types.js";
import { requireRecord, requireString } from "./types.js";
import { executeCreateEntity } from "./entity.js";

/** 拆出提案 data 里的纯文本正文（未携带 → null = 先建条目后写正文，不落文档行） */
function splitContent(data: Record<string, unknown>): { content: string | null; rest: Record<string, unknown> } {
  const raw = data.content;
  const rest = { ...data };
  delete rest.content;
  if (raw === undefined) return { content: null, rest };
  if (typeof raw !== "string") {
    throw new Error("执行参数缺失或非法: data.content");
  }
  return { content: raw, rest };
}

/** execute_create_reference（「参考资料写入」：确认后写入实体 + 正文文档行，type 缺省 material） */
export const executeCreateReference: ExecutorFn = (ctx, proposal): ExecutorResult => {
  const args = proposal.args;
  const name = requireString(args, "name");
  const data = requireRecord(args, "data") as Record<string, unknown>;
  const { content, rest } = splitContent(data);
  const now = nowIso();
  return withTransaction(ctx.db, () => {
    const created = executeCreateEntity(ctx, {
      ...proposal,
      args: {
        type: "reference", // 固定实体类型（第 7 种实体）
        name,
        data: { ...rest, type: rest.type ?? DEFAULT_REFERENCE_TYPE }, // data.type 缺省值取 shared 常量
      },
    });
    if (content !== null) {
      const blocks = plainTextToParagraphBlocks(content);
      upsertDocument(ctx.db, {
        ownerKind: "reference",
        ownerId: requireString(created, "id"), // executeCreateEntity 恒返回新 id（防御取用）
        content: JSON.stringify(blocks),
        contentText: blocksToPlainMd(blocks), // 投影从块重算，绝不等于提交原文
        now,
      });
    }
    return created;
  });
};
