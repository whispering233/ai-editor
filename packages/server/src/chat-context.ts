import {
  findOutlineNode,
  getDeductionDraft,
  getDeductionSession,
  getDocument,
  getDocumentTextLengths,
  getEntity,
  getPracticePiece,
  getPracticeSample,
  readOutlineFile,
} from "@whispering233/ai-editor-db";
import {
  ANNOTATION_KIND_LABELS,
  ANNOTATION_MAX_PER_SUBMISSION,
  ANNOTATION_TOOL_KINDS,
  buildDeductionMarks,
  CHAPTER_FUNCTION_LABEL,
  CHAPTER_TENSION_LABEL,
  DEDUCTION_CANDIDATES_PER_ROUND,
  DEDUCTION_NEARBY_CHAPTERS_MAX,
  deductionPremiseApplies,
  numberVisibleOutline,
  orderVisibleChapters,
  PRACTICE_OTHER_WORK_LABEL,
  resolveAuthor,
  resolveWork,
} from "@whispering233/ai-editor-shared";
import type {
  AnnotationReviewContext,
  DeductionContext,
  DeductionEntityRef,
  DeductionParams,
  DeductionTreeLike,
  OutlineFileTree,
  VisibleOutlineNumbering,
} from "@whispering233/ai-editor-shared";
import { HttpError } from "./middleware/error.js";
import type { ProjectContext } from "./project-context.js";

export const FOCUS_CHAPTER_EXCERPT_CHARS = 2000;

export function buildFocusText(
  project: ProjectContext,
  context:
    | {
        focus_entity_type?: string;
        focus_entity_id?: string;
        focus_node_id?: string;
        focus_deduction?: boolean;
        deduction_prep?: boolean;
        practice_sample_id?: string;
        practice_free_piece_id?: string;
        deduction?: DeductionContext;
        annotation_review?: AnnotationReviewContext;
      }
    | undefined,
): string | undefined {
  const parts: string[] = [];
  if (context?.focus_entity_id !== undefined) {
    const row = getEntity(project.db, context.focus_entity_id);
    if (row !== null) {
      parts.push(`实体：${row.type}「${row.name}」（id=${row.id}）\n数据：${JSON.stringify(row.data)}`);
    }
  }
  if (context?.focus_node_id !== undefined) {
    const node = findOutlineNode(readOutlineFile(project.root), context.focus_node_id);
    if (node !== undefined && node.deleted !== true) {
      const resultSummary = node.data?.result_summary;
      const actualSummary = typeof resultSummary === "string" && resultSummary !== "" ? `\n实际摘要：${resultSummary}` : "";
      parts.push(
        `大纲节点：${node.type}「${node.title}」（id=${node.id}）${node.summary ? `\n摘要：${node.summary}` : ""}${actualSummary}` +
          chapterExcerptOf(project, node.type, node.id),
      );
    }
  }
  if (context?.focus_deduction === true) {
    const deduction = deductionFocusText(project);
    if (deduction !== undefined) parts.push(deduction);
  }
  if (context?.deduction_prep === true) {
    parts.push(
      [
        "剧情推演筹备（这本书还没有大纲）：",
        "- 先和作者讨论故事前提、主角的欲望，以及前三章大致走向；",
        "- 不写正文，不急着建议新建大纲节点；讨论清楚后由作者决定是否新建第 1 卷并开始推演。",
      ].join("\n"),
    );
  }
  if (context?.practice_sample_id !== undefined) {
    const practice = practiceSampleFocusText(project, context.practice_sample_id);
    if (practice !== undefined) parts.push(practice);
  }
  if (context?.practice_free_piece_id !== undefined) {
    const free = freePracticeFocusText(project, context.practice_free_piece_id);
    if (free !== undefined) parts.push(free);
  }
  if (context?.annotation_review !== undefined) {
    parts.push(annotationReviewText(resolveAnnotationReviewTarget(project, context.annotation_review.chapter_id)));
  }
  if (context?.deduction !== undefined) {
    parts.push(deductionRoundText(project, context.deduction));
  }
  return parts.length > 0 ? parts.join("\n\n") : undefined;
}

