// 工具执行上下文（S6.3 ToolContext 设计）
// 由上层（agent/server，S7）注入：db 访问 + outline.json 读取 + projectId。
// 工具实现只依赖本接口工作，不持有任何全局状态——同一实例可服务多次工具调用；
// projectId = 当前打开项目的 id（提案绑定 project_id，S6.6 起提案工具已在用）。
//
// 注入方职责（S7.4 executor 组装）：
// - db：当前项目的 data.db 连接（better-sqlite3 同步连接，查询层 API 直接使用）
// - outlineDir：项目根目录（outline.json 所在目录）
// - projectId：当前打开项目的 id（会话归属项目；提案绑定 project_id）

import type { Db } from "@whispering233/ai-editor-db";
import type { DeductionParams } from "@whispering233/ai-editor-shared";
import type { FetchPagePort } from "./schemas/fetch.js";
import type { WebSearchPort } from "./schemas/web-search.js";

/**
 * 推演会话的**每请求**上下文（submit_deduction_round 的全部「本轮身份」都来自这里）。
 * 由 server 在 chat 路由里按 `context.deduction` 现读展开后注入（`140-api-deduction.md`「生成」），
 * 工具只消费不校验来源：`sessionId` / `parentCandidateId` / `replaceRoundId` / `params`
 * **不由模型传参**（模型只给候选内容），缺失即装配错误。
 */
export interface DeductionToolContext {
  /** 目标推演（dd-*） */
  sessionId: string;
  /** 从哪个候选继续（缺省 = 根轮） */
  parentCandidateId?: string;
  /** 重跑：要替换掉的旧轮（dr-*；必须是同一推演里的叶子轮） */
  replaceRoundId?: string;
  /** 本轮参数（随轮落档，写库快照） */
  params: DeductionParams;
}
export interface ToolContext {
 /** 当前项目的 data.db 连接（@whispering233/ai-editor-db openDatabase 返回值） */
  db: Db;
 /** 项目根目录（outline.json 所在目录；关系/Delta 端点软删校验读树用） */
  outlineDir: string;
  /** 当前项目 id（proj- 前缀；提案归属绑定，S6.6 使用） */
  projectId: string;
  /**
   * 联网检索通道（`web_search` 用；**可选**）：由 server 注入（凭据与 HTTP 都在 server 侧，
   * tools 不自己做网络与凭据）。未注入时 `web_search` 抛可读错误——不静默返回空结果。
   */
  webSearch?: WebSearchPort;
  /**
   * 网页抓取通道（`fetch_content` 用；**可选**）：由 server 注入（`packages/server/src/fetch.ts`）。
   * 未注入时 `fetch_content` 抛可读错误——不静默返回空结果。
   */
  fetchPage?: FetchPagePort;
  /**
   * 推演上下文（`submit_deduction_round` 用；**可选**）：只有推演会话装配出的 ToolContext 带它
   * （server 注入）。缺失时该工具直接抛错——工具只应在推演会话里被调用。
   */
  deduction?: DeductionToolContext;
  /**
   * 批注审稿上下文（`submit_annotations` 用；**可选**）：只有带 `context.annotation_review`
   * 的那一轮才有（server 注入）。缺失时该工具直接抛错——工具本就不该在这一轮存在。
   */
  annotationReview?: AnnotationReviewToolContext;
}

/**
 * 批注审稿的**每请求**上下文：章 id 来自服务端解析的 `context.annotation_review`，
 * **不由模型传参**（模型只给原文引用与意见）。`chapterText` 是本章 `content_text` 快照，
 * 用于校验「引用的原句确实在正文里」。
 */
export interface AnnotationReviewToolContext {
  /** 目标章（ch-*） */
  chapterId: string;
  /** 该章 `content_text`（校验 quote 是否真在正文里；空章 = 无法锚定任何批注） */
  chapterText: string;
}
