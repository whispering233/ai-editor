// 聊天聚焦上下文（本轮用户消息的一部分；契约见 docs/design/20-context.md §2）
//
// 为什么独立成模块：这些是**纯函数**（ProjectContext + focus 对象 → 注入文本），此前住在 SSE 路由文件
// （routes/chat.ts）里，契约归属却是上下文层——单测要从「同时 import Hono / SSE / pi 运行时」的文件里取，
// 想改注入口径也得先翻过 800 行路由代码。
//
// 只读：不写任何数据、不产生副作用；查询不到（已软删 / 不存在 / 跨项目 / 样本已删）一律**静默跳过**该项。
// 唯一例外 = 剧情推演本轮段（`context.deduction`）：本轮没有起点就推不了，**恒注入**（失效时给一段说明，见 `deductionRoundText`）。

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

// ============ 聚焦上下文（本轮消息的一部分，见 docs/design/20-context.md §2） ============

/** 聚焦章注入的正文节选上限（字符；完整正文由模型调 get_chapter_text 按 offset 分页拉取） */
export const FOCUS_CHAPTER_EXCERPT_CHARS = 2000;

/**
 * 聚焦上下文文本：focus_entity_id → 实体、focus_node_id → 大纲节点、focus_deduction → 推演边界集合，
 * practice_sample_id → 练习样本、practice_free_piece_id → 自由练习篇、deduction → 剧情推演本轮，拼成结构化文本。
 * 查询不到（已软删/不存在/跨项目/样本已删）→ 跳过该项（不报错）：客户端可能携带过期 focus。
 * 各项皆无（或均无效）→ undefined（不注入，消息原文保持干净）。
 * 聚焦**章**：另注入正文前 `FOCUS_CHAPTER_EXCERPT_CHARS` 字符节选（带「节选」标注）——
 * **不做整章自动入上下文**（正文预算与对话历史共享同一窗口，见 docs/design/20-context.md §2）。
 */
export function buildFocusText(
  project: ProjectContext,
  context:
    | {
        focus_entity_type?: string;
        focus_entity_id?: string;
        focus_node_id?: string;
        focus_deduction?: boolean;
        /** 推演页零大纲空态的筹备讨论（只发布尔；服务端注入固定说明，不读项目数据） */
        deduction_prep?: boolean;
        practice_sample_id?: string;
        practice_free_piece_id?: string;
        /** 剧情推演本轮（有值 = 本轮是推演生成；段内只给事实，见 deductionRoundText） */
        deduction?: DeductionContext;
        /**
         * 段落批注审稿（有值 = 本轮「审这一章」；见 docs/design/95-annotations.md §3.2）。
         * 段内只给事实：章号 / 章名 / 「只锚定你确实读到的原句」/ 单轮上限——**正文不进 prompt**。
         */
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
      // 实际摘要（data.result_summary）：与计划摘要 summary 并列，空串等价于无摘要（同 propose_update_outline_node 口径）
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
    if (deduction !== undefined) parts.push(deduction); // 无标记 / 全部失效 → 不注入该段（不影响其余项）
  }
  if (context?.deduction_prep === true) {
    // 固定说明段：不读项目数据、不写推演三表；讨论是普通聊天会话（进聊天列表）。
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
    if (practice !== undefined) parts.push(practice); // 样本不存在 / 工作区未关联作家 → 不注入该段（不影响其余项）
  }
  if (context?.practice_free_piece_id !== undefined) {
    const free = freePracticeFocusText(project, context.practice_free_piece_id);
    if (free !== undefined) parts.push(free); // 篇不存在 / 工作区未关联作家 → 不注入该段（不影响其余项）
  }
  if (context?.annotation_review !== undefined) {
    // 章不存在 / 不是章 ⇒ 抛 404 / 400（审稿目标必须真实可见，不静默省略）
    parts.push(annotationReviewText(resolveAnnotationReviewTarget(project, context.annotation_review.chapter_id)));
  }
  if (context?.deduction !== undefined) {
    parts.push(deductionRoundText(project, context.deduction)); // 推演本轮：**恒注入**（失效也有说明段，不报错）
  }
  return parts.length > 0 ? parts.join("\n\n") : undefined;
}

