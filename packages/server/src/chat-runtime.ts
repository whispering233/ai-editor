// server：对话运行时池 + 在途流登记
//
// 两件事只在这里做（session 文件的读写细节全在 agent 包 runtime/sessions.ts）：
// 1. **每个会话用途一个 ProjectRuntime 槽**：懒创建，按用途复用 / 淘汰。
//    复用键 = （项目根, 会话文件）——**会话文件为空时不复用**，所以推演这类「每轮一个一次性会话」
//    的用途必然新建（见 acquireProjectRuntime）。**为什么按用途分槽**：写作与问答要能同时在途
//    （行内补全与聊天并行，见 docs/design/90-inline-completion.md §7），单槽会让新建一路把
//    另一路的在途流掐掉；槽数上限 = 会话用途数，不随会话数量增长。
// 2. **两层在途流登记 + 会话级在途登记**：
//    - 全部在途流 → 设置变更 / 运行时释放的守卫（任何一类在跑都不许拆运行时）；
//    - 仅在途 chat 流 → `409 CHAT_BUSY`（补全流不占这个名额）；
//    - 会话级 → `409 SESSION_BUSY`。
//    未确认提案仓**只在整池释放时作废**（项目切换 / 关闭 / 显式改配置），槽淘汰不动它——
//    否则「开一次补全就把聊天里未确认的提案清空」会在自动模式下变成常态。
//
// 路径安全：session_id → 文件路径只经 agent 包的磁盘发现（SessionManager.list）映射，
// 客户端传入值**永不参与路径拼接**（docs/db/40-db-files.md「sessions/」）。

import {
  createProjectRuntime,
  DEFAULT_SESSION_PURPOSE,
  defaultProposalStore,
  openProjectSessionManager,
  type ProjectRuntime,
  type ProjectRuntimeInput,
  type SessionPurpose,
} from "@whispering233/ai-editor-agent";
import type { Db } from "@whispering233/ai-editor-db";
import type { WorkspaceKind } from "@whispering233/ai-editor-shared";
import type { AnnotationReviewToolContext, DeductionToolContext } from "@whispering233/ai-editor-tools";
import { applyActiveSettings, getModelRuntime, getSettingsManager } from "./model-runtime.js";
import { readBookPromptOverrides } from "./prompts-config.js";
import { createDeepSeekWebSearch } from "./web-search.js";
import { createDeepSeekFetch } from "./fetch.js";

/** 对话链路需要的最小项目上下文（不依赖 middleware，避免与 project.ts 形成运行时环） */
export interface ChatProjectTarget {
  root: string;
  projectId: string;
  db: Db;
  /** 工作区类型（已经 shared `resolveWorkspaceKind` 归一）：决定 AI 工具集与内核提示词 */
  kind: WorkspaceKind;
  /** 项目级故事前提（`premise`；空串 = 不注入）：拼在内核提示词之后进系统提示 */
  premise: string;
  /** 一句话主线（`logline`；空串 = 不注入）：同渠道，固定排在 `premise` 之前 */
  logline: string;
}

// ============ 运行时池 ============

/**
 * 运行时装配请求。`purpose` / `deduction` **只在剧情推演生成时出现**，且同进同出
 * （agent 包装配不变式 `assertSessionPurposeMatchesToolContext`：缺一即装配错误）。
 */
interface RuntimeRequest {
  target: ChatProjectTarget;
  sessionFile?: string;
  /** 会话用途（缺省 = 聊天）；`deduction` = 剧情推演的一次性会话（换内核提示词 + 收窄工具面 + 换会话目录） */
  purpose?: SessionPurpose;
  /** 推演每请求上下文（写库工具 `submit_deduction_round` 的全部「本轮身份」） */
  deduction?: DeductionToolContext;
  /** 批注审稿上下文（只有带 `context.annotation_review` 的那一轮有；决定 `submit_annotations` 是否装配） */
  annotationReview?: AnnotationReviewToolContext;
}

