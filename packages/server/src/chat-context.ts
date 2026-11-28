// 聊天聚焦上下文（本轮用户消息的一部分；契约见 docs/design/20-context.md §2）
//
// 为什么独立成模块：这些是**纯函数**（ProjectContext + focus 对象 → 注入文本），此前住在 SSE 路由文件
// （routes/chat.ts）里，契约归属却是上下文层——单测要从「同时 import Hono / SSE / pi 运行时」的文件里取，
// 想改注入口径也得先翻过 800 行路由代码。
//
// 只读：不写任何数据、不产生副作用；查询不到（已软删 / 不存在 / 跨项目 / 样本已删）一律**静默跳过**该项。

import {
  findOutlineNode,
  getDocument,
  getDocumentTextLengths,
  getEntity,
  getPracticePiece,
  getPracticeSample,
  readOutlineFile,
} from "@whispering233/ai-editor-db";
import {
  buildDeductionMarks,
  orderVisibleChapters,
  PRACTICE_OTHER_WORK_LABEL,
  resolveAuthor,
  resolveWork,
} from "@whispering233/ai-editor-shared";
import type { ProjectContext } from "./project-context.js";

// ============ 聚焦上下文（本轮消息的一部分，见 docs/design/20-context.md §2） ============

/** 聚焦章注入的正文节选上限（字符；完整正文由模型调 get_chapter_text 按 offset 分页拉取） */
export const FOCUS_CHAPTER_EXCERPT_CHARS = 2000;

/**
 * 聚焦上下文文本：focus_entity_id → 实体、focus_node_id → 大纲节点、focus_deduction → 推演节点集合，
 * practice_sample_id → 练习样本、practice_free_piece_id → 自由练习篇，拼成结构化文本。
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
        practice_sample_id?: string;
        practice_free_piece_id?: string;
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
  if (context?.practice_sample_id !== undefined) {
    const practice = practiceSampleFocusText(project, context.practice_sample_id);
    if (practice !== undefined) parts.push(practice); // 样本不存在 / 工作区未关联作家 → 不注入该段（不影响其余项）
  }
  if (context?.practice_free_piece_id !== undefined) {
    const free = freePracticeFocusText(project, context.practice_free_piece_id);
    if (free !== undefined) parts.push(free); // 篇不存在 / 工作区未关联作家 → 不注入该段（不影响其余项）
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
 * 推演节点集合段（`context.focus_deduction`，见 `docs/design/20-context.md` §2）：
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
    "推演节点集合（作者标定的推演边界）：单标记 = 开放式剧情发散；多标记 = 相邻标记之间的剧情线探讨；" +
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

/** 聚焦章的正文节选段：非章 / 未写过正文 → 空串（维持现状）；只取前 N 字符，完整正文由工具拉取 */
function chapterExcerptOf(project: ProjectContext, nodeType: string, nodeId: string): string {
  if (nodeType !== "chapter") return "";
  const text = getDocument(project.db, "chapter", nodeId)?.content_text ?? "";
  if (text === "") return "";
  return `\n正文（节选，完整正文请用 get_chapter_text 读取）：\n${text.slice(0, FOCUS_CHAPTER_EXCERPT_CHARS)}`;
}