function practiceSampleFocusText(project: ProjectContext, sampleId: string): string | undefined {
  const sample = getPracticeSample(project.db, sampleId);
  if (sample === null) return undefined;
  const author = resolveAuthor(project.config.author_id);
  if (author === null) return undefined;
  const work = sample.work_id === null ? null : resolveWork(author.id, sample.work_id);
  const lines = [
    `练习样本：id=${sample.id}`,
    `作家：${author.name}`,
    `作品：${work?.name ?? PRACTICE_OTHER_WORK_LABEL}`,
  ];
  if (sample.excerpt_label !== "") lines.push(`片段说明：${sample.excerpt_label}`);
  return lines.join("\n");
}

function freePracticeFocusText(project: ProjectContext, pieceId: string): string | undefined {
  const piece = getPracticePiece(project.db, pieceId);
  if (piece === null) return undefined;
  const author = resolveAuthor(project.config.author_id);
  if (author === null) return undefined;
  const lines = [
    `自由练习：id=${piece.id}`,
    `作家：${author.name}`,
    piece.topic === "" ? "题目：未出题（本篇等待你出题）" : `题目：${piece.topic}`,
  ];
  if (piece.brief !== "") lines.push(`写作要求：${piece.brief}`);
  return lines.join("\n");
}

function deductionFocusText(project: ProjectContext): string | undefined {
  const tree = readOutlineFile(project.root);
  const marks = buildDeductionMarks(tree, project.config.deduction_nodes ?? []);
  if (marks.length === 0) return undefined;

  const lines = [
    "推演边界集合（作者标定的推演边界）：单标记 = 开放式讨论；多标记 = 相邻标记之间的剧情线探讨；" +
      "明细可用 get_deduction_marks 获取。",
    "标记（按章序）：",
    ...marks.map((mark) => `${mark.index}. ${mark.label} · 第${mark.chapterNumber}章 · ${mark.title}`),
  ];
  if (marks.length > 1) {
    const order = orderVisibleChapters(tree);
    lines.push("相邻区间：");
    for (let i = 1; i < marks.length; i++) {
      const from = marks[i - 1];
      const to = marks[i];
      const middle = order.slice(order.indexOf(from.nodeId) + 1, order.indexOf(to.nodeId));
      const textLengths = getDocumentTextLengths(project.db, "chapter", middle);
      const written = middle.filter((id) => (textLengths.get(id) ?? 0) > 0).length;
      lines.push(
        `${from.label}（第${from.chapterNumber}章）→ ${to.label}（第${to.chapterNumber}章）：` +
          `跨越 ${middle.length} 章 · 已写 ${written} 章`,
      );
    }
  }
  return lines.join("\n");
}

interface DeductionStart {
  label: string;
  title: string;
  summary: string;
  nearby: string[];
  upstream: string[];
}

export interface AnnotationReviewTarget {
  chapterId: string;
  chapterTitle: string;
  label: string;
  chapterText: string;
}

export function resolveAnnotationReviewTarget(
  project: ProjectContext,
  chapterId: string,
): AnnotationReviewTarget {
  const tree = readOutlineFile(project.root);
  const node = findOutlineNode(tree, chapterId);
  if (node === undefined || node.deleted === true) {
    throw new HttpError(404, "OUTLINE_NODE_NOT_FOUND", `章不存在: ${chapterId}`);
  }
  if (node.type !== "chapter") {
    throw new HttpError(400, "VALIDATION_ERROR", "批注只能针对章（卷 / 场不支持）");
  }
  const numbering = numberVisibleOutline(tree as DeductionTreeLike | null).chapters.find(
    (chapter) => chapter.chapterId === chapterId,
  );
  return {
    chapterId: node.id,
    chapterTitle: node.title,
    label: numbering === undefined ? "" : `${numbering.volumeLabel}${numbering.chapterLabel} `,
    chapterText: getDocument(project.db, "chapter", chapterId)?.content_text ?? "",
  };
}

