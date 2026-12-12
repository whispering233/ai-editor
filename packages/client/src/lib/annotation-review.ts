import {
  ANNOTATION_TOOL_KINDS,
  type AnnotationKind,
  type AnnotationStatus,
  type AnnotationToolKind,
} from "@whispering233/ai-editor-shared";

export const ANNOTATION_REVIEW_MESSAGE = "请审这一章的正文，把意见写成批注";

export const ANNOTATION_REVIEWING_TEXT = "审稿中…";

export const ANNOTATION_EMPTY_TEXT = "这一章还没有批注。点「审这一章」让 AI 读一遍正文。";

export const ANNOTATION_ORPHAN_LABEL = "位置已失效";

export const ANNOTATION_KIND_ALL = "all" as const;

export type AnnotationKindFilter = AnnotationToolKind | typeof ANNOTATION_KIND_ALL;

export const ANNOTATION_KIND_ALL_LABEL = "全部";

export const ANNOTATION_KIND_FILTERS: readonly AnnotationKindFilter[] = [ANNOTATION_KIND_ALL, ...ANNOTATION_TOOL_KINDS];

export const ANNOTATION_KIND_EMPTY_TEXT = "这一类型还没有批注。";

export const ANNOTATION_STATUS_LABELS: Record<AnnotationStatus, string> = {
  open: "待处理",
  resolved: "已处理",
  dismissed: "已忽略",
};

export const ANNOTATION_ACTION_LABELS: Record<AnnotationStatus, string> = {
  open: "退回待处理",
  resolved: "已处理",
  dismissed: "已忽略",
};

export function shouldRefreshAnnotations(input: {
  seq: number | null;
  consumedSeq: number | null;
  tool: string | null;
  signalChapterId: string | null;
  chapterId: string;
  reviewing: boolean;
}): boolean {
  const { seq, consumedSeq, tool, signalChapterId, chapterId, reviewing } = input;
  if (seq === null || seq === consumedSeq) return false;
  if (tool !== "submit_annotations") return false;
  if (signalChapterId !== null) return signalChapterId === chapterId;
  return reviewing;
}

export function annotationDetailsChapterId(details: unknown): string | null {
  if (typeof details !== "object" || details === null) return null;
  const created = (details as { created?: unknown }).created;
  if (!Array.isArray(created) || created.length === 0) return null;
  const first = created[0] as { chapterId?: unknown } | null;
  return first !== null && typeof first === "object" && typeof first.chapterId === "string"
    ? first.chapterId
    : null;
}

export interface AnnotationRow {
  id: string;
  quote: string;
  body: string;
  status: AnnotationStatus;
  kind: AnnotationKind;
  orphan: boolean;
}

export function annotationRows(
  items: readonly { id: string; quote: string; body: string; status: AnnotationStatus; kind: AnnotationKind }[],
  orphanIds: readonly string[],
): AnnotationRow[] {
  const orphans = new Set(orphanIds);
  const hits: AnnotationRow[] = [];
  const lost: AnnotationRow[] = [];
  for (const item of items) {
    const row: AnnotationRow = {
      id: item.id,
      quote: item.quote,
      body: item.body,
      status: item.status,
      kind: item.kind,
      orphan: orphans.has(item.id),
    };
    (row.orphan ? lost : hits).push(row);
  }
  return [...hits, ...lost];
}

export function filterAnnotationRows(
  rows: readonly AnnotationRow[],
  filter: AnnotationKindFilter,
): AnnotationRow[] {
  return filter === ANNOTATION_KIND_ALL ? [...rows] : rows.filter((row) => row.kind === filter);
}

export function countAnnotationRows(rows: readonly AnnotationRow[]): Record<AnnotationKindFilter, number> {
  const counts = Object.fromEntries(
    ANNOTATION_KIND_FILTERS.map((filter) => [filter, 0]),
  ) as Record<AnnotationKindFilter, number>;
  counts[ANNOTATION_KIND_ALL] = rows.length;
  for (const row of rows) {
    if (row.kind !== "general") counts[row.kind] += 1;
  }
  return counts;
}

export function shouldResetAnnotationKindFilter(
  filter: AnnotationKindFilter,
  selectedKind: AnnotationKind | null,
): boolean {
  return filter !== ANNOTATION_KIND_ALL && selectedKind !== null && selectedKind !== filter;
}
