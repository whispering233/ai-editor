import { insertAnnotation, findOpenAnnotationByQuote, type AnnotationRow } from "@whispering233/ai-editor-db";
import type { ToolContext } from "../context.js";
import type { ToolAckResult } from "../registry.js";
import type { SubmitAnnotationsArgs } from "../schemas/index.js";

export interface SubmitAnnotationsDetails {
  created: AnnotationRow[];
  skipped: string[];
}

export type SubmitAnnotationsResult = ToolAckResult<SubmitAnnotationsDetails>;

export function runSubmitAnnotations(ctx: ToolContext, args: SubmitAnnotationsArgs): SubmitAnnotationsResult {
  const review = ctx.annotationReview;
  if (review === undefined) {
    throw new Error(
      "submit_annotations 只应在批注审稿的那一轮调用：ToolContext.annotationReview 缺失（装配错误——服务端应在带 context.annotation_review 的请求上注入 chapterId / chapterText）",
    );
  }

  for (const item of args.items) {
    assertQuoteIsVerbatim(item.quote, review.chapterText, review.chapterId);
  }

  const now = new Date().toISOString();
  const created: AnnotationRow[] = [];
  const skipped: string[] = [];
  for (const item of args.items) {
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

function ackText(createdCount: number, skippedCount: number): string {
  if (createdCount === 0 && skippedCount > 0) {
    return `本批 ${skippedCount} 条都已存在未处理的批注，没有新增（改完再提或让作者处理完再来）`;
  }
  const skipText = skippedCount > 0 ? `，跳过重复 ${skippedCount} 条` : "";
  return `已提交 ${createdCount} 条批注${skipText}`;
}
