// 提案类工具：参考资料
// propose_create_reference——AI 读到灵感/素材后建议保存为参考资料（外部素材/灵感笔记，非本书正文）
//
// 语义对齐 S6.6 提案工具：build 只产出提案对象（不落盘），run 返回 { proposal_id, summary }
// （tool_result 不含预览细节，防 LLM 重复提案）；无引用对象（新实体 id 由执行时生成）。
// 参数 = ./schemas 的 ProposeCreateReferenceArgs（name 必填 + type/content/url/tags 可选）
// 执行：确认后 executeCreateReference 经 executeProposal 调度（executor/reference.ts）——
// content 是**纯文本摘录**，落库时从 data 拆出写进 document_records（不写 entities.data）。
// 来源判重（2026-11）：带 url 且命中已有参考资料时，把「（该来源已存在《X》）」追加进一句话摘要
// （summary 恒显示，不另开 preview 字段）——**只告知不拦截**，提案照常产出。

import { normalizeSourceUrl, REFERENCE_EXCERPT_PREVIEW_CHARS, truncate } from "@whispering233/ai-editor-shared";
import { listEntities } from "@whispering233/ai-editor-db";
import type { ProposeCreateReferenceArgs } from "../schemas/index.js";
import type { ToolContext } from "../context.js";
import { buildProposal, checkProposalAborted, type ToolProposalResult } from "./types.js";

/** 首行（摘录预览只看首行；`\r\n` 与 `\n` 同口径） */
function firstLineOf(text: string): string {
  return text.split(/\r?\n/)[0];
}

/** 非空来源字符串（`null` / 空串 / 纯空白按「没填」处理）：schema 允许 `url` 为 `null`，
 * 直接落 data 会写进脏值（`data.url = null`）——预览与提案载荷两处共用这一个守卫 */
function nonEmptyUrl(value: string | null | undefined): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/**
 * 来源命中已有参考资料（未软删）的条目名——**只告知不拦截**（同一来源允许不同摘录，最终由用户确认）。
 * 无来源（`null` / 空串 / 纯空白）或**归一后为空**时不查库：db 对归一为空的 `filters.url` 视为
 * 「不过滤」（见 `EntityListQuery.filters`），传进去会命中任意一条参考资料而误报「该来源已存在」。
 * 比对口径由 db 侧承担（两侧都过 shared `normalizeSourceUrl`），此处只用它判断「是否真有来源」。
 */
function existingReferenceName(ctx: ToolContext, url: string | undefined): string | undefined {
  if (url === undefined || normalizeSourceUrl(url) === "") return undefined;
  return listEntities(ctx.db, { type: "reference", filters: { url }, limit: 1 }).items[0]?.name;
}

/**
 * 预览投影（proposal-card 展示用）：短字段原样 + 正文只给**首行截断**（`REFERENCE_EXCERPT_PREVIEW_CHARS`）。
 * 提案 args 里的 content 保持完整（确认执行用它）——预览只是展示投影，不得反向裁剪提案正文。
 * 返回对象自带 `type` / `args`：`toProposalPayload` 的 preview 是整体替换默认 `{ type, args }` 的形状。
 */
function previewOf(args: ProposeCreateReferenceArgs): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  if (args.type !== undefined) data.type = args.type;
  const url = nonEmptyUrl(args.url);
  if (url !== undefined) data.url = url;
  if (args.tags !== undefined) data.tags = args.tags;
  if (args.content !== undefined) {
    data.content = truncate(firstLineOf(args.content), REFERENCE_EXCERPT_PREVIEW_CHARS);
  }
  return { type: "propose_create_reference", args: { name: args.name, data } };
}

/** 产出创建参考资料提案（无引用对象——新实体 id 由执行时生成）
 * data 只带短字段（type/url/tags）+ 待拆出的 content（纯文本摘录）；
 * url 参数映射为 data.url（来源列唯一认的字段），未填时 url 缺席 */
export function buildProposeCreateReference(ctx: ToolContext, args: ProposeCreateReferenceArgs): ReturnType<typeof buildProposal> {
  const data: Record<string, unknown> = {};
  if (args.type !== undefined) data.type = args.type;
  if (args.content !== undefined) data.content = args.content;
  // url → data.url（详情/列表来源列只认 url；kind/file_name 等文件机制字段已废弃，不读）
  const url = nonEmptyUrl(args.url);
  if (url !== undefined) data.url = url;
  if (args.tags !== undefined) data.tags = args.tags;
  // 来源命中已有条目只写进 summary（恒显示：折叠态与 tool_result 都看得到），不新增 preview 字段
  const existingName = existingReferenceName(ctx, url);
  const sourceHint = existingName === undefined ? "" : `（该来源已存在《${existingName}》）`;
  return buildProposal(
    ctx,
    "propose_create_reference",
    { name: args.name, data },
    [],
    `创建参考资料「${args.name}」${args.type !== undefined ? `（${args.type}）` : ""}${sourceHint}`,
    previewOf(args),
  );
}

/** propose_create_reference run：中止检查 + 产出结果 */
export function runProposeCreateReference(
  ctx: ToolContext,
  args: ProposeCreateReferenceArgs,
  signal?: AbortSignal,
): ToolProposalResult {
  checkProposalAborted(signal);
  const proposal = buildProposeCreateReference(ctx, args);
  return { proposal_id: proposal.proposal_id, summary: proposal.summary };
}