export type RuntimeFactory = (request: RuntimeRequest) => Promise<ProjectRuntime>;

/** 缺省工厂：项目 sessions/ 目录 + 项目根 AGENTS.md 的 pi 运行时（装配细节见 agent 包 runtime/）
 * 模型目录/凭据/settings 用 server 层单例：设置端点与对话链路看到同一份配置（docs/design/config.md）。 */
export const defaultRuntimeFactory: RuntimeFactory = async ({
  target,
  sessionFile,
  purpose,
  deduction,
  annotationReview,
}) => {
  // 一次性会话（推演 / 补全）**不在这里建 SessionManager**：`createProjectRuntime` 按 `purpose`
  // 把它落到对应子目录（`sessions/deduction` · `sessions/completion`，子目录名与「不递归发现」的
  // 理由见 docs/design/70-deduction.md §3.1 与 docs/design/90-inline-completion.md §3）；
  // 这里注入一份只会把目录盖回聊天目录。两者都不续聊 ⇒ 不会有带 sessionFile 的一次性请求。
  const usePurposeSessionsDir = purpose !== undefined && purpose !== "chat" && sessionFile === undefined;
  const input: ProjectRuntimeInput = {
    projectRoot: target.root,
    kind: target.kind,
    ...(purpose === undefined ? {} : { purpose }),
    toolContext: {
      db: target.db,
      outlineDir: target.root,
      projectId: target.projectId,
      webSearch: createDeepSeekWebSearch(), // 联网检索：凭据与 HTTP 都在 server（tools 只持 port）
      fetchPage: createDeepSeekFetch(), // 网页抓取：同一份 DeepSeek 凭据，只读、无缓存
      ...(deduction === undefined ? {} : { deduction }),
      ...(annotationReview === undefined ? {} : { annotationReview }),
    },
    ...(usePurposeSessionsDir ? {} : { sessionManager: openProjectSessionManager(target.root, sessionFile) }),
    // 内核提示词覆盖：**每次装配读一次书级 `prompts.json`**（装配后到释放前恒定；改文件由 PUT 端点释放运行时触发重建）。
    // 推演每轮重新装配，但读到的是同一份稳定文件 ⇒ 前缀仍逐字节稳定（20-context.md §1.1）。
    // 本机级 `~/.ai-editor/prompts.json` 已退役（不再读入装配）。
    promptOverrides: readBookPromptOverrides(target.root, target.kind),
    // 书级故事字段（2026-12）：只在小说工作区注入（练习工作区没有「这本书讲什么」）
    ...(target.kind === "novel" ? { logline: target.logline, premise: target.premise } : {}),
    modelRuntime: await getModelRuntime(),
    settingsManager: getSettingsManager(),
  };
  return createProjectRuntime(input);
};

interface ActiveRuntime {
  projectRoot: string;
  sessionFile: string | undefined;
  /** 槽的键：一种会话用途一个槽（复用与淘汰都只发生在自己这一槽里） */
  purpose: SessionPurpose;
  /**
   * 装配时的批注门控键（`undefined` = 非审稿轮）：与本次不同就必须重建。
   * **含正文快照**，不只章 id——同一章改过正文后再审一次，`submit_annotations` 必须拿到新的正文，
   * 否则 quote 的子串校验会对着过期文本判定（误拒真引文 / 放过已删的句子）。
   */
  annotationGateKey: string | undefined;
  runtime: ProjectRuntime;
}

/** 槽 → 它在途流的种类。**新增会话用途必须在这里给映射**（Record 让漏写变成编译错误） */
const STREAM_KIND_BY_PURPOSE: Record<SessionPurpose, ActiveStreamKind> = {
  chat: "chat",
  deduction: "chat",
  completion: "completion",
};

/** 运行时槽（按会话用途；上限 = 会话用途数） */
const runtimeSlots = new Map<SessionPurpose, ActiveRuntime>();

