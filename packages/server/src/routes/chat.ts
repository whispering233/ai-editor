// 对话路由：POST /api/v1/chat（POST + SSE）、会话列表 / 消息历史 / 思维链全文 / 删除会话
//
// **本文件是 docs/api/80-api-chat.md 那份契约的服务端实现**——SSE 事件集与过滤约定见该文档，
// 事件投影的唯一实现在 agent 包 `runtime/events.ts`（本文件只做「取帧 → 写帧」与日志）。
//
// 语义要点：
// - 无当前项目 → 409 NO_PROJECT_OPEN（与其他业务路由一致）
// - 请求体校验失败 → 400 VALIDATION_ERROR（JSON，非 SSE——校验在开流之前）
// - 单项目单在途流 → 409 CHAT_BUSY；重复会话删除 → 404 SESSION_NOT_FOUND；在途会话 → 409 SESSION_BUSY
// - 模型/凭据缺失 → 400 LLM_API_KEY_MISSING（同样在开流之前，JSON）
// - 会话归属由项目目录表达：`session_id` 只经磁盘发现映射到文件（**不做路径拼接**），
//   缺省则新建会话（pi 生成 id，首帧 `session` 回给客户端）
// - 断开（刷新/断网）→ 三路检测 → `AgentSession.abort()`；未确认提案随取消作废
//
// 可测试性：`createChatRoutes(deps)` 注入运行时工厂 / 提案仓 / 心跳间隔，测试用 faux provider
// 离线跑通全链路（不触碰真实 provider 与全局单例）。

import { unlinkSync } from "node:fs";
import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import {
  contextUsageField,
  createPingFrame,
  createSessionFrame,
  createSpeedMeter,
  defaultProposalStore,
  assertBranchContinuable,
  BranchTargetMissingError,
  findProjectSession,
  FOCUS_TITLE,
  listProjectSessions,
  NoModelConfiguredError,
  projectSessionMessages,
  readProjectSession,
  readProjectSessionBranch,
  readSessionThinking,
  sessionSummaryFields,
  estimateSessionContextTokens,
  sessionUsage,
  toSseFrame,
  type ProjectRuntime,
  type SessionEntry,
  type SseFrame,
  type SseProjectionOptions,
} from "@whispering233/ai-editor-agent";
import type { DeductionToolContext } from "@whispering233/ai-editor-tools";
import { getDeductionSession, listDeductionRounds } from "@whispering233/ai-editor-db";
import {
  resolveWorkspaceKind,
  type ChatBranchPoint,
  type ChatContextUsage,
  type ChatUsage,
  type DeductionContext,
} from "@whispering233/ai-editor-shared";
import {
  chatBranchesResSchema,
  chatMessagesResSchema,
  chatSendReqSchema,
  chatSessionDeleteResSchema,
  chatSessionsResSchema,
  chatThinkingResSchema,
} from "@whispering233/ai-editor-shared/schemas";
import { parseJsonBody } from "../json-body.js";
import { buildFocusText, resolveAnnotationReviewTarget } from "../chat-context.js";
import { HttpError, okParsed } from "../middleware/error.js";
import { requireCurrentProject, type ProjectContext } from "../project-context.js";
import { getModelRuntime, getSettingsManager, resolveActiveSelection } from "../model-runtime.js";
import { debugLog, isCategoryEnabled } from "../debug.js";
import {
  acquireProjectRuntime,
  beginActiveChat,
  beginActiveStream,
  enterInFlightSession,
  hasActiveChat,
  isSessionInFlight,
  leaveInFlightSession,
  type ChatProjectTarget,
  type ProjectRuntimeOptions,
  type RuntimeFactory,
} from "../chat-runtime.js";
import { buildCompletionInjection, CompletionStopGuard } from "../inline-completion.js";

// ============ 常量 ============

/** 心跳间隔（15-30s 随机；测试经 deps.heartbeat 覆盖为毫秒级） */
export const DEFAULT_HEARTBEAT_MS = { minMs: 15_000, maxMs: 30_000 } as const;

/** 工具结果截断标记（agent 包 runtime/tool-result.ts 的同款文案；用于 TOOL_RESULT_TOO_LARGE 日志） */
const TOOL_RESULT_TRUNCATION_MARKER = "[工具结果已截断";

// ============ 路由依赖注入（测试覆盖用） ============

/** chat 路由可注入依赖（全部可选；缺省走真实实现） */
export interface ChatRouteDeps {
  /** 运行时工厂（缺省 = 项目 sessions/ + pi 装配；测试注入 faux provider 运行时） */
  runtimeFactory?: RuntimeFactory;
  /** 心跳间隔覆盖 ms（缺省 15-30s 随机；测试注入毫秒级） */
  heartbeat?: { minMs: number; maxMs: number };
}


// ============ 调试日志（配置文件 debug 段；关闭时零开销） ============

/** 调试日志字段摘要长度上限（工具参数/结果长文本截断，防刷屏） */
const DEBUG_FIELD_MAX = 200;