export function annotationReviewText(target: AnnotationReviewTarget): string {
  return [
    `段落批注：${target.label}「${target.chapterTitle}」（id=${target.chapterId}）`,
    "- 正文不在这里，用 get_chapter_text 按 offset 分页读全章（一次读不完就读多次，别凭印象写批注）。",
    "- quote 只锚定你确实读到的原句：逐字复制，不要改写、不要拼接、不要跨段。",
    `- 每条必须带 kind（四类）：${ANNOTATION_TOOL_KINDS.map((kind) => `${kind}=${ANNOTATION_KIND_LABELS[kind]}`).join(" / ")}；general 只给旧数据，不要选。`,
    `- 一条意见一条批注，一句话说清问题或改法；单次最多 ${ANNOTATION_MAX_PER_SUBMISSION} 条。`,
    "- 用 submit_annotations 提交（不要只在正文里给意见）；改不改、怎么改由作者决定。",
  ].join("\n");
}

export function deductionRoundText(project: ProjectContext, deduction: DeductionContext): string {
  const session = getDeductionSession(project.db, deduction.session_id);
  const anchor = session?.anchor ?? null;
  const start =
    anchor === null
      ? undefined
      : anchor.kind === "outline"
        ? outlineStartOf(project, anchor.chapter_id)
        : anchor.kind === "volume"
          ? volumeStartOf(project, anchor.volume_id)
          : draftStartOf(project, anchor.draft_id, anchor.chapter_id);
  if (start === undefined) {
    return [
      "剧情推演（本轮）：起点已失效——现有大纲 / 副大纲里找不到这次推演的起点（章 / 卷 / 副大纲生成章，可能已被删除或改动）。",
      "本轮没有可用的既有剧情事实：直接告诉作者这次推演无法继续，不要编造章号、标题或已发生的事件。",
    ].join("\n");
  }

  const lines = [
    "以下为本次剧情推演的事实（不含正文，正文用 get_chapter_text 分页拉取）：",
    `起点：${start.label === "" ? "" : `${start.label} · `}${start.title}`,
    ...(start.summary === "" ? [] : [`计划摘要：${start.summary}`]),
  ];
  if (start.nearby.length > 0) lines.push("邻近骨架（起点所在卷的章：章号 · 标题 · 摘要）：", ...start.nearby);
  if (start.upstream.length > 0) {
    lines.push("上游链（起点所在副大纲的生成章，到起点章为止：章序 · 标题 · 摘要）：", ...start.upstream);
  }
  const premiseApplies = deductionPremiseApplies(readOutlineFile(project.root), anchor, deduction.parent_candidate_id);
  lines.push(deductionParamsText(project, deduction.params, premiseApplies));
  return lines.join("\n");
}

function outlineStartOf(project: ProjectContext, chapterId: string): DeductionStart | undefined {
  const tree = readOutlineFile(project.root);
  const node = findOutlineNode(tree, chapterId);
  if (node === undefined || node.deleted === true || node.type !== "chapter") return undefined;
  const numbering = numberVisibleOutline(tree);
  const numbered = numbering.chapters.find((chapter) => chapter.chapterId === chapterId);
  return {
    label: numbered?.chapterLabel ?? "",
    title: node.title,
    summary: node.summary ?? "",
    nearby: numbered === undefined || numbered.volumeId === "" ? [] : nearbyChapterLines(tree, numbering, numbered.volumeId),
    upstream: [],
  };
}

function volumeStartOf(project: ProjectContext, volumeId: string): DeductionStart | undefined {
  const tree = readOutlineFile(project.root);
  const node = findOutlineNode(tree, volumeId);
  if (node === undefined || node.deleted === true || node.type !== "volume") return undefined;
  const numbering = numberVisibleOutline(tree);
  const volume = numbering.volumes.find((one) => one.volumeId === volumeId);
  if (volume === undefined) return undefined;
  const members = numbering.chapters.filter((chapter) => chapter.volumeId === volumeId);
  const last = members[members.length - 1];
  return {
    label: `${volume.volumeLabel} · ${volume.volumeTitle}`,
    title: last === undefined ? "卷首（本卷暂无章）" : `卷末（最后一章：${last.chapterLabel} ${last.chapterTitle}）`,
    summary: "",
    nearby: nearbyChapterLines(tree, numbering, volumeId),
    upstream: [],
  };
}