/**
 * 练习样本段（`context.practice_sample_id`，见 `docs/design/60-practice.md` §8）：
 * **只给事实**——样本 id、作家名、作品名（`work_id` 空 / 未知 → shared `PRACTICE_OTHER_WORK_LABEL` 兜底）、
 * 片段说明（空则不注入该行）。
 * 范文 `text` 与用户稿 `draft` **绝不注入**（它们走两个只读工具分页拉取）；
 * 「点评必须走提交工具」这类**指令语义只活在练习内核提示词常量**（agent 包 `PRACTICE_KERNEL_PROMPT`）
 * ——注入段再写一份 = 第二事实源。
 * 样本不存在 / 工作区未关联预置作家（`author_id` 缺失或未知）→ undefined（静默省略，不报错，
 * **不编造空作家名**；与样本端点的 400 守卫不同：注入是可选项，不能打挂本轮对话）。
 */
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

/**
 * 自由练习段（`context.practice_free_piece_id`，见 `docs/design/60-practice.md` §8）——
 * 点评与出题共用同一条触发口径（携带空题篇 = 出题，否则 = 点评）：**只给事实**——
 * 篇 id、作家名、题目（空题行说明这是待出题的新篇）、写作要求（`brief` 空则不注入该行）。
 * 用户稿 `draft` 与点评卡**绝不注入**（稿件走 get_free_draft 分页拉取）；
 * 「出题要提交题目与可执行的写作要求」这类**指令语义只活在练习内核提示词常量**
 * （agent 包 `PRACTICE_KERNEL_PROMPT`）——注入段再写一份 = 第二事实源。
 * 篇不存在 / 工作区未关联预置作家（`author_id` 缺失或未知）→ undefined（静默省略，不报错，
 * **不编造空作家名**；与篇端点的 400 守卫不同：注入是可选项，不能打挂本轮对话）。
 */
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

/**
 * 推演边界集合段（`context.focus_deduction`，见 `docs/design/20-context.md` §2）：
 * 三段短文本——① 口径说明 ② 有序标记清单（角色 · 章号 · 标题）③ 相邻区间摘要（跨越章数 · 已写章数）。
 * 标记的角色 / 顺序 / 章号一律来自 shared `buildDeductionMarks`（唯一编号口径），本函数不手抄文案与章号；
 * 标记源是**服务端现读**的 `project.json` `deduction_nodes`（客户端只发布尔，见 `docs/api/80-api-chat.md`）。
 * **不注入**章摘要 / 区间内中间章清单 / 正文（区间明细与章清单走 `get_deduction_marks` 工具）。
 * 无标记 / 标记全部失效（软删、非章、已 purge）→ undefined（静默省略，不报错）。
 */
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
    // 区间 = 相邻标记之间（**不含两端标记**，与 get_deduction_marks 的 spans 同口径）：只给骨架，不给中间章清单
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

// ============ 剧情推演本轮段（`context.deduction`） ============

/** 已解析的起点（三种 anchor 三种来源，后续四段共用同一形状） */
interface DeductionStart {
  /** 起点标识（`第3章` / `第1卷 · 卷名` / `副大纲《名》第2章`；章号不可得时为空串） */
  label: string;
  title: string;
  /** 计划摘要（缺省 = 空串，不注入该行；卷起点没有摘要） */
  summary: string;
  /** 邻近骨架行（章 / 卷起点有所属卷；draft 起点没有卷，故为空） */
  nearby: string[];
  /** 上游链行（仅 draft 起点有；卷起点没有上游链） */
  upstream: string[];
}