/** 调试日志字段摘要：字符串原样、对象 JSON，超长截断并标注原长 */
function debugSummary(value: unknown, max = DEBUG_FIELD_MAX): string {
  let text: string;
  try {
    text = typeof value === "string" ? value : (JSON.stringify(value) ?? "undefined");
  } catch {
    text = String(value);
  }
  return text.length > max ? `${text.slice(0, max)}…(${text.length} 字符)` : text;
}

/** pi 会话事件的最小结构形态（结构性类型：server 包不直接依赖 pi 的类型） */
interface MinimalAgentEvent {
  type: string;
  [key: string]: unknown;
}

/**
 * 会话事件调试日志器（配置文件 debug 段；类别全关时零开销早退）：
 * - chat：turn_start / 文本与思考增量（只打长度）/ 工具执行起止（参数与结果摘要）/ 压缩 / 重试 / 本轮结束
 * - request：**每次模型请求前一次**（即 user / toolResult 消息落定之时——这两种消息之后紧跟一次模型请求）
 *   打印模型名 + 工具名 + **完整 messages JSON（不截断——用户核心诉求「最终组装的 prompt」）**
 * - usage：assistant 消息的真实 usage；工具结果被截断时的 TOOL_RESULT_TOO_LARGE 记录
 * 注：旧 `stream` 类别（chatStream debugStream）随自研 LLM 层退场，见报告。
 */
export function createChatDebugLogger(runtime: ProjectRuntime): (event: MinimalAgentEvent) => void {
  return (event) => {
    const chatOn = isCategoryEnabled("chat");
    const requestOn = isCategoryEnabled("request");
    const usageOn = isCategoryEnabled("usage");
    if (!chatOn && !requestOn && !usageOn) return;

    switch (event.type) {
      case "turn_start": {
        if (chatOn) debugLog("chat", "chat", "turn_start");
        return;
      }
      case "message_update": {
        if (!chatOn) return;
        const assistantEvent = event.assistantMessageEvent as { type?: string; delta?: unknown } | undefined;
        if (assistantEvent?.type === "text_delta" && typeof assistantEvent.delta === "string") {
          debugLog("chat", "chat", `text delta=+${assistantEvent.delta.length} 字符`);
        } else if (assistantEvent?.type === "thinking_delta" && typeof assistantEvent.delta === "string") {
          debugLog("chat", "chat", `thinking delta=+${assistantEvent.delta.length} 字符`);
        }
        return;
      }
      case "message_end": {
        const message = event.message as
          | {
              role?: string;
              usage?: { input?: number; output?: number; totalTokens?: number };
              stopReason?: string;
            }
          | undefined;
        // 模型请求前的最后一个可观测点：user / toolResult 消息落定后紧跟一次请求
        if (requestOn && (message?.role === "user" || message?.role === "toolResult")) {
          const model = runtime.session.model;
          debugLog(
            "request",
            "llm",
            `request model=${model?.id ?? "?"} tools=[${runtime.session.getActiveToolNames().join(", ")}]`,
          );
          // 完整 messages（不截断）：模型实际看到的历史 + 即将发出的那一轮输入
          debugLog("request", "llm", `request messages=${JSON.stringify(runtime.session.messages, null, 2)}`);
        }
        if (!usageOn || message?.role !== "assistant" || message.usage === undefined) return;
        debugLog(
          "usage",
          "llm",
          `usage input_tokens=${message.usage.input ?? "?"} output_tokens=${message.usage.output ?? "?"} total=${message.usage.totalTokens ?? "?"} stop=${message.stopReason ?? "?"}`,
        );
        return;
      }
      case "tool_execution_start": {
        if (!chatOn) return;
        debugLog(
          "chat",
          "chat",
          `tool_call tool=${String(event.toolName)} id=${String(event.toolCallId)} args=${debugSummary(event.args)}`,
        );
        return;
      }
      case "tool_execution_end": {
        const result = event.result as { content?: unknown } | undefined;
        // 全量序列化（截断标记在尾部，不能拿截断后的摘要去做判定）
        let fullText: string;
        try {
          fullText = JSON.stringify(result?.content ?? result ?? "") ?? "";
        } catch {
          fullText = String(result?.content ?? "");
        }
        if (chatOn) {
          debugLog(
            "chat",
            "chat",
            `tool_result tool=${String(event.toolName)} id=${String(event.toolCallId)} isError=${String(event.isError)} result=${debugSummary(fullText)}`,
          );
        }
        if (usageOn && fullText.includes(TOOL_RESULT_TRUNCATION_MARKER)) {
          debugLog(
            "usage",
            "agent",
            `TOOL_RESULT_TOO_LARGE 工具结果截断 tool=${String(event.toolName)}（数据不完整，模型已收到提示）`,
          );
        }
        return;
      }
      case "compaction_start":
        if (chatOn) debugLog("chat", "chat", `compaction_start reason=${String(event.reason)}`);
        return;
      case "compaction_end":
        if (chatOn) {
          debugLog(
            "chat",
            "chat",
            `compaction_end reason=${String(event.reason)} aborted=${String(event.aborted)} willRetry=${String(event.willRetry)}`,
          );
        }
        return;
      case "auto_retry_start":
        if (chatOn) {
          debugLog(
            "chat",
            "chat",
            `auto_retry_start attempt=${String(event.attempt)}/${String(event.maxAttempts)} delayMs=${String(event.delayMs)}`,
          );
        }
        return;
      case "auto_retry_end":
        if (chatOn) debugLog("chat", "chat", `auto_retry_end success=${String(event.success)}`);
        return;
      case "agent_end": {
        if (!chatOn) return;
        const messages = Array.isArray(event.messages) ? event.messages : [];
        const last = [...messages].reverse().find((m) => (m as { role?: string }).role === "assistant") as
          | { stopReason?: string; errorMessage?: string }
          | undefined;
        if (last?.stopReason === "error" || last?.stopReason === "aborted") {
          debugLog("chat", "chat", `error stopReason=${last.stopReason} message=${last.errorMessage ?? ""}`);
        } else {
          debugLog("chat", "chat", "done");
        }
        return;
      }
      default:
        return;
    }
  };
}