/** 装配选项（推演生成才传；缺省 = 聊天） */
export interface ProjectRuntimeOptions {
  purpose?: SessionPurpose;
  deduction?: DeductionToolContext;
  /**
   * 批注审稿上下文（`context.annotation_review` 展开后的章 id + 本章正文快照）。
   * 它同时是**装配门控键**：值变了就必须重建运行时——工具面按它决定 `submit_annotations` 在不在
   *（追问轮没有它 ⇒ 必须把工具从工具面里拿掉，不能靠提示词要求模型别调）。
   */
  annotationReview?: AnnotationReviewToolContext;
}

/** 批注门控键：章 id + 正文快照（两者任一变化都必须重建运行时，见 `ActiveRuntime.annotationGateKey`） */
function annotationGateKeyOf(review: AnnotationReviewToolContext | undefined): string | undefined {
  return review === undefined ? undefined : `${review.chapterId}\u0000${review.chapterText}`;
}

/**
 * 取当前项目的运行时：同项目同会话同用途复用，否则释放旧的再建。
 * 抛出（如 NoModelConfiguredError）时调用方在开流前转 HTTP 错误。
 *
 * **推演每轮一个新会话文件**：推演请求恒不传 `sessionFile` ⇒ 复用键里的 `sameSession` 恒假 ⇒ 必然
 * `disposeProjectRuntime()` + 新建 SessionManager（pi `SessionManager.create` → `newSession()` 生成新的
 * `sessionId` 与 `<会话目录>/<时间戳>_<id>.jsonl` 路径）。会话目录随 `purpose` 换成 `sessions/deduction`。
 */
export async function acquireProjectRuntime(
  target: ChatProjectTarget,
  sessionFile: string | undefined,
  factory: RuntimeFactory = defaultRuntimeFactory,
  options: ProjectRuntimeOptions = {},
): Promise<ProjectRuntime> {
  const purpose = options.purpose ?? DEFAULT_SESSION_PURPOSE;
  const existing = runtimeSlots.get(purpose);
  if (existing !== undefined) {
    // 复用判据：同项目 + **同会话文件**（会话文件为空 = 一次性会话，永不复用）
    const sameGate = existing.annotationGateKey === annotationGateKeyOf(options.annotationReview);
    if (
      existing.projectRoot === target.root &&
      sessionFile !== undefined &&
      existing.sessionFile === sessionFile &&
      sameGate
    ) {
      // 复用前同步一次激活模型/思考强度：设置页的变更只影响新请求，但必须对**下一个**请求生效
      // （否则 ChatPanel 已乐观显示新模型、对话仍用旧模型）
      await applyActiveSettings(existing.runtime);
      return existing.runtime;
    }
    // 淘汰**同类**槽：先中止该类在途流，再释放运行时。其它用途的槽不受影响，提案仓也不动。
    abortActiveStreams(existing.projectRoot, STREAM_KIND_BY_PURPOSE[purpose]);
    existing.runtime.dispose();
    runtimeSlots.delete(purpose);
  }
  const runtime = await factory({
    target,
    ...(sessionFile === undefined ? {} : { sessionFile }),
    ...(options.purpose === undefined ? {} : { purpose: options.purpose }),
    ...(options.deduction === undefined ? {} : { deduction: options.deduction }),
    ...(options.annotationReview === undefined ? {} : { annotationReview: options.annotationReview }),
  });
  runtimeSlots.set(purpose, {
    projectRoot: target.root,
    sessionFile: runtime.session.sessionFile,
    purpose,
    annotationGateKey: annotationGateKeyOf(options.annotationReview),
    runtime,
  });
  return runtime;
}

/**
 * 释放运行时：中止在途流 → dispose 会话订阅 → 清空提案仓。
 * 项目切换/关闭时由 project-context.ts 的 setCurrentProject 单点调用。
 */
