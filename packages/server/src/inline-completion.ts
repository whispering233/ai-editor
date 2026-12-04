// 行内补全：注入段装配 + 流中止守卫（契约见 docs/design/90-inline-completion.md §2 / §4）
//
// 两条边界都在这里落地：
// 1. **注入段只给事实**——光标前正文（客户端上传，唯一允许的文本入参）、章的计划摘要 / 实际摘要 /
//    结构字段、上一章结尾、本章出场实体名录（复用小说分析的实体词典，不新写一套匹配）。
//    **不注入光标之后的正文**：模型看到下文就会往回倒，变成「改写」而不是「续写」。
// 2. **止损**——字数上界与「不跨段」的唯一判定在 shared（`isCompletionOverflow`），
//    本模块只负责「越界就 abort」：止损的是 token，不是显示（显示截断由 `trimCompletionText` 两端共用）。
import {
  findOutlineNode,
  getDocument,
  listEntityNames,
  readOutlineFile,
} from "@whispering233/ai-editor-db";
import {
  INLINE_SUGGESTION_MAX_ENTITIES,
  INLINE_SUGGESTION_PREV_TAIL_CHARS,
  isCompletionOverflow,
  orderVisibleChapters,
  truncate,
  type EntityType,
} from "@whispering233/ai-editor-shared";
import { buildEntityDictionary } from "./analysis/dictionary.js";
import { tokenizeText } from "./analysis/tokenize.js";
import { HttpError } from "./middleware/error.js";
import type { ProjectContext } from "./project-context.js";

/** 入词典的实体类型：与分析内核同一口径（人物 / 设定 / 地点） */
const DICTIONARY_ENTITY_TYPES: readonly EntityType[] = ["character", "setting", "location"];

/** 注入段里「只出现过的名字」这一节的上限提示（数值单源在 shared，此处只做展示） */
function entityLine(names: readonly string[]): string | undefined {
  if (names.length === 0) return undefined;
  return `## 本章已出现的人物与地点（只能按这些名字称呼，不得改名或另造）\n${names.join("、")}`;
}

/** 取文末若干字符（`truncate` 留头，这里要留尾，所以单写一个） */
function tailOf(text: string, chars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= chars) return trimmed;
  return trimmed.slice(trimmed.length - chars);
}

/**
 * 场景结构字段 → 一行说明（只给有的项；全空返回 undefined）。
 * 字段语义见 `docs/db/40-db-files.md` 的章节点四件套。
 */
function structureLine(data: Record<string, unknown> | undefined): string | undefined {
  if (data === undefined) return undefined;
  const parts: string[] = [];
  const fn = data.function;
  const tension = data.tension;
  const tags = data.tags;
  if (typeof fn === "string" && fn.trim() !== "") parts.push(`结构功能：${fn}`);
  if (typeof tension === "string" && tension.trim() !== "") parts.push(`冲突强度：${tension}`);
  if (Array.isArray(tags) && tags.length > 0) {
    const tagText = tags.filter((tag): tag is string => typeof tag === "string" && tag.trim() !== "").join(" / ");
    if (tagText !== "") parts.push(`剧情线：${tagText}`);
  }
  return parts.length === 0 ? undefined : `## 本章结构\n${parts.join(" · ")}`;
}

/** 光标前正文里出现过的实体名（顺序 = 首次出现；去重；截到上限） */
function entitiesInText(project: ProjectContext, text: string): string[] {
  if (text.trim() === "") return [];
  const dictionary = buildEntityDictionary(
    listEntityNames(project.db, DICTIONARY_ENTITY_TYPES).map((row) => ({
      name: row.name,
      alias: row.alias ?? undefined,
    })),
  );
  if (dictionary.matcher === null) return [];
  const names: string[] = [];
  const seen = new Set<string>();
  for (const token of tokenizeText(text, dictionary)) {
    if (token.kind !== "entity" || seen.has(token.word)) continue;
    seen.add(token.word);
    names.push(token.word);
    if (names.length >= INLINE_SUGGESTION_MAX_ENTITIES) break;
  }
  return names;
}

export interface CompletionInjectionInput {
  chapterId: string;
  /** 光标前正文（客户端上传；只进本轮 user 消息，不进 system prompt） */
  beforeCursor: string;
}

/**
 * 装配补全的注入段（作为本轮 user 消息发出）。
 *
 * 章不存在 / 已软删 → 404 `OUTLINE_NODE_NOT_FOUND`（与正文端点同一个码：客户端拿着过期章 id）。
 * 事实段全部可选：缺什么就少一段，**不退化成空泛提示**，也不编造。
 */
export function buildCompletionInjection(project: ProjectContext, input: CompletionInjectionInput): string {
  const tree = readOutlineFile(project.root);
  const node = findOutlineNode(tree, input.chapterId);
  if (node === undefined || node.type !== "chapter" || node.deleted === true) {
    throw new HttpError(404, "OUTLINE_NODE_NOT_FOUND", `章不存在: ${input.chapterId}`);
  }

  const data = node.data as Record<string, unknown> | undefined;
  const planSummary = typeof node.summary === "string" && node.summary.trim() !== "" ? node.summary.trim() : undefined;
  const resultSummary =
    data !== undefined && typeof data.result_summary === "string" && data.result_summary.trim() !== ""
      ? data.result_summary.trim()
      : undefined;

  const chapterLines = [`## 本章\n标题：${node.title}`];
  if (planSummary !== undefined) chapterLines.push(`计划摘要：${planSummary}`);
  if (resultSummary !== undefined) chapterLines.push(`实际进度：${resultSummary}`);

  const chapters = orderVisibleChapters(tree);
  const index = chapters.indexOf(input.chapterId);
  const previousId = index > 0 ? chapters[index - 1] : undefined;
  const previousText =
    previousId === undefined ? "" : (getDocument(project.db, "chapter", previousId)?.content_text ?? "");
  const previousTail = previousText.trim() === "" ? undefined : tailOf(previousText, INLINE_SUGGESTION_PREV_TAIL_CHARS);

  const sections = [
    chapterLines.join("\n"),
    structureLine(data),
    previousTail === undefined ? undefined : `## 上一章结尾（仅供衔接语气与场景，不要复述）\n${previousTail}`,
    entityLine(entitiesInText(project, input.beforeCursor)),
    `## 光标前正文（从这里往下接一段，不要复述）\n${truncate(input.beforeCursor, 1_000_000)}`,
  ];

  return sections.filter((section): section is string => section !== undefined).join("\n\n");
}

/**
 * 流中止守卫：累计模型输出，越过边界（换行 / 字面上限）即判 `overflow`。
 *
 * 调用点每收到一个正文增量喂一次；返回 true 时应当 `session.abort()`——
 * 这一步省的是 token 与时间，**不是**显示（显示由 `trimCompletionText` 截断）。
 */
export class CompletionStopGuard {
  private text = "";
  private overflowed = false;

  /** 喂一个增量；返回「已越界」 */
  onDelta(delta: string): boolean {
    if (this.overflowed) return true;
    this.text += delta;
    this.overflowed = isCompletionOverflow(this.text);
    return this.overflowed;
  }

  get overflow(): boolean {
    return this.overflowed;
  }

  /** 已收到的全文（调试 / 断言用；不含截断） */
  get received(): string {
    return this.text;
  }
}