/**
 * 推演请求的**开流前**校验（失败走统一 JSON 错误，不是 SSE）：
 * - `session_id` 必须存在 → 404 `DEDUCTION_SESSION_NOT_FOUND`（推演被删了就不能再推）
 * - `parent_candidate_id` 给了就必须是本推演的某个候选 → 400（缺省 = 根轮）
 * - `replace_round_id` 给了就必须是本推演的**叶子轮** → 400（重跑只发生在路径末端，丢弃下游不是重跑）
 *
 * 与写库工具同口径的第二道在 `tools/src/deduction/submit-round.ts` 的 `assertReplaceableRound`
 * （那里是事务内的唯一防线；这里只是早失败，不让一轮注定失败的模型调用先花掉钱）。
 */
function assertDeductionRequestValid(project: ProjectContext, deduction: DeductionContext): void {
  const sessionId = deduction.session_id;
  if (getDeductionSession(project.db, sessionId) === null) {
    throw new HttpError(404, "DEDUCTION_SESSION_NOT_FOUND", `剧情推演不存在: ${sessionId}`);
  }
  const rounds = listDeductionRounds(project.db, sessionId);
  const parentCandidateId = deduction.parent_candidate_id;
  if (
    parentCandidateId !== undefined &&
    !rounds.some((round) => round.candidates.some((candidate) => candidate.id === parentCandidateId))
  ) {
    throw new HttpError(400, "VALIDATION_ERROR", `候选不属于该推演: ${parentCandidateId}`);
  }
  const replaceRoundId = deduction.replace_round_id;
  if (replaceRoundId === undefined) return;
  const target = rounds.find((round) => round.id === replaceRoundId);
  if (target === undefined) {
    throw new HttpError(400, "VALIDATION_ERROR", `推演轮次不属于该推演: ${replaceRoundId}`);
  }
  const candidateIds = new Set(target.candidates.map((candidate) => candidate.id));
  if (rounds.some((round) => round.parent_candidate_id !== null && candidateIds.has(round.parent_candidate_id))) {
    throw new HttpError(400, "VALIDATION_ERROR", `只能重跑叶子轮（该轮已有下游轮次）: ${replaceRoundId}`);
  }
}

// ============ 内部辅助 ============

