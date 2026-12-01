// 副大纲详情的表单模型（纯函数）：契约 = DESIGN.md `deduction-page`「副大纲详情」，
// 端点 = docs/api/140-api-deduction.md 的 `GET/PATCH /deduction/drafts/:id`。
//
// 三条口径落在这里，组件只做编排：
// - **只有生成章可编辑**：继承段（`inherited`）是服务端现读的只读上下文，不进表单、不进请求体；
// - **`chapters` 里缺省的章 = 删除**（PATCH 的部分合并语义）⇒ 表单里删掉一章就是提交时少一项，
//   不是发一个"删除标记"；
// - **枚举清不掉**：`function` / `tension` 未传 = 保留原值（服务端合并口径），schema 也不接受 `null`
//   ⇒ 表单不提供「清除」入口（只提供设置），否则会出现「点了保存但值又变回来」的静默分叉。
//
// dirty 判定复用 `diffData`（同款判法：空串 / 空数组 / undefined 归一后比较），
// 与保存提交共用同一份归一 —— 两边各写一套就会出现「看着没改却一直 dirty」。
import type {
  ChapterFunction,
  ChapterTension,
  DeductionDraft,
  DeductionDraftChapter,
  DeductionDraftPatchChapter,
  DeductionInherited,
  DeductionAnchor,
} from "@whispering233/ai-editor-shared";
import { MAX_DEDUCTION_NAME_CHARS } from "@whispering233/ai-editor-shared";
import { diffData } from "./entity-detail";

/** 一章的可编辑形态（全是字符串 / 数组：输入框与 Select 直接绑） */
export interface DeductionDraftChapterForm {
  /** 章 id（出生即最终；只读，不在表单里编辑） */
  id: string;
  title: string;
  summary: string;
  /** `undefined` = 未设置（下拉无「清除」档，见文件头） */
  function?: ChapterFunction;
  tension?: ChapterTension;
  /** 剧情线标签（`TagsEditor` 允许末行留空以便续输，提交前归一） */
  tags: string[];
}

/** 服务端章 → 表单 */
export function draftChapterToForm(chapter: DeductionDraftChapter): DeductionDraftChapterForm {
  return {
    id: chapter.id,
    title: chapter.title,
    summary: chapter.summary,
    function: chapter.function,
    tension: chapter.tension,
    tags: chapter.tags === undefined ? [] : [...chapter.tags],
  };
}

/** 详情 → 表单（顺序 = 服务端数组序，即提升时的落地序） */
export function deductionDraftChaptersForm(
  draft: DeductionDraft,
): DeductionDraftChapterForm[] {
  return draft.chapters.map(draftChapterToForm);
}

/**
 * 剧情线标签归一（与大纲详情同一口径）：逐项 trim、丢弃空串。
 * `TagsEditor` 为续输故意保留末行空串，原样提交会被 `nodeTagsSchema`（trim 后 min(1)）判 400。
 */
export function normalizeDraftChapterTags(tags: readonly string[]): string[] {
  return tags.map((tag) => tag.trim()).filter((tag) => tag !== "");
}

/** 表单 → 比较形态（dirty 判定与提交共用：标题 trim、摘要 trim、标签归一、空数组归一掉） */
function draftChapterComparable(form: DeductionDraftChapterForm): Record<string, unknown> {
  const tags = normalizeDraftChapterTags(form.tags);
  return {
    id: form.id,
    title: form.title.trim(),
    summary: form.summary.trim(),
    function: form.function,
    tension: form.tension,
    tags: tags.length === 0 ? undefined : tags,
  };
}

/** 表单 → PATCH 的 `chapters` 条目（缺省的章 = 删除：本函数只映射传进来的那几章） */
export function draftChapterPatch(form: DeductionDraftChapterForm): DeductionDraftPatchChapter {
  const tags = normalizeDraftChapterTags(form.tags);
  return {
    id: form.id,
    title: form.title.trim(),
    summary: form.summary.trim(),
    ...(form.function === undefined ? {} : { function: form.function }),
    ...(form.tension === undefined ? {} : { tension: form.tension }),
    ...(tags.length === 0 ? {} : { tags }),
  };
}

/** 表单 → PATCH 的 `chapters`（顺序 = 落地序） */
export function deductionDraftPatchChapters(
  forms: readonly DeductionDraftChapterForm[],
): DeductionDraftPatchChapter[] {
  return forms.map(draftChapterPatch);
}

/**
 * 未保存判定：基线（服务端快照）与当前表单逐章比较，**删掉一章也算脏**（数组长度不同）。
 * 比较走 `diffData`（归一后 deep 比较），与保存提交同一份归一。
 */
export function deductionDraftDirty(
  baseline: readonly DeductionDraftChapter[],
  forms: readonly DeductionDraftChapterForm[],
): boolean {
  const before = baseline.map(draftChapterToForm).map(draftChapterComparable);
  const after = forms.map(draftChapterComparable);
  return diffData({ chapters: before }, { chapters: after }) !== null;
}

/** 已提升 = 整页只读（服务端对已提升 draft 的 PATCH 一律 400 `DEDUCTION_DRAFT_PROMOTED`） */
export function isDraftPromoted(draft: DeductionDraft): boolean {
  return draft.promotedAt !== null;
}

/** 「存为副大纲」弹窗的默认名 = 推演名 + 轮次（超长时优先保住轮次后缀，截断前半段） */
export function defaultDraftName(sessionName: string, roundCount: number): string {
  const suffix = ` · 第${roundCount}轮`;
  const room = MAX_DEDUCTION_NAME_CHARS - suffix.length;
  const head = sessionName.length <= room ? sessionName : sessionName.slice(0, Math.max(0, room));
  return `${head}${suffix}`;
}

/**
 * 「存为副大纲」不可点的理由（`null` = 可点）：存的是「起点到选中候选」的整条路径，
 * 所以末轮没选就无路径可存；生成中 / 详情未到时也不该发请求。按钮的 `title` 直接给这句。
 */
export function saveAsDraftBlockedReason(input: {
  sessionLoaded: boolean;
  generating: boolean;
  /** 末轮选中的候选 id（`null` = 未选 / 断链） */
  leafCandidateId: string | null;
}): string | null {
  if (!input.sessionLoaded) return "推演详情还没加载完";
  if (input.generating) return "生成中，等本轮结束再存";
  if (input.leafCandidateId === null) return "先在末轮选一条候选，再存为副大纲";
  return null;
}

/** 页头元信息行的继承文案（`DESIGN.md`：`继承自 {主大纲 | 副大纲名} · 到第N章`） */
export function draftAnchorText(
  anchor: DeductionAnchor,
  inherited: DeductionInherited,
  upstreamDraftName: string | null,
): string {
  if (inherited.broken === true) return "起点已失效";
  const tail = inherited.nodes[inherited.nodes.length - 1];
  const to = tail === undefined ? "" : ` · 到「${tail.title}」`;
  // 判据必须是 draft：卷锚点的主大纲归属与 outline 锚点相同（`inherited.kind` 仍是 outline）
  if (anchor.kind !== "draft") return `继承自主大纲${to}`;
  return `继承自${upstreamDraftName ?? "上游副大纲"}${to}`;
}