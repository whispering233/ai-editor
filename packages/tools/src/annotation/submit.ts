// 提交工具：submit_annotations（段落批注，2026-12）
//
// 语义（docs/design/95-annotations.md §3.3–§3.4、docs/api/tool-calling.md「段落批注」）：
// 批注**不是提案**——它是 AI 自己的产出（同练习 / 推演提交工具族：直接写库、`details` 随帧下发），
// 不改任何创作数据。工具**只写批注表**，不写正文（红线的结构保证：本文件里没有 `writeFile`）。
//
// 四条校验（**整批任一失败即抛错，不写半批**）：
// 0. `kind` 由 schema 枚举挡（4 类；`general` 不在枚举）
// 1. `quote` 必须是该章 `content_text` 的子串 —— 挡住「编造一句没写过的话来锚定」
// 2. `quote` 必须**落在同一个块内**（不含空行）—— 客户端按块渲染高亮，跨段引文必落 orphan
// 3. 条数 1..N 由 schema 挡；空字段同理（`minLength: 1`）
// 4. 同章同 `quote` 且 `status = open` 的已存在 ⇒ **跳过并计入 `skipped`**（重审同一章是常态，
//    不该因此报错；已 resolved / dismissed 的不算占位，重审可以再提一次）
//
// 返回值：`ToolAckResult` 信封——`ack` 一句话（写入 N / 跳过 M），`details` = 落库结果
// （新建的批注行 + 跳过的原句）。信封拆分在 agent 适配层，见 `registry.ts` 的注释。

import { insertAnnotation, findOpenAnnotationByQuote, type AnnotationRow } from "@whispering233/ai-editor-db";
import type { ToolContext } from "../context.js";
import type { ToolAckResult } from "../registry.js";
import type { SubmitAnnotationsArgs } from "../schemas/index.js";

/** 提交结果：新建的批注行 + 被跳过的原句（同 quote 已有 open 批注） */
export interface SubmitAnnotationsDetails {
  /** 本次真正写入的批注（顺序 = 提交序） */
  created: AnnotationRow[];
  /** 因「同 quote 已有 open 批注」被跳过的原句 */
  skipped: string[];
}

export type SubmitAnnotationsResult = ToolAckResult<SubmitAnnotationsDetails>;

/**
 * 提交本章批注（`annotation_records` 的唯一 AI 写入点）。
 * @throws Error `ToolContext.annotationReview` 缺失（装配错误）；quote 不在正文里 / 跨段
 */
export function runSubmitAnnotations(ctx: ToolContext, args: SubmitAnnotationsArgs): SubmitAnnotationsResult {
  const review = ctx.annotationReview;
  if (review === undefined) {
    throw new Error(
      "submit_annotations 只应在批注审稿的那一轮调用：ToolContext.annotationReview 缺失（装配错误——服务端应在带 context.annotation_review 的请求上注入 chapterId / chapterText）",
    );
  }

  // 先整批校验，再写：任何一条不合格都不落库（否则模型会看到半批成功）
  for (const item of args.items) {
    assertQuoteIsVerbatim(item.quote, review.chapterText, review.chapterId);
  }

  const now = new Date().toISOString();
  const created: AnnotationRow[] = [];
  const skipped: string[] = [];
  for (const item of args.items) {
    // 去重口径 = 「同 quote 且仍 open」：已处理过的不占位（重审可以再提，作者也可以改主意）
    if (findOpenAnnotationByQuote(ctx.db, review.chapterId, item.quote) !== null) {
      skipped.push(item.quote);
      continue;
    }
    created.push(
      insertAnnotation(ctx.db, {
        chapterId: review.chapterId,
        quote: item.quote,
        body: item.body,
        kind: item.kind,
        now,
      }),
    );
  }

  return { ack: ackText(created.length, skipped.length), details: { created, skipped } };
}

/**
 * 原句必须是**逐字引用**且落在同一块内。
 * 跨段判据 = 含空行（块之间的分隔）；正文里正常的段内换行不算跨段。
 */
function assertQuoteIsVerbatim(quote: string, chapterText: string, chapterId: string): void {
  if (!chapterText.includes(quote)) {
    throw new Error(
      `quote 不是本章正文里的原句（章 ${chapterId}）：请逐字复制你确实读到的那一句，不要改写、不要拼接。收到的 quote = ${JSON.stringify(quote)}`,
    );
  }
  if (/\n[ \t]*\n/.test(quote)) {
    throw new Error(
      "quote 跨段了：引文必须落在同一个段落里（客户端按段落渲染高亮，跨段引用会变成失效锚点）。请只引一句、需要指出多处就分多条提交",
    );
  }
}

/** 回填模型的一句话（结构化结果走 details，正文不复述批注列表） */
function ackText(createdCount: number, skippedCount: number): string {
  if (createdCount === 0 && skippedCount > 0) {
    return `本批 ${skippedCount} 条都已存在未处理的批注，没有新增（改完再提或让作者处理完再来）`;
  }
  const skipText = skippedCount > 0 ? `，跳过重复 ${skippedCount} 条` : "";
  return `已提交 ${createdCount} 条批注${skipText}`;
}