/**
 * 批注审稿的目标（`context.annotation_review`）：**唯一解析点**——章是否存在 / 可见 / 是章、
 * 章号与章名、本章正文快照，都在这里取（routes/chat 用它建工具上下文，注入段用它出事实）。
 * 章不存在 / 已软删 ⇒ 404；不是章 ⇒ 400（**早失败**：静默省略会让模型对着一个不存在的章写批注）。
 */
export interface AnnotationReviewTarget {
  chapterId: string;
  chapterTitle: string;
  /** 展示编号前缀（`第一卷第一章 `；存量直挂 root 的章为空串） */
  label: string;
  /** 本章 `content_text`（工具校验 quote 是否真在正文里） */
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

/**
 * 批注审稿段：**只给事实**——章号 / 章名 / 类型目录（4 类 + 中文文案）/ 「只锚定你确实读到的原句」/ 单轮条数上限。
 * 正文**不注入**（模型用 `get_chapter_text` 分页读，与「不做整章自动入上下文」同一条纪律）。
 * 纯函数（入参已解析好）：请求侧只解析一次，注入与工具上下文共用同一份事实。
 */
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

/**
 * 推演本轮段（`context.deduction`，见 `docs/design/70-deduction.md` §3.4 / `docs/design/20-context.md`「推演的注入段」）
 * —— **只给事实**：起点（章号 · 标题 · 计划摘要）、邻近骨架（起点所在卷的章，上限 `DEDUCTION_NEARBY_CHAPTERS_MAX`）、
 * 本轮参数（三格走向标签区分「必须遵守 / 由你自定」）、上游链（起点在副大纲里时）。
 * **不注入推演边界**：边界是讨论阶段的事实；作者要约束生成就写进 `params.goal` / `params.forbidden`。
 *
 * **不注入**正文与全书章清单：正文走 `get_chapter_text` 分页拉取，区间明细走 `get_deduction_marks`（同 `deductionFocusText` 口径）；
 * 「必须经 submit_deduction_round 交付」这类**指令语义唯一出处 = 推演内核提示词常量**（agent 包 `DEDUCTION_KERNEL_PROMPT`）
 * ——注入段再写一份就是第二事实源。
 *
 * 起点已失效（章被 purge / 副大纲已删 / 推演已删）**不抛错**：注入一段「起点已失效」的说明并让模型自己说无法推演
 * （历史仍可回看；路由层的 404/400 只管「请求参数错」，不把过期起点当成开不了流）。
 */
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
  // 故事前提是「根轮 + 卷锚点 + 该卷无可见章」的专属事实；判据单源 = shared `deductionPremiseApplies`。
  // 客户端在前提为空时禁用生成并给可见入口；服务端不做硬校验（直接 API 调用仍可按起点自由发散）。
  const premiseApplies = deductionPremiseApplies(readOutlineFile(project.root), anchor, deduction.parent_candidate_id);
  lines.push(deductionParamsText(project, deduction.params, premiseApplies));
  return lines.join("\n");
}

/** outline 起点：现读大纲树（章号 / 卷归属 / 摘要全从树与 shared 编号口径出，不手抄） */
function outlineStartOf(project: ProjectContext, chapterId: string): DeductionStart | undefined {
  const tree = readOutlineFile(project.root);
  const node = findOutlineNode(tree, chapterId);
  // 非章 / 已软删（含祖先软删后不可见）→ 起点失效（不抛错，由调用方转成说明段）
  if (node === undefined || node.deleted === true || node.type !== "chapter") return undefined;
  const numbering = numberVisibleOutline(tree);
  const numbered = numbering.chapters.find((chapter) => chapter.chapterId === chapterId);
  return {
    label: numbered?.chapterLabel ?? "",
    title: node.title,
    summary: node.summary ?? "",
    // 直挂 root 的存量章（无卷）与无编号的章：不编一个卷出来，该段留空
    nearby: numbered === undefined || numbered.volumeId === "" ? [] : nearbyChapterLines(tree, numbering, numbered.volumeId),
    upstream: [],
  };
}

