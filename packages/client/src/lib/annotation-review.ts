// 批注审稿的领域口径（写作页「审这一章」闭环）——**消息文案 / 刷新信号判定 / 行分组**的唯一定义处。
//
// 契约：`docs/design/95-annotations.md` §3.2 / §4 / §5、`docs/ui/DESIGN.md` `writing-page`「批注」。
//
// 链路 = 照「回填本章摘要」的既有姿势：发一条**真实的用户消息** + 本次发送的
// `context.annotation_review`，再聚焦右栏输入框——**不新增端点、不新增通道**；
// 落库由 AI 的 `submit_annotations` 完成，客户端收到 `tool_execution_end` 的 `details` 即刷新列表。

import {
  ANNOTATION_TOOL_KINDS,
  type AnnotationKind,
  type AnnotationStatus,
  type AnnotationToolKind,
} from "@whispering233/ai-editor-shared";

/** 触发「审这一章」的**用户可见**消息文案（透明可回溯，不引入隐藏语义） */
export const ANNOTATION_REVIEW_MESSAGE = "请审这一章的正文，把意见写成批注";

/** 生成中的按钮/徽标文案（同一处定义，页头与抽屉共用） */
export const ANNOTATION_REVIEWING_TEXT = "审稿中…";

/** 抽屉空态文案 */
export const ANNOTATION_EMPTY_TEXT = "这一章还没有批注。点「审这一章」让 AI 读一遍正文。";

/** orphan 分组标题（位置已失效但**保留**：意见本身可能仍有价值，见设计 §4.3） */
export const ANNOTATION_ORPHAN_LABEL = "位置已失效";

/** 类型筛选的「全部」档（不是具体 kind） */
export const ANNOTATION_KIND_ALL = "all" as const;

/** 抽屉类型筛选值：全部 + 4 类（`general` 只在「全部」里出现） */
export type AnnotationKindFilter = AnnotationToolKind | typeof ANNOTATION_KIND_ALL;

/** 筛选行的「全部」文案 */
export const ANNOTATION_KIND_ALL_LABEL = "全部";

/** 筛选行的档位顺序（全部 → 4 类；`general` 不做独立档） */
export const ANNOTATION_KIND_FILTERS: readonly AnnotationKindFilter[] = [ANNOTATION_KIND_ALL, ...ANNOTATION_TOOL_KINDS];

/** 筛选后 0 条的专用文案（不能复用「这一章还没有批注」） */
export const ANNOTATION_KIND_EMPTY_TEXT = "这一类型还没有批注。";

/** 状态 → 中文标签（三态；不做第四态） */
export const ANNOTATION_STATUS_LABELS: Record<AnnotationStatus, string> = {
  open: "待处理",
  resolved: "已处理",
  dismissed: "已忽略",
};

/** 状态 → 行尾动作按钮文案 */
export const ANNOTATION_ACTION_LABELS: Record<AnnotationStatus, string> = {
  open: "退回待处理",
  resolved: "已处理",
  dismissed: "已忽略",
};

/**
 * 收到 `tool_execution_end` 的 details 帧后是否要刷新本章列表。
 *
 * 判据（与 `practiceFeedbackSignalSampleId` 同款）：
 * - 必须是**新帧**（seq 与已消费的不同；切章不清序号，靠调用方持有 consumedSeq）
 * - 帧必须来自 `submit_annotations`
 * - 帧里带落库行 ⇒ 章 id 必须就是本页这一章；帧里没有行（全部重复被跳过）时，
 *   只有本页正在审这一章（`reviewing`）才刷新——否则可能是另一章的审稿
 */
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

/**
 * 从 details 帧里取落库行所属的章 id（`{ created: [{ chapterId }] }`）。
 * 形状不认识 / 没有行（全部跳过）→ null。
 */
export function annotationDetailsChapterId(details: unknown): string | null {
  if (typeof details !== "object" || details === null) return null;
  const created = (details as { created?: unknown }).created;
  if (!Array.isArray(created) || created.length === 0) return null;
  const first = created[0] as { chapterId?: unknown } | null;
  return first !== null && typeof first === "object" && typeof first.chapterId === "string"
    ? first.chapterId
    : null;
}

/** 抽屉行（由列表 + 锚点结果派生；orphan 沉底） */
export interface AnnotationRow {
  id: string;
  quote: string;
  body: string;
  status: AnnotationStatus;
  /** 意见类型（`general` = 未分类 / 旧数据） */
  kind: AnnotationKind;
  /** true = 当前正文里找不到这段引文（渲染在末尾分组、正文不画高亮） */
  orphan: boolean;
}

/**
 * 列表排序（客户端只做一件事：orphan 沉底）：
 * 命中行按服务端顺序（open 优先），orphan 一律排在最后——它们没有位置可跳，
 * 混在中间会让「点行定位」出现空跳。
 */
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

/** 按类型筛选（客户端本地；`general` 只在「全部」里出现） */
export function filterAnnotationRows(
  rows: readonly AnnotationRow[],
  filter: AnnotationKindFilter,
): AnnotationRow[] {
  return filter === ANNOTATION_KIND_ALL ? [...rows] : rows.filter((row) => row.kind === filter);
}

/** 各筛选档的条数（= 该类型全部状态的行数；`全部` = 总行数） */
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

/** 选中行不在当前筛选内 ⇒ 抽屉应回到「全部」（否则「点高亮 = 选中该行」静默失效） */
export function shouldResetAnnotationKindFilter(
  filter: AnnotationKindFilter,
  selectedKind: AnnotationKind | null,
): boolean {
  return filter !== ANNOTATION_KIND_ALL && selectedKind !== null && selectedKind !== filter;
}