/** 可中止 sleep：任一 signal 触发即提前返回（心跳停止 / 断连即时唤醒，不空等满间隔） */
function sleepAbortable(ms: number, signals: readonly AbortSignal[]): Promise<void> {
  return new Promise((resolve) => {
    if (signals.some((s) => s.aborted)) {
      resolve();
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      for (const s of signals) s.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    for (const s of signals) s.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * 订阅判定谓词（帧与历史响应用量同源；**不用 `isUsingOAuth()`**——OAuth ≠ 订阅，口径见
 * docs/design/20-context.md §2.1）。pi 方法名只在此处出现一次。
 */
function subscriptionPredicate(modelRuntime: ProjectRuntime["modelRuntime"]): (provider: string) => boolean {
  return (provider) => modelRuntime.isUsingSubscription(provider);
}

// ============ POST /api/v1/chat（POST + SSE） ============

/**
 * 取 assistant 的**正文**增量（其余事件 / 思维链增量 → null）。
 * 补全的止损守卫用它累计输出；`thinking_delta` 也带 `delta`，先按内层 `type` 收窄，否则思维链会被算进正文。
 */
function textDeltaOf(event: { type: string; assistantMessageEvent?: { type?: unknown; delta?: unknown } }): string | null {
  if (event.type !== "message_update") return null;
  const update = event.assistantMessageEvent;
  if (update?.type !== "text_delta") return null;
  return typeof update.delta === "string" ? update.delta : null;
}

/**
 * 装配本轮运行时：推演带 `purpose: "deduction"` + `toolContext.deduction`（两者必须同进，
 * 否则 agent 包的装配不变式会抛）；补全带 `purpose: "completion"`（工具面恒空）；聊天两者都不传。
 */
function acquireRuntimeFor(
  target: ChatProjectTarget,
  sessionFile: string | undefined,
  factory: RuntimeFactory | undefined,
  options: ProjectRuntimeOptions,
): Promise<ProjectRuntime> {
  return acquireProjectRuntime(target, sessionFile, factory, options);
}

/**
 * POST /chat 处理器工厂（测试经 createChatRoutes 注入 deps）。
 * 流程：项目/请求校验（JSON 错误，不开流）→ 会话解析（磁盘发现或新建）→ 运行时装配 + 凭据预检
 * → 开流：首帧 session + 事件投影帧 + 心跳 → `session.prompt()` → 收尾（取消则作废提案）。
 */
/**
 * 编辑重发 / 重新生成：把活动分支回退到最后一轮 user 消息之前，返回本轮要发送的文本。
 *
 * **目标由服务端从活动分支自己取**：客户端流式期的消息 id 是 `local-*`，不可定位；旧分支留档不删
 *（pi 会话树 append-only）。语义与两处实现约束见 `docs/design/30-agent-loop.md` §5。
 */
async function resolveBranchPromptText(
  runtime: ProjectRuntime,
  branch: "edit" | "regenerate",
  message: string,
): Promise<string> {
  const manager = runtime.session.sessionManager;
  const target = [...manager.getBranch()]
    .reverse()
    .find((entry) => entry.type === "message" && (entry.message as { role?: unknown }).role === "user");
  if (target === undefined) {
    throw new HttpError(400, "BRANCH_TARGET_MISSING", "会话里没有可回退的用户消息");
  }
  // 「叶子已是目标」（上一轮 assistant 未落盘）：navigateTree 早退不动叶子，直接把新消息挂成它的子节点
  // 会让同一个问题在活动分支出现两次 ⇒ 改以其父节点为分支点。
  const branchFrom = manager.getLeafId() === target.id ? target.parentId : target.id;
  if (branchFrom === null) {
    throw new HttpError(400, "BRANCH_TARGET_MISSING", "会话里没有可回退的用户消息");
  }
  await runtime.session.navigateTree(branchFrom);
  const original = projectSessionMessages([target])[0]?.content ?? "";
  const text = branch === "edit" ? message : original;
  if (text.trim() === "") {
    throw new HttpError(400, "BRANCH_TARGET_MISSING", "该用户消息没有可重跑的文本");
  }
  return text;
}

/**
 * 从旧分支继续（2026-12）：校验目标（存在 / 非 system / 非 tool / 路径无未配对 toolCall）后
 * 把 leaf 移到目标，随后由普通 prompt 追加新消息。目标无效 → 400 BRANCH_TARGET_MISSING。
 */
async function resolveBranchFrom(runtime: ProjectRuntime, branchFrom: string): Promise<void> {
  const entries = runtime.session.sessionManager.getEntries();
  assertBranchContinuable(entries, branchFrom);
  await runtime.session.navigateTree(branchFrom);
}

export function chatSendHandler(deps: ChatRouteDeps = {}): (c: Context) => Promise<Response> {
  return async (c) => {
    const project = requireCurrentProject();

    // ---- 请求校验（开流之前：失败走统一 JSON 错误，非 SSE） ----
    // 空 body / 非法 JSON → ZodError → app.onError → 400 VALIDATION_ERROR（含 fields）
    const data = await parseJsonBody(c, chatSendReqSchema);
    const { message, session_id, context } = data;
    // 剧情推演生成（`context.deduction`）：有值 = 本轮不是聊天，而是「按参数产出三条候选」的一次性会话
    const deduction = context?.deduction;
    if (deduction !== undefined) assertDeductionRequestValid(project, deduction);
    // 行内补全（`context.completion`）：有值 = 本轮是一次性补全（恒开新会话、工具面恒空）
    const completion = context?.completion;
    // 段落批注审稿（`context.annotation_review`）：**开流前**解析目标——章不存在 / 软删 → 404，
    // 不是章 → 400（流已经开了就没法改成 JSON 错误）。解析结果同时用于注入段与工具上下文。
    const annotationReview =
      context?.annotation_review === undefined
        ? undefined
        : (() => {
            const target = resolveAnnotationReviewTarget(project, context.annotation_review.chapter_id);
            return { chapterId: target.chapterId, chapterText: target.chapterText };
          })();

    // ---- 在途流登记：判定与占位相邻且中间无 await（不留竞态窗口） ----
    // 聊天与推演互斥（单项目单聊天流）；**补全自成一路**——写作与问答要能并行（设计 §7），
    // 它不占 `409 CHAT_BUSY` 名额，只登记在「全部在途流」里供设置守卫与运行时释放看得见。
    if (completion === undefined && hasActiveChat(project.root)) {
      throw new HttpError(409, "CHAT_BUSY", "当前项目已有在途对话流，请等待本轮结束或停止生成后再发送");
    }
    const chat =
      completion === undefined ? beginActiveChat(project.root) : beginActiveStream(project.root, "completion");
    let released = false;
    const release = (): void => {
      if (released) return;
      released = true;
      chat.release();
    };

    try {
      const target: ChatProjectTarget = {
        root: project.root,
        projectId: project.config.id,
        db: project.db,
        kind: resolveWorkspaceKind(project.config.kind),
        logline: project.config.logline ?? "",
        premise: project.config.premise ?? "",
      };

      // ---- 目标会话：session_id 只经磁盘发现映射（未命中 → 404） ----
      // **推演恒开新会话**：推演不是对话（不续聊、不进会话列表），客户端传来的 session_id 对它没有意义
      // ⇒ 一律不解析、不传递（`sessionFile` 留空 = 不复用运行时 = 新会话文件，见 acquireProjectRuntime）。
      let sessionFile: string | undefined;
      if (deduction === undefined && completion === undefined && session_id !== undefined) {
        const info = await findProjectSession(target.root, session_id);
        if (info === null) {
          throw new HttpError(404, "SESSION_NOT_FOUND", `会话不存在: ${session_id}（客户端应改为新会话重试）`);
        }
        sessionFile = info.path;
      }

      // ---- 运行时装配（模型/凭据/会话/工具都由 pi 提供） + 凭据预检（开流前 JSON 错误） ----
      // 推演：`purpose` 与 `toolContext.deduction` **必须同时给**（agent 包装配不变式，缺一即抛）；
      // 两者就是同一件事的两半：换内核提示词 + 收窄到自动权限工具 / 把本轮身份交给 `submit_deduction_round`。
      const deductionToolContext: DeductionToolContext | undefined =
        deduction === undefined
          ? undefined
          : {
              sessionId: deduction.session_id,
              ...(deduction.parent_candidate_id === undefined
                ? {}
                : { parentCandidateId: deduction.parent_candidate_id }),
              ...(deduction.replace_round_id === undefined ? {} : { replaceRoundId: deduction.replace_round_id }),
              params: deduction.params,
            };
      let runtime: ProjectRuntime;
      const runtimeOptions: ProjectRuntimeOptions =
        deduction !== undefined && deductionToolContext !== undefined
          ? { purpose: "deduction", deduction: deductionToolContext }
          : completion === undefined
            ? annotationReview === undefined
              ? {}
              : { annotationReview }
            : { purpose: "completion" };
      try {
        runtime = await acquireRuntimeFor(target, sessionFile, deps.runtimeFactory, runtimeOptions);
      } catch (err) {
        if (err instanceof NoModelConfiguredError) {
          throw new HttpError(400, "LLM_API_KEY_MISSING", err.message);
        }
        throw err;
      }
      const model = runtime.session.model;
      if (model === undefined) {
        throw new HttpError(400, "LLM_API_KEY_MISSING", "未配置可用模型：请先在设置页选择模型");
      }
      if (!runtime.modelRuntime.hasConfiguredAuth(model.provider)) {
        throw new HttpError(
          400,
          "LLM_API_KEY_MISSING",
          `未配置 ${model.provider} 的凭据：请在设置页填写 API key，或设置对应环境变量`,
        );
      }

      // 从旧分支继续：在开流前校验并移动 leaf；失败是普通 JSON 400，不是 SSE 帧
      if (data.branch_from !== undefined) {
        try {
          await resolveBranchFrom(runtime, data.branch_from);
        } catch (err) {
          if (err instanceof BranchTargetMissingError) {
            throw new HttpError(400, "BRANCH_TARGET_MISSING", err.message);
          }
          throw err;
        }
      }

      const sessionId = runtime.session.sessionId;
      const store = defaultProposalStore;
      // 聚焦上下文注入为本轮用户消息的一部分（system 提示词只有内核提示词 + 项目 AGENTS.md 两层）
      // 行内补全：本轮消息**就是注入段本身**（`message` 不参与）；章不存在 / 已软删在开流前就 404
      const focusText = completion === undefined ? buildFocusText(project, context) : undefined;
      // 编辑重发 / 重新生成：先把活动分支回退到最后一轮 user 消息之前，再按普通一轮 prompt
      //（聚焦段随原文存在会话里；schema 已禁 branch + context，不会二次注入）
      const promptText =
        data.branch !== undefined
          ? await resolveBranchPromptText(runtime, data.branch, message)
          : completion !== undefined
            ? buildCompletionInjection(project, {
                chapterId: completion.chapter_id,
                beforeCursor: completion.before_cursor,
              })
            : focusText === undefined
              ? message
              : `${FOCUS_TITLE}\n${focusText}\n\n${message}`;
      // 补全的止损守卫：累计模型输出，越过「不跨段 / 字面上限」即中止生成（省 token，不是省显示）
      const completionGuard = completion === undefined ? null : new CompletionStopGuard();
      const logEvent = createChatDebugLogger(runtime);
      // 状态栏投影（每流一份）：占用 = pi getContextUsage()，账目 = sessionUsage()，速度 = 每流一个 meter
      const projectionOptions: SseProjectionOptions = {
        getContextUsage: () => runtime.session.getContextUsage(),
        getSessionUsage: () =>
          sessionUsage(runtime.session.sessionManager.getEntries(), {
            isUsingSubscription: subscriptionPredicate(runtime.modelRuntime),
          }),
        speedMeter: createSpeedMeter(),
      };

      // 项目切换/关闭时由 chat-runtime 触发中止（占位已在，中止回调就绪即可被叫停）
      chat.setAbort(() => {
        void runtime.session.abort();
      });

      return streamSSE(
        c,
        async (stream) => {
          // ---- 取消信号 + 三路断开检测 ----
          const controller = new AbortController();
          const cancel = (): void => {
            if (!controller.signal.aborted) controller.abort();
            void runtime.session.abort(); // pi 侧中止：模型请求 / 工具执行 / 重试退避
          };
          // ① stream.onAbort：客户端断开 → 响应流 cancel → Hono StreamingApi.abort
          stream.onAbort(cancel);
          // ② 请求 signal（@hono/node-server v2 的 c.req.raw 是标准 Request）；老形态的 close/error 也挂
          c.req.raw.signal.addEventListener("abort", cancel, { once: true });
          // SAFETY: @hono/node-server v2 的 c.req.raw 是标准 Request（无 on）；老形态的 IncomingMessage
          // 才有 close/error —— 这里探测后调用，缺 on 时整段跳过，故双重断言不改变运行时行为。
          const rawReq = c.req.raw as unknown as { on?: (ev: string, fn: () => void) => unknown };
          if (typeof rawReq.on === "function") {
            rawReq.on("close", cancel);
            rawReq.on("error", cancel);
          }

          // ---- 帧写入器（断连后不再写；写失败即视为断开） ----
          const writeFrame = async (frame: SseFrame): Promise<void> => {
            if (controller.signal.aborted) return;
            try {
              await stream.writeSSE({ event: frame.event, data: JSON.stringify(frame.data) });
            } catch {
              cancel(); // writeSSE 理论上吞错，防御路径
            }
          };

          // ---- 心跳协程（15-30s 随机 ping；停止/断连即时唤醒退出）----
          const heartbeatStop = new AbortController();
          const heartbeat = (async () => {
            const { minMs, maxMs } = deps.heartbeat ?? DEFAULT_HEARTBEAT_MS;
            while (!heartbeatStop.signal.aborted) {
              const ms = minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
              await sleepAbortable(ms, [heartbeatStop.signal, controller.signal]);
              if (heartbeatStop.signal.aborted || controller.signal.aborted) return;
              await writeFrame(createPingFrame());
              // ③ 心跳写后复查：onAbort 已置位 controller（写失败检测的最后一道防线）
              if (controller.signal.aborted) return;
            }
          })();

          let entered = false;
          let unsubscribe: (() => void) | undefined;
          try {
            // ---- 首帧：会话（客户端据此持久化「当前会话」）----
            await writeFrame(createSessionFrame(sessionId));

            // ---- 事件订阅：pi 会话事件 → SSE 帧（投影唯一实现在 agent 包）----
            enterInFlightSession(sessionId);
            entered = true;
            unsubscribe = runtime.session.subscribe((event) => {
              // SAFETY: pi 的事件对象是判别联合，logEvent 只读 type/字段做脱敏投影；
              // 此处按投影所需的最小子集断言，不越界访问 pi 未声明的字段。
              logEvent(event as unknown as MinimalAgentEvent);
              if (completionGuard !== null) {
                const delta = textDeltaOf(event);
                // 越界即中止：模型的后续输出一个字也不再付费（显示截断由 shared 纯函数两端共用）
                if (delta !== null && completionGuard.onDelta(delta)) void runtime.session.abort();
              }
              const frame = toSseFrame(event, projectionOptions);
              if (frame === null) return;
              void writeFrame(frame); // 排入 writer（FIFO 保证顺序），不阻塞循环
            });

            await runtime.session.prompt(promptText);
            await runtime.session.waitForIdle();
          } catch (err) {
            // 开流后的失败（如 prompt 前置校验）：事件表没有独立 error 帧——以 agent_end 表达终止
            const message = err instanceof Error ? err.message : String(err);
            debugLog("chat", "chat", `prompt 失败：${message}`);
            await writeFrame({
              event: "agent_end",
              data: { stopReason: "error", errorMessage: message, ...contextUsageField(projectionOptions) },
            });
          } finally {
            unsubscribe?.();
            // 注销在途登记紧跟本轮结束（其后还有 heartbeat/close 两个 await）：
            // 客户端读到 agent_end 立刻删会话不能落进 SESSION_BUSY 窗口
            if (entered) leaveInFlightSession(sessionId);
            release();
            heartbeatStop.abort(); // sleep 即时唤醒
            await heartbeat;
            if (controller.signal.aborted) store.clear(); // 未确认提案随取消作废
            await stream.close();
          }
        },
        // 防御路径 onError：cb 内部异常（agent 层错误已由事件表达）——记日志 + 尽力通知
        async (err, stream) => {
          console.error("[server] chat SSE 流异常:", err);
          try {
            await stream.writeSSE({
              event: "agent_end",
              data: JSON.stringify({
                stopReason: "error",
                errorMessage: err instanceof Error ? err.message : "SSE 流内部错误",
              }),
            });
          } catch {
            // 客户端已断开：放弃通知
          }
        },
      );
    } catch (err) {
      // 开流前的任何失败（校验/会话解析/装配）都要把在途占位还回去
      release();
      throw err;
    }
  };
}

// ============ 会话端点辅助 ============

/**
 * 历史响应的 `contextUsage`：窗口取**当前激活模型**目录（与 GET /settings/llm 同一条解析），
 * 占用用 pi 的估算器现算并**标记 `estimated: true`**（口径见 `docs/design/20-context.md` §2.1：
 * 估算不得冒充实测——实时帧才是不带该键的实测值）。
 *
 * 无模型 / 窗口非正 → 返回 undefined（响应省该键，不给 0）；估不出（空投影）→ 仍回窗口，
 * `tokens` / `percent` 为 null（与「压缩后占用未知」同一形态，UI 渲染 `? · 窗口`）。
 */
async function historyContextUsage(
  modelRuntime: ModelRuntime,
  entries: readonly SessionEntry[],
  leafId: string | null,
): Promise<ChatContextUsage | undefined> {
  const selection = await resolveActiveSelection(modelRuntime, getSettingsManager());
  const contextWindow =
    selection === null ? undefined : modelRuntime.getModel(selection.provider, selection.modelId)?.contextWindow;
  if (contextWindow === undefined || !Number.isFinite(contextWindow) || contextWindow <= 0) return undefined;
  const tokens = estimateSessionContextTokens(entries, leafId);
  if (tokens === null) return { tokens: null, percent: null, contextWindow, estimated: true };
  return { tokens, percent: (tokens / contextWindow) * 100, contextWindow, estimated: true };
}

// ============ 路由装配 ============

/**
 * 创建对话路由（index.ts 挂载默认实例；测试注入 deps 构造独立实例）。
 */
export function createChatRoutes(deps: ChatRouteDeps = {}): Hono {
  const routes = new Hono();

  // GET /api/v1/chat/sessions —— 会话列表（按最后活动倒序）
  routes.get("/sessions", async (c) => {
    const project = requireCurrentProject();
    const target: ChatProjectTarget = {
      root: project.root,
      projectId: project.config.id,
      db: project.db,
      kind: resolveWorkspaceKind(project.config.kind),
      logline: project.config.logline ?? "",
      premise: project.config.premise ?? "",
    };
    const sessions = await listProjectSessions(target.root);
    const items = await Promise.all(
      sessions.map(async (info) => ({
        id: info.id,
        name: info.name, // pi `session_info` 条目（普通 chat 会话没有 ⇒ undefined 被 JSON 序列化丢掉）
        ...(await sessionSummaryFields(target.root, "chat", info)),
        createdAt: info.created.toISOString(),
        updatedAt: info.modified.toISOString(),
      })),
    );
    return sessionsResponse(c, items);
  });

  // GET /api/v1/chat/sessions/:id/messages —— 消息历史（含思维链预览；`?leaf=` 只读预览旁支）
  routes.get("/sessions/:id/messages", async (c) => {
    const project = requireCurrentProject();
    const sessionId = c.req.param("id");
    const leaf = c.req.query("leaf");
    const opened = await readProjectSessionBranch(project.root, sessionId, leaf).catch((err: unknown) => {
      if (err instanceof BranchTargetMissingError) throw new HttpError(400, "BRANCH_TARGET_MISSING", err.message);
      throw err;
    });
    if (opened === null) {
      throw new HttpError(404, "SESSION_NOT_FOUND", `会话不存在: ${sessionId}`);
    }
    const modelRuntime = await getModelRuntime(); // 历史响应侧无会话运行时：订阅判定与窗口都从进程级模型运行时取
    const usage: ChatUsage = sessionUsage(opened.entries, {
      isUsingSubscription: subscriptionPredicate(modelRuntime),
    });
    const isActiveBranch = opened.leafId === opened.activeLeafId;
    const contextUsage = isActiveBranch
      ? await historyContextUsage(modelRuntime, opened.entries, opened.leafId)
      : undefined;
    return messagesResponse(
      c,
      sessionId,
      projectSessionMessages(opened.branchEntries),
      usage,
      contextUsage,
      opened.leafId,
      opened.activeLeafId,
      opened.branchPoints,
    );
  });

  // GET /api/v1/chat/sessions/:id/branches —— 只读分支元数据（轻量刷新；不返回消息 / usage）
  routes.get("/sessions/:id/branches", async (c) => {
    const project = requireCurrentProject();
    const sessionId = c.req.param("id");
    const leaf = c.req.query("leaf");
    const opened = await readProjectSessionBranch(project.root, sessionId, leaf).catch((err: unknown) => {
      if (err instanceof BranchTargetMissingError) throw new HttpError(400, "BRANCH_TARGET_MISSING", err.message);
      throw err;
    });
    if (opened === null) {
      throw new HttpError(404, "SESSION_NOT_FOUND", `会话不存在: ${sessionId}`);
    }
    return branchesResponse(c, opened.leafId, opened.activeLeafId, opened.branchPoints);
  });

  // GET /api/v1/chat/sessions/:id/messages/:messageId/thinking —— 思维链全文（按块按需拉取）
  routes.get("/sessions/:id/messages/:messageId/thinking", async (c) => {
    const project = requireCurrentProject();
    const sessionId = c.req.param("id");
    const messageId = c.req.param("messageId");

    const blockIndexParam = c.req.query("blockIndex");
    const blockIndex = blockIndexParam === undefined ? Number.NaN : Number(blockIndexParam);
    if (!Number.isSafeInteger(blockIndex) || blockIndex < 0) {
      throw new HttpError(400, "VALIDATION_ERROR", "blockIndex 必填且为非负整数");
    }

    const opened = await readProjectSession(project.root, sessionId);
    if (opened === null) {
      throw new HttpError(404, "SESSION_NOT_FOUND", `会话不存在: ${sessionId}`);
    }
    const thinking = readSessionThinking(opened.entries, messageId, blockIndex);
    if (thinking === null) {
      throw new HttpError(404, "THINKING_NOT_FOUND", `该消息没有下标为 ${blockIndex} 的思维链块`);
    }
    return thinkingResponse(c, thinking);
  });

  // DELETE /api/v1/chat/sessions/:id —— 物理删除会话（无回收站；前端二次确认）
  // 校验顺序：在途流（防流把文件原地重建）→ 文件存在性（磁盘发现未命中即 404）
  routes.delete("/sessions/:id", async (c) => {
    const project = requireCurrentProject();
    const sessionId = c.req.param("id");
    if (isSessionInFlight(sessionId)) {
      throw new HttpError(409, "SESSION_BUSY", `会话有在途对话流，请先停止生成再删除: ${sessionId}`);
    }
    const info = await findProjectSession(project.root, sessionId);
    if (info === null) {
      throw new HttpError(404, "SESSION_NOT_FOUND", `会话不存在: ${sessionId}`);
    }
    try {
      unlinkSync(info.path);
    } catch {
      // 发现与删除之间被外部删除：同样是「不存在」
      throw new HttpError(404, "SESSION_NOT_FOUND", `会话不存在: ${sessionId}`);
    }
    return sessionDeleteResponse(c);
  });

  // POST /api/v1/chat —— POST + SSE 对话端点
  routes.post("/", chatSendHandler(deps));

  return routes;
}

/** 默认对话路由实例（index.ts 挂载于 /api/v1/chat） */
export const chatRoutes = createChatRoutes();

/**
 * 响应自检出口（参照 project.ts listResponse）：parse 失败 = 服务端构造的响应不符合 shared 契约，
 * 转 500 INTERNAL_ERROR——不让 ZodError 冒泡（否则 errorHandler 按入参语义误报 400）。
 */
function sessionsResponse(c: Context, sessions: unknown[]): Response {
  return okParsed(c, chatSessionsResSchema, { sessions }, "sessions");
}

function messagesResponse(
  c: Context,
  sessionId: string,
  messages: unknown[],
  usage: ChatUsage,
  contextUsage: ChatContextUsage | undefined,
  leafId: string | null,
  activeLeafId: string | null,
  branchPoints: ChatBranchPoint[],
): Response {
  return okParsed(
    c,
    chatMessagesResSchema,
    {
      sessionId,
      messages,
      usage,
      ...(contextUsage === undefined ? {} : { contextUsage }),
      leafId,
      activeLeafId,
      branchPoints,
    },
    "messages",
  );
}

function branchesResponse(
  c: Context,
  leafId: string | null,
  activeLeafId: string | null,
  branchPoints: ChatBranchPoint[],
): Response {
  return okParsed(c, chatBranchesResSchema, { leafId, activeLeafId, branchPoints }, "branches");
}

function thinkingResponse(c: Context, thinking: string): Response {
  return okParsed(c, chatThinkingResSchema, { thinking }, "thinking");
}

function sessionDeleteResponse(c: Context): Response {
  return okParsed(c, chatSessionDeleteResSchema, { deleted: true }, "删除会话");
}