/**
 * 卷起点：起点 = 该卷最后一个可见章之后（空卷 = 卷首）。
 * 卷号 / 卷名 / 末章号全部来自 shared `numberVisibleOutline`，本函数不另写卷序；
 * 邻近骨架 = 该卷的章清单；空卷该段留空。
 */
function volumeStartOf(project: ProjectContext, volumeId: string): DeductionStart | undefined {
  const tree = readOutlineFile(project.root);
  const node = findOutlineNode(tree, volumeId);
  if (node === undefined || node.deleted === true || node.type !== "volume") return undefined;
  const numbering = numberVisibleOutline(tree);
  const volume = numbering.volumes.find((one) => one.volumeId === volumeId);
  if (volume === undefined) return undefined; // 非顶层可见卷：不编一个卷号出来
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

/** draft 起点：现读副大纲的生成章（起点不在主大纲树里 ⇒ 没有卷，邻近骨架留空、改给上游链） */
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
    // 上游链 = 链首到起点章（**含**起点，与 `GET /deduction/drafts/:id` 的 `inherited.nodes` 同口径）
    upstream: draft.chapters
      .slice(0, index + 1)
      .map(
        (chapter, i) => `第${i + 1}章 · ${chapter.title}${chapter.summary === "" ? "" : ` · ${chapter.summary}`}`,
      ),
  };
}

/**
 * 邻近骨架行：起点所在卷的章（章号 · 标题 · 摘要），上限 `DEDUCTION_NEARBY_CHAPTERS_MAX`；
 * 超出时只补一行总章数（明细由模型自己调工具拉，不在注入段展开——预算是输入 token）。
 */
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

/**
 * 本轮参数段（`DeductionParams`，随每轮落档）：故事前提（仅适用场景）、**候选条数**、章数、目标、
 * 必含要素、禁忌、冲突强度 / 结构功能、三格走向标签。
 * 候选条数是**事实**而不是提示词文字：内核提示词是零插值的纯文本（可被用户整份覆盖），
 * 数字只在注入段出现（数值单源 = `DEDUCTION_CANDIDATES_PER_ROUND`，提交工具 schema 同源）。
 * **填了的就是硬约束**（「必须遵守」）、**留空的就是交给模型**（「由你自定」）——两者必须显式区分，
 * 否则模型无法分辨「作者没填」与「作者填了但被省略」。必含要素按 id 现读实体名（客户端只发 `{type,id}`）；
 * 禁忌是作者写的**一句话**（`DeductionParams.forbidden`），原样进注入段。
 * 故事前提只在 `premiseApplies`（根轮 + 卷锚点 + 空卷）时进注入：非空卷 / 章锚点不把它当约束。
 */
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

/** 必含要素引用 → `类型「名字」(id=…)`；库中已不存在 → 如实标出（不编名字，也不静默丢掉这条约束）。
 * （唯一调用点 = 必含要素：禁忌是作者写的一句话，不走实体解析。） */
function entityRefsText(project: ProjectContext, refs: DeductionEntityRef[] | undefined, empty: string): string {
  if (refs === undefined || refs.length === 0) return empty;
  return refs
    .map((ref) => {
      const entity = getEntity(project.db, ref.id);
      return entity === null ? `${ref.type}(id=${ref.id}，库中不存在)` : `${entity.type}「${entity.name}」(id=${entity.id})`;
    })
    .join("；");
}

/** 聚焦章的正文节选段：非章 / 未写过正文 → 空串（维持现状）；只取前 N 字符，完整正文由工具拉取 */
function chapterExcerptOf(project: ProjectContext, nodeType: string, nodeId: string): string {
  if (nodeType !== "chapter") return "";
  const text = getDocument(project.db, "chapter", nodeId)?.content_text ?? "";
  if (text === "") return "";
  return `\n正文（节选，完整正文请用 get_chapter_text 读取）：\n${text.slice(0, FOCUS_CHAPTER_EXCERPT_CHARS)}`;
}