/**
 * 释放**全部**运行时槽 + 中止全部在途流 + 清空提案仓。
 * 调用点 = 项目切换 / 关闭（project-context）、显式改配置（pi 目录 / 提示词覆盖）。
 * **不要用在槽淘汰路径上**：那里只释放自己那一槽，否则开一次补全就会把聊天运行时与提案一起清掉。
 */
export function disposeProjectRuntime(): void {
  abortActiveStreams();
  for (const slot of runtimeSlots.values()) slot.runtime.dispose();
  runtimeSlots.clear();
  // 未确认提案随项目切换/关闭 / 显式改配置作废（docs/design/30-agent-loop.md §2）
  defaultProposalStore.clear();
}

// ============ 在途流登记（两层：全部 / 仅聊天；项目切换可中止） ============

/** 在途流的种类：聊天与推演互斥（共用 chat 这一路）；补全自成一路（写作与问答并行） */
export type ActiveStreamKind = "chat" | "completion";

interface ActiveStream {
  projectRoot: string;
  kind: ActiveStreamKind;
  abort: (() => void) | null;
}

const activeStreams = new Set<ActiveStream>();

export interface ActiveStreamHandle {
  /** 运行时就绪后登记中止回调（`() => session.abort()`） */
  setAbort(abort: () => void): void;
  /** 流结束（任何退出路径）时释放占位 */
  release(): void;
}

/** 该项目是否已有**聊天类**在途流（重复进入 → 409 CHAT_BUSY）；补全流不占这个名额 */
export function hasActiveChat(projectRoot: string): boolean {
  return hasActiveStream(projectRoot, "chat");
}

/** 该项目是否有在途流（`kind` 缺省 = 任意种类）：设置变更 / 运行时释放的守卫看这一面 */
export function hasActiveStream(projectRoot: string, kind?: ActiveStreamKind): boolean {
  for (const stream of activeStreams) {
    if (stream.projectRoot !== projectRoot) continue;
    if (kind === undefined || stream.kind === kind) return true;
  }
  return false;
}

/** 占用「本项目在途流」名额（**同步**：与 hasActive* 相邻调用即可避免竞态窗口） */
export function beginActiveStream(projectRoot: string, kind: ActiveStreamKind): ActiveStreamHandle {
  const stream: ActiveStream = { projectRoot, kind, abort: null };
  activeStreams.add(stream);
  return {
    setAbort: (abort) => {
      stream.abort = abort;
    },
    release: () => {
      activeStreams.delete(stream);
    },
  };
}

/** 聊天链路的占位（= `beginActiveStream(root, "chat")`）：既有调用点保持原样 */
export function beginActiveChat(projectRoot: string): ActiveStreamHandle {
  return beginActiveStream(projectRoot, "chat");
}

/** 中止在途流（`projectRoot` / `kind` 缺省 = 不限；未就绪的占位跳过） */
export function abortActiveStreams(projectRoot?: string, kind?: ActiveStreamKind): void {
  for (const stream of [...activeStreams]) {
    if (projectRoot !== undefined && stream.projectRoot !== projectRoot) continue;
    if (kind !== undefined && stream.kind !== kind) continue;
    stream.abort?.();
  }
}

// ============ 会话级在途登记（DELETE 的并发防线） ============

const inFlightSessions = new Map<string, number>();

/** 登记会话在途（同一会话并发流可重复登记） */
export function enterInFlightSession(sessionId: string): void {
  inFlightSessions.set(sessionId, (inFlightSessions.get(sessionId) ?? 0) + 1);
}

/** 注销会话在途（归零即删条目） */
export function leaveInFlightSession(sessionId: string): void {
  const next = (inFlightSessions.get(sessionId) ?? 1) - 1;
  if (next <= 0) inFlightSessions.delete(sessionId);
  else inFlightSessions.set(sessionId, next);
}

/** 该会话是否有在途流（删除端点用：拒删在途会话，防流把文件原地重建） */
export function isSessionInFlight(sessionId: string): boolean {
  return (inFlightSessions.get(sessionId) ?? 0) > 0;
}
