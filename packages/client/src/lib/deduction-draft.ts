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

export interface DeductionDraftChapterForm {
  id: string;
  title: string;
  summary: string;
  function?: ChapterFunction;
  tension?: ChapterTension;
  tags: string[];
}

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

export function deductionDraftChaptersForm(
  draft: DeductionDraft,
): DeductionDraftChapterForm[] {
  return draft.chapters.map(draftChapterToForm);
}

export function normalizeDraftChapterTags(tags: readonly string[]): string[] {
  return tags.map((tag) => tag.trim()).filter((tag) => tag !== "");
}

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

export function deductionDraftPatchChapters(
  forms: readonly DeductionDraftChapterForm[],
): DeductionDraftPatchChapter[] {
  return forms.map(draftChapterPatch);
}

export function deductionDraftDirty(
  baseline: readonly DeductionDraftChapter[],
  forms: readonly DeductionDraftChapterForm[],
): boolean {
  const before = baseline.map(draftChapterToForm).map(draftChapterComparable);
  const after = forms.map(draftChapterComparable);
  return diffData({ chapters: before }, { chapters: after }) !== null;
}

export function isDraftPromoted(draft: DeductionDraft): boolean {
  return draft.promotedAt !== null;
}

export function defaultDraftName(sessionName: string, roundCount: number): string {
  const suffix = ` · 第${roundCount}轮`;
  const room = MAX_DEDUCTION_NAME_CHARS - suffix.length;
  const head = sessionName.length <= room ? sessionName : sessionName.slice(0, Math.max(0, room));
  return `${head}${suffix}`;
}

export function saveAsDraftBlockedReason(input: {
  sessionLoaded: boolean;
  generating: boolean;
  leafCandidateId: string | null;
}): string | null {
  if (!input.sessionLoaded) return "推演详情还没加载完";
  if (input.generating) return "生成中，等本轮结束再存";
  if (input.leafCandidateId === null) return "先在末轮选一条候选，再存为副大纲";
  return null;
}

export function draftAnchorText(
  anchor: DeductionAnchor,
  inherited: DeductionInherited,
  upstreamDraftName: string | null,
): string {
  if (inherited.broken === true) return "起点已失效";
  const tail = inherited.nodes[inherited.nodes.length - 1];
  const to = tail === undefined ? "" : ` · 到「${tail.title}」`;
  if (anchor.kind !== "draft") return `继承自主大纲${to}`;
  return `继承自${upstreamDraftName ?? "上游副大纲"}${to}`;
}