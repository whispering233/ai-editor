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

export const DEFAULT_HEARTBEAT_MS = { minMs: 15_000, maxMs: 30_000 } as const;

const TOOL_RESULT_TRUNCATION_MARKER = "[工具结果已截断";

export interface ChatRouteDeps {
  runtimeFactory?: RuntimeFactory;
  heartbeat?: { minMs: number; maxMs: number };
}

const DEBUG_FIELD_MAX = 200;

function debugSummary(value: unknown, max = DEBUG_FIELD_MAX): string {
  let text: string;
  try {
    text = typeof value === "string" ? value : (JSON.stringify(value) ?? "undefined");
  } catch {
    text = String(value);
  }
  return text.length > max ? `${text.slice(0, max)}…(${text.length} 字符)` : text;
}

interface MinimalAgentEvent {
  type: string;
  [key: string]: unknown;
}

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
        if (requestOn && (message?.role === "user" || message?.role === "toolResult")) {
          const model = runtime.session.model;
          debugLog(
            "request",
            "llm",
            `request model=${model?.id ?? "?"} tools=[${runtime.session.getActiveToolNames().join(", ")}]`,
          );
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

function subscriptionPredicate(modelRuntime: ProjectRuntime["modelRuntime"]): (provider: string) => boolean {
  return (provider) => modelRuntime.isUsingSubscription(provider);
}

function textDeltaOf(event: { type: string; assistantMessageEvent?: { type?: unknown; delta?: unknown } }): string | null {
  if (event.type !== "message_update") return null;
  const update = event.assistantMessageEvent;
  if (update?.type !== "text_delta") return null;
  return typeof update.delta === "string" ? update.delta : null;
}

function acquireRuntimeFor(
  target: ChatProjectTarget,
  sessionFile: string | undefined,
  factory: RuntimeFactory | undefined,
  options: ProjectRuntimeOptions,
): Promise<ProjectRuntime> {
  return acquireProjectRuntime(target, sessionFile, factory, options);
}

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

async function resolveBranchFrom(runtime: ProjectRuntime, branchFrom: string): Promise<void> {
  const entries = runtime.session.sessionManager.getEntries();
  assertBranchContinuable(entries, branchFrom);
  await runtime.session.navigateTree(branchFrom);
}

export function chatSendHandler(deps: ChatRouteDeps = {}): (c: Context) => Promise<Response> {
  return async (c) => {
    const project = requireCurrentProject();

    const data = await parseJsonBody(c, chatSendReqSchema);
    const { message, session_id, context } = data;
    const deduction = context?.deduction;
    if (deduction !== undefined) assertDeductionRequestValid(project, deduction);
    const completion = context?.completion;
    const annotationReview =
      context?.annotation_review === undefined
        ? undefined
        : (() => {
            const target = resolveAnnotationReviewTarget(project, context.annotation_review.chapter_id);
            return { chapterId: target.chapterId, chapterText: target.chapterText };
          })();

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

      let sessionFile: string | undefined;
      if (deduction === undefined && completion === undefined && session_id !== undefined) {
        const info = await findProjectSession(target.root, session_id);
        if (info === null) {
          throw new HttpError(404, "SESSION_NOT_FOUND", `会话不存在: ${session_id}（客户端应改为新会话重试）`);
        }
        sessionFile = info.path;
      }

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
      const focusText = completion === undefined ? buildFocusText(project, context) : undefined;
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
      const completionGuard = completion === undefined ? null : new CompletionStopGuard();
      const logEvent = createChatDebugLogger(runtime);
      const projectionOptions: SseProjectionOptions = {
        getContextUsage: () => runtime.session.getContextUsage(),
        getSessionUsage: () =>
          sessionUsage(runtime.session.sessionManager.getEntries(), {
            isUsingSubscription: subscriptionPredicate(runtime.modelRuntime),
          }),
        speedMeter: createSpeedMeter(),
      };

      chat.setAbort(() => {
        void runtime.session.abort();
      });

      return streamSSE(
        c,
        async (stream) => {
          const controller = new AbortController();
          const cancel = (): void => {
            if (!controller.signal.aborted) controller.abort();
            void runtime.session.abort();
          };
          stream.onAbort(cancel);
          c.req.raw.signal.addEventListener("abort", cancel, { once: true });
          // SAFETY: @hono/node-server v2 的 c.req.raw 是标准 Request（无 on）；老形态的 IncomingMessage
          // 才有 close/error —— 这里探测后调用，缺 on 时整段跳过，故双重断言不改变运行时行为。
          const rawReq = c.req.raw as unknown as { on?: (ev: string, fn: () => void) => unknown };
          if (typeof rawReq.on === "function") {
            rawReq.on("close", cancel);
            rawReq.on("error", cancel);
          }

          const writeFrame = async (frame: SseFrame): Promise<void> => {
            if (controller.signal.aborted) return;
            try {
              await stream.writeSSE({ event: frame.event, data: JSON.stringify(frame.data) });
            } catch {
              cancel();
            }
          };

          const heartbeatStop = new AbortController();
          const heartbeat = (async () => {
            const { minMs, maxMs } = deps.heartbeat ?? DEFAULT_HEARTBEAT_MS;
            while (!heartbeatStop.signal.aborted) {
              const ms = minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
              await sleepAbortable(ms, [heartbeatStop.signal, controller.signal]);
              if (heartbeatStop.signal.aborted || controller.signal.aborted) return;
              await writeFrame(createPingFrame());
              if (controller.signal.aborted) return;
            }
          })();

          let entered = false;
          let unsubscribe: (() => void) | undefined;
          try {
            await writeFrame(createSessionFrame(sessionId));

            enterInFlightSession(sessionId);
            entered = true;
            unsubscribe = runtime.session.subscribe((event) => {
              // SAFETY: pi 的事件对象是判别联合，logEvent 只读 type/字段做脱敏投影；
              // 此处按投影所需的最小子集断言，不越界访问 pi 未声明的字段。
              logEvent(event as unknown as MinimalAgentEvent);
              if (completionGuard !== null) {
                const delta = textDeltaOf(event);
                if (delta !== null && completionGuard.onDelta(delta)) void runtime.session.abort();
              }
              const frame = toSseFrame(event, projectionOptions);
              if (frame === null) return;
              void writeFrame(frame);
            });

            await runtime.session.prompt(promptText);
            await runtime.session.waitForIdle();
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            debugLog("chat", "chat", `prompt 失败：${message}`);
            await writeFrame({
              event: "agent_end",
              data: { stopReason: "error", errorMessage: message, ...contextUsageField(projectionOptions) },
            });
          } finally {
            unsubscribe?.();
            if (entered) leaveInFlightSession(sessionId);
            release();
            heartbeatStop.abort();
            await heartbeat;
            if (controller.signal.aborted) store.clear();
            await stream.close();
          }
        },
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
          }
        },
      );
    } catch (err) {
      release();
      throw err;
    }
  };
}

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

export function createChatRoutes(deps: ChatRouteDeps = {}): Hono {
  const routes = new Hono();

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
        name: info.name,
        ...(await sessionSummaryFields(target.root, "chat", info)),
        createdAt: info.created.toISOString(),
        updatedAt: info.modified.toISOString(),
      })),
    );
    return sessionsResponse(c, items);
  });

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
    const modelRuntime = await getModelRuntime();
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
      throw new HttpError(404, "SESSION_NOT_FOUND", `会话不存在: ${sessionId}`);
    }
    return sessionDeleteResponse(c);
  });

  routes.post("/", chatSendHandler(deps));

  return routes;
}

export const chatRoutes = createChatRoutes();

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