function draftStartOf(project: ProjectContext, draftId: string, chapterId: string): DeductionStart | undefined {
  const draft = getDeductionDraft(project.db, draftId);
  if (draft === null) return undefined;
  const index = draft.chapters.findIndex((chapter) => chapter.id === chapterId);
  const start = draft.chapters[index];
  if (start === undefined) return undefined;
  return {
    label: `副大纲《${draft.name}》第${index + 1}章`,
    title: start.title,
    summary: start.summary,
    nearby: [],
    upstream: draft.chapters
      .slice(0, index + 1)
      .map(
        (chapter, i) => `第${i + 1}章 · ${chapter.title}${chapter.summary === "" ? "" : ` · ${chapter.summary}`}`,
      ),
  };
}

function nearbyChapterLines(tree: OutlineFileTree, numbering: VisibleOutlineNumbering, volumeId: string): string[] {
  const members = numbering.chapters.filter((chapter) => chapter.volumeId === volumeId);
  const shown = members.slice(0, DEDUCTION_NEARBY_CHAPTERS_MAX);
  const lines = shown.map((chapter) => {
    const summary = findOutlineNode(tree, chapter.chapterId)?.summary ?? "";
    return `${chapter.chapterLabel} · ${chapter.chapterTitle}${summary === "" ? "" : ` · ${summary}`}`;
  });
  if (members.length > shown.length) lines.push(`（本卷共 ${members.length} 章，此处只列前 ${shown.length} 章）`);
  return lines;
}

function deductionParamsText(
  project: ProjectContext,
  params: DeductionParams,
  premiseApplies: boolean,
): string {
  const goal = params.goal?.trim() ?? "";
  const premise = params.premise?.trim() ?? "";
  const lines = [
    "本轮参数：",
    ...(premiseApplies && premise !== "" ? [`- 故事前提：${premise}`] : []),
    `- 候选条数：${DEDUCTION_CANDIDATES_PER_ROUND} 条（必须遵守）`,
    `- 章数：每条候选最多 ${params.chapter_count} 章（必须遵守）`,
    `- 目标：${goal === "" ? "未指定（由你自定）" : `${goal}（必须遵守）`}`,
    `- 必含要素：${entityRefsText(project, params.must_include, "未指定（不约束）")}`,
    `- 禁忌：${params.forbidden?.trim() ? `${params.forbidden.trim()}（必须遵守）` : "未指定（不约束）"}`,
    `- 冲突强度：${params.tension === undefined ? "未指定（由你自定）" : `${CHAPTER_TENSION_LABEL[params.tension]}（必须遵守）`}`,
    `- 结构功能：${params.function === undefined ? "未指定（由你自定）" : `${CHAPTER_FUNCTION_LABEL[params.function]}（必须遵守）`}`,
    "- 走向标签（三格）：",
    ...params.labels.map((label, i) => `  · 第${i + 1}格：${label === null ? "由你自定" : `“${label}”（必须遵守）`}`),
  ];
  return lines.join("\n");
}

function entityRefsText(project: ProjectContext, refs: DeductionEntityRef[] | undefined, empty: string): string {
  if (refs === undefined || refs.length === 0) return empty;
  return refs
    .map((ref) => {
      const entity = getEntity(project.db, ref.id);
      return entity === null ? `${ref.type}(id=${ref.id}，库中不存在)` : `${entity.type}「${entity.name}」(id=${entity.id})`;
    })
    .join("；");
}

function chapterExcerptOf(project: ProjectContext, nodeType: string, nodeId: string): string {
  if (nodeType !== "chapter") return "";
  const text = getDocument(project.db, "chapter", nodeId)?.content_text ?? "";
  if (text === "") return "";
  return `\n正文（节选，完整正文请用 get_chapter_text 读取）：\n${text.slice(0, FOCUS_CHAPTER_EXCERPT_CHARS)}`;
}
