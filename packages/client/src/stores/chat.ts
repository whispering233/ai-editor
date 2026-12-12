import { create } from "zustand";
import type {
  ChatBranchPoint,
  ChatContextUsage,
  ChatSessionMessage,
  ChatSessionSummary,
  ChatSpeed,
  ChatThinkingPreview,
  ChatUsage,
} from "@whispering233/ai-editor-shared";
import {
  ApiError,
  CLIENT_NETWORK_ERROR,
  confirmProposal as confirmProposalApi,
  deleteChatSession,
  getSessionBranches,
  getSessionMessages,
  listSessions,
  rejectProposal as rejectProposalApi,
  type SendChatMessageBody,
} from "../lib/api";
import { fetchSSE } from "../hooks/use-sse";
import type { FocusContext } from "../lib/focus";
import { useProjectStore } from "./project";
import { useUiStore } from "./ui";
import { readYoloPreference } from "../hooks/use-yolo";

export type { FocusContext } from "../lib/focus";

export type ThinkingPreview = ChatThinkingPreview;

export interface ChatMessageView extends ChatSessionMessage {
  sessionId: string;
  thinkingText?: string;
  thinkingStreaming?: boolean;
}

export interface StreamToolRecord {
  id: string;
  tool: string;
  args?: unknown;
  result?: unknown;
  isError?: boolean;
  status: "running" | "ok" | "error";
}

export interface ToolDetailsFrame {
  tool: string;
  args?: unknown;
  details: unknown;
  seq: number;
}

export interface ProposalCard {
  proposalId: string;
  type: string;
  preview?: unknown;
  toolCallId?: string;
  status: "pending" | "confirmed" | "rejected" | "stale" | "notFound";
  processing?: boolean;
}

export function isProposalActionable(
  proposal: Pick<ProposalCard, "status" | "processing">,
): boolean {
  return proposal.status === "pending" && proposal.processing !== true;
}

export type ContextUsage = ChatContextUsage;

function isNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isPositive(value: unknown): value is number {
  return isNonNegative(value) && value > 0;
}

function toolCallIdOf(call: unknown): string | undefined {
  if (typeof call !== "object" || call === null) return undefined;
  const id = (call as { id?: unknown }).id;
  return typeof id === "string" ? id : undefined;
}

function mergeToolCalls(existing: unknown, incoming: unknown): unknown[] | undefined {
  const base = Array.isArray(existing) ? existing : [];
  const add = Array.isArray(incoming) ? incoming : [];
  if (base.length === 0 && add.length === 0) return undefined;
  const merged = [...base];
  const seen = new Set(merged.map(toolCallIdOf).filter((id): id is string => id !== undefined));
  for (const call of add) {
    const id = toolCallIdOf(call);
    if (id !== undefined) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    merged.push(call);
  }
  return merged;
}

export function parseContextUsage(raw: unknown): ContextUsage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { percent, tokens, contextWindow } = raw as {
    percent?: unknown;
    tokens?: unknown;
    contextWindow?: unknown;
  };
  if (!isPositive(contextWindow)) return null;
  const estimated = (raw as { estimated?: unknown }).estimated === true ? { estimated: true as const } : {};
  const known = { percent: null, tokens: null, contextWindow, ...estimated };
  if (tokens === null && percent === null) return known;
  if (isNonNegative(tokens) && isNonNegative(percent)) return { percent, tokens, contextWindow, ...estimated };
  if ((tokens === null && isNonNegative(percent)) || (percent === null && isNonNegative(tokens))) return known;
  return null;
}

export function parseChatUsage(raw: unknown): ChatUsage | null {
  const record = asRecord(raw);
  if (record === null) return null;
  const { input, output, cacheRead, cacheWrite, total, cost, subscription } = record;
  if (!isNonNegative(input) || !isNonNegative(output) || !isNonNegative(cacheRead) || !isNonNegative(cacheWrite)) {
    return null;
  }
  if (!isNonNegative(total) || !isNonNegative(cost) || typeof subscription !== "boolean") return null;
  const cacheHitRate = record.cacheHitRate;
  if (cacheHitRate !== undefined) {
    if (!isNonNegative(cacheHitRate) || cacheHitRate > 1) return null;
  }
  return {
    input,
    output,
    cacheRead,
    cacheWrite,
    total,
    cost,
    subscription,
    ...(cacheHitRate === undefined ? {} : { cacheHitRate }),
  };
}

export function parseSpeed(raw: unknown): ChatSpeed | null {
  const record = asRecord(raw);
  if (record === null) return null;
  const { outputTokens, ms, tps } = record;
  if (!isPositive(outputTokens) || !isNonNegative(ms) || !isPositive(tps)) return null;
  return { outputTokens, ms, tps };
}

interface ChatState {
  sessions: ChatSessionSummary[] | null;
  sessionsLoading: boolean;
  sessionsError: string | null;
  currentSessionId: string | null;
  loadSessions: () => Promise<void>;
  setCurrentSession: (id: string | null) => void;
  newSession: () => void;
  clearSessions: () => void;
  deleteSession: (sessionId: string) => Promise<void>;

  messages: ChatMessageView[];
  messagesLoading: boolean;
  loadMessages: (sessionId: string, leaf?: string) => Promise<void>;

  leafId: string | null;
  activeLeafId: string | null;
  branchPoints: ChatBranchPoint[];
  previewLeafId: string | null;
  previewContinuable: boolean;
  continuingFromLeafId: string | null;
  openBranchPreview: (leafId: string, continuable: boolean) => void;
  closeBranchPreview: () => void;
  continueFromPreview: () => void;
  cancelBranchContinue: () => void;
  refreshBranches: () => Promise<void>;

  streaming: boolean;
  streamError: string | null;
  setStreamError: (err: string | null) => void;
  statusNote: string | null;

  focusContext: FocusContext | null;
  setFocusContext: (ctx: FocusContext | null) => void;

  contextUsage: ContextUsage | null;
  usage: ChatUsage | null;
  speed: ChatSpeed | null;

  focusInputSeq: number;
  requestFocusInput: () => void;
  clearFocusContext: () => void;

  disconnected: boolean;
  setDisconnected: (v: boolean) => void;

  proposals: ProposalCard[];
  streamTools: StreamToolRecord[];
  lastToolDetails: ToolDetailsFrame | null;

  sendMessage: (text: string, context?: FocusContext) => void;
  regenerateLast: () => void;
  editLastUser: (text: string) => void;
  resendLast: () => void;
  stopStreaming: () => void;

  confirmProposal: (proposalId: string) => Promise<void>;
  rejectProposal: (proposalId: string) => Promise<void>;
  proposalBatchRunning: boolean;
  confirmAllProposals: () => Promise<void>;
  rejectAllProposals: () => Promise<void>;
}

export function describeStreamError(code: string, message: string): string {
  switch (code) {
    case "CHAT_BUSY":
      return "当前项目已有正在生成的对话，请稍后再试";
    case "SESSION_BUSY":
      return "该会话正在生成中，请稍后再试";
    case "LLM_API_KEY_MISSING":
      return "未配置模型 API key，请到设置页配置后再试";
    case "SESSION_NOT_FOUND":
      return "会话不存在（可能已被删除），下一条消息将新建会话";
    case "NO_PROJECT_OPEN":
      return "未打开项目，请先打开一本书";
    case "PROJECT_VERSION_NEWER":
      return "项目数据版本高于当前程序，请升级后再打开";
    default:
      break;
  }
  if (message.includes("HTTP 404")) return "聊天服务暂不可用";
  if (code === "CLIENT_NETWORK_ERROR" && !message.includes("HTTP "))
    return "连接失败，请确认服务已启动";
  return message;
}

export function describeProposalActionError(code: string, message: string): string {
  switch (code) {
    case "INTERNAL_ERROR":
      return "提案执行失败，请让 AI 重新生成提案";
    case "CLIENT_NETWORK_ERROR":
      return "网络请求失败，请重试";
    default:
      return message;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

interface AssistantDelta {
  type?: unknown;
  contentIndex?: unknown;
  delta?: unknown;
  content?: unknown;
  contentLength?: unknown;
}

export function toolResultText(result: unknown): string | undefined {
  const record = asRecord(result);
  if (record === null) return undefined;
  const content = record.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return undefined;
  return content
    .map((block) => {
      const b = asRecord(block);
      return b !== null && b.type === "text" && typeof b.text === "string" ? b.text : "";
    })
    .join("");
}

function proposalFromToolResult(result: unknown): { proposalId: string; type: string; preview?: unknown } | null {
  const details = asRecord(asRecord(result)?.details);
  if (details === null) return null;
  const proposalId = typeof details.proposal_id === "string" ? details.proposal_id : null;
  const type = typeof details.type === "string" ? details.type : null;
  if (proposalId === null || type === null) return null;
  return { proposalId, type, preview: details.preview };
}

let loadSeq = 0;
let msgSeq = 0;
let clientMsgSeq = 0;

let abortCurrentStream: (() => void) | null = null;
let currentStreamMsgId: string | null = null;
let lastSentText: string | null = null;
let toolDetailsSeq = 0;
let proposalBatchSeq = 0;

let localUserAliases = new Map<string, string>();
let pendingBranchAlign:
  | { kind: "last"; localId: string }
  | { kind: "branch_from"; localId: string; leafId: string }
  | null = null;
let branchRefreshPending = false;

function resetBranchAlignment(): void {
  localUserAliases = new Map();
  pendingBranchAlign = null;
}

function applyBranchAlignment(points: ChatBranchPoint[]): ChatBranchPoint[] {
  const align = pendingBranchAlign;
  const last = points[points.length - 1];
  if (align !== null) {
    pendingBranchAlign = null;
    if (last !== undefined) {
      const alignsToTarget =
        align.kind === "last" ||
        last.alternatives.some((alternative) => alternative.leafId === align.leafId);
      if (alignsToTarget) localUserAliases.set(last.messageId, align.localId);
    }
  }
  if (localUserAliases.size === 0) return points;
  return points.map((point) => {
    const localId = localUserAliases.get(point.messageId);
    return localId === undefined ? point : { ...point, messageId: localId };
  });
}

export interface ProposalActionOutcome {
  status: "confirmed" | "rejected" | "stale" | "removed" | "error" | "skipped";
  message?: string;
}

export const useChatStore = create<ChatState>((set, get) => {
  const cancelProposalBatch = (): void => {
    proposalBatchSeq += 1;
    if (get().proposalBatchRunning) set({ proposalBatchRunning: false });
  };

  const runProposalAction = async (
    proposalId: string,
    apiCall: (id: string) => Promise<unknown>,
    successStatus: "confirmed" | "rejected",
  ): Promise<ProposalActionOutcome> => {
    const proposal = get().proposals.find((p) => p.proposalId === proposalId);
    if (!proposal || !isProposalActionable(proposal)) {
      return { status: "skipped" };
    }
    set((s) => ({
      proposals: s.proposals.map((p) =>
        p.proposalId === proposalId ? { ...p, processing: true } : p,
      ),
    }));
    try {
      await apiCall(proposalId);
      set((s) => ({
        proposals: s.proposals.map((p) =>
          p.proposalId === proposalId ? { ...p, status: successStatus, processing: false } : p,
        ),
      }));
      return { status: successStatus };
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "CLIENT_NETWORK_ERROR";
      const message = err instanceof Error ? err.message : "网络请求失败";
      switch (code) {
        case "PROPOSAL_STALE":
          set((s) => ({
            proposals: s.proposals.map((p) =>
              p.proposalId === proposalId ? { ...p, status: "stale", processing: false } : p,
            ),
          }));
          return { status: "stale" };
        case "PROPOSAL_NOT_FOUND":
        case "PROPOSAL_PROJECT_MISMATCH":
          set((s) => ({ proposals: s.proposals.filter((p) => p.proposalId !== proposalId) }));
          return { status: "removed" };
        default:
          set((s) => ({
            proposals: s.proposals.map((p) =>
              p.proposalId === proposalId ? { ...p, processing: false } : p,
            ),
          }));
          return { status: "error", message: describeProposalActionError(code, message) };
      }
    }
  };

  const runProposalBatch = async (
    apiCall: (id: string) => Promise<unknown>,
    successStatus: "confirmed" | "rejected",
  ): Promise<void> => {
    if (get().proposalBatchRunning) return;
    const seq = ++proposalBatchSeq;
    const targets = get().proposals.filter(isProposalActionable).map((p) => p.proposalId);
    if (targets.length === 0) return;
    set({ proposalBatchRunning: true });
    const tally = { ok: 0, stale: 0, error: 0 };
    try {
      for (const proposalId of targets) {
        if (seq !== proposalBatchSeq) return;
        const outcome = await runProposalAction(proposalId, apiCall, successStatus);
        if (seq !== proposalBatchSeq) return;
        if (outcome.status === successStatus) tally.ok += 1;
        else if (outcome.status === "stale") tally.stale += 1;
        else if (outcome.status === "error") tally.error += 1;
      }
    } finally {
      if (seq === proposalBatchSeq) set({ proposalBatchRunning: false });
    }
    if (tally.ok + tally.stale + tally.error === 0) return;
    if (successStatus === "confirmed" && tally.ok > 0) useUiStore.getState().notifyDataChanged();
    const parts = [`${successStatus === "confirmed" ? "已确认" : "已拒绝"} ${tally.ok} 条提案`];
    if (tally.stale > 0) parts.push(`${tally.stale} 条已失效`);
    if (tally.error > 0) parts.push(`${tally.error} 条失败`);
    useUiStore.getState().showToast(parts.join("，"), tally.error > 0 ? "error" : "success");
  };

  const patchStreamMessage = (
    streamMsgId: string,
    patch: (m: ChatMessageView) => ChatMessageView,
  ): void => {
    if (currentStreamMsgId !== streamMsgId) return;
    set((s) => ({
      messages: s.messages.map((m) => (m.id === streamMsgId ? patch(m) : m)),
    }));
  };

  const startChatStream = (options: {
    streamMsgId: string;
    body: SendChatMessageBody;
    onHttpError?: () => void;
  }): void => {
    const { streamMsgId, body } = options;
    abortCurrentStream = fetchSSE("/api/v1/chat", {
      body,
      onEvent: (event, data) => {
        if (currentStreamMsgId !== streamMsgId) return;
        switch (event) {
          case "ping":
            break;

          case "session": {
            const sid = asRecord(data)?.session_id;
            if (typeof sid === "string" && sid !== "") {
              set({
                currentSessionId: sid,
                previewLeafId: null,
                previewContinuable: false,
                continuingFromLeafId: null,
              });
            }
            break;
          }

          case "agent_start":
          case "turn_start":
            break;

          case "message_update": {
            const deltaEvent = asRecord(asRecord(data)?.assistantMessageEvent) as AssistantDelta | null;
            if (deltaEvent === null) break;
            if (deltaEvent.type === "thinking_start") {
              patchStreamMessage(streamMsgId, (m) => ({ ...m, thinkingStreaming: true }));
              break;
            }
            if (deltaEvent.type === "thinking_delta") {
              const delta = typeof deltaEvent.delta === "string" ? deltaEvent.delta : "";
              patchStreamMessage(streamMsgId, (m) => ({
                ...m,
                thinkingText: (m.thinkingText ?? "") + delta,
                thinkingStreaming: true,
              }));
              break;
            }
            if (deltaEvent.type === "thinking_end") {
              break;
            }
            if (deltaEvent.type === "text_delta") {
              const delta = typeof deltaEvent.delta === "string" ? deltaEvent.delta : "";
              patchStreamMessage(streamMsgId, (m) => ({
                ...m,
                content: (m.content ?? "") + delta,
              }));
            }
            break;
          }

          case "message_start":
            break;

          case "message_end": {
            const frame = asRecord(data);
            const message = asRecord(frame?.message);
            if (message === null || message.role !== "assistant") break;
            const content = typeof message.content === "string" ? message.content : "";
            const thinking = Array.isArray(message.thinking)
              ? (message.thinking as ThinkingPreview[])
              : undefined;
            const toolCalls = Array.isArray(message.toolCalls) ? message.toolCalls : undefined;
            patchStreamMessage(streamMsgId, (m) => {
              const merged = mergeToolCalls(m.toolCalls, toolCalls);
              return {
                ...m,
                content,
                ...(thinking === undefined ? {} : { thinking }),
                ...(merged === undefined ? {} : { toolCalls: merged }),
              };
            });
            const speed = parseSpeed(frame?.speed);
            if (speed !== null) set({ speed });
            break;
          }

          case "tool_execution_start": {
            const frame = asRecord(data);
            const id = frame?.toolCallId;
            const tool = frame?.toolName;
            if (typeof id !== "string" || typeof tool !== "string") break;
            set((s) => ({
              streamTools: [...s.streamTools, { id, tool, args: frame?.args, status: "running" }],
            }));
            patchStreamMessage(streamMsgId, (m) => {
              const merged = mergeToolCalls(m.toolCalls, [{ id, tool, args: frame?.args }]);
              return merged === undefined ? m : { ...m, toolCalls: merged };
            });
            break;
          }

          case "tool_execution_update":
            break;

          case "tool_execution_end": {
            const frame = asRecord(data);
            const id = frame?.toolCallId;
            if (typeof id !== "string") break;
            const tool = typeof frame?.toolName === "string" ? frame.toolName : "";
            const isError = frame?.isError === true;
            const result = toolResultText(frame?.result);
            set((s) => ({
              streamTools: s.streamTools.map((t) =>
                t.id === id ? { ...t, result, isError, status: isError ? "error" : "ok" } : t,
              ),
            }));
            const proposal = proposalFromToolResult(frame?.result);
            if (proposal !== null) {
              set((s) => ({
                proposals: [
                  ...s.proposals,
                  {
                    proposalId: proposal.proposalId,
                    type: proposal.type,
                    preview: proposal.preview,
                    status: "pending" as const,
                    toolCallId: id,
                  },
                ],
              }));
            }
            const details = asRecord(frame?.result)?.details;
            if (details !== undefined) {
              set((s) => ({
                lastToolDetails: {
                  tool,
                  args: s.streamTools.find((t) => t.id === id)?.args,
                  details,
                  seq: ++toolDetailsSeq,
                },
              }));
            }
            break;
          }

          case "turn_end": {
            const frame = asRecord(data);
            const contextUsage = parseContextUsage(frame?.contextUsage);
            const usage = parseChatUsage(frame?.usage);
            set({
              ...(contextUsage === null ? {} : { contextUsage }),
              ...(usage === null ? {} : { usage }),
            });
            break;
          }

          case "compaction_start":
            set({ statusNote: "正在压缩上下文…" });
            break;

          case "compaction_end": {
            const aborted = asRecord(data)?.aborted === true;
            set({ statusNote: aborted ? "上下文压缩已取消" : "上下文已压缩" });
            break;
          }

          case "auto_retry_start": {
            const frame = asRecord(data);
            const attempt = typeof frame?.attempt === "number" ? frame.attempt : 0;
            const maxAttempts = typeof frame?.maxAttempts === "number" ? frame.maxAttempts : 0;
            set({ statusNote: `请求失败，正在重试（${attempt}/${maxAttempts}）…` });
            break;
          }

          case "auto_retry_end": {
            const frame = asRecord(data);
            set({
              statusNote: frame?.success === true ? null : (typeof frame?.finalError === "string" ? frame.finalError : "重试失败"),
            });
            break;
          }

          case "agent_end": {
            if (currentStreamMsgId !== streamMsgId) break;
            const frame = asRecord(data);
            const contextUsage = parseContextUsage(frame?.contextUsage);
            const usage = parseChatUsage(frame?.usage);
            const stopReason = frame?.stopReason;
            const errorMessage = typeof frame?.errorMessage === "string" ? frame.errorMessage : "";
            patchStreamMessage(streamMsgId, (m) =>
              m.thinkingStreaming === true ? { ...m, thinkingStreaming: false } : m,
            );
            currentStreamMsgId = null;
            set({
              streaming: false,
              statusNote: null,
              ...(contextUsage === null ? {} : { contextUsage }),
              ...(usage === null ? {} : { usage }),
              ...(stopReason === "error"
                ? { streamError: describeStreamError("AGENT_ERROR", errorMessage || "模型调用失败") }
                : {}),
            });
            void get().loadSessions();
            if (branchRefreshPending) {
              branchRefreshPending = false;
              void get().refreshBranches();
            }
            if (
              stopReason === undefined &&
              readYoloPreference() &&
              get().proposals.some(isProposalActionable)
            ) {
              void get().confirmAllProposals();
            }
            break;
          }

          case "error": {
            const frame = asRecord(data);
            const code = typeof frame?.code === "string" ? frame.code : "";
            const message = typeof frame?.message === "string" ? frame.message : "";
            patchStreamMessage(streamMsgId, (m) =>
              m.thinkingStreaming === true ? { ...m, thinkingStreaming: false } : m,
            );
            currentStreamMsgId = null;
            set({
              streaming: false,
              statusNote: null,
              streamError: describeStreamError(code, message),
              ...(code === "SESSION_NOT_FOUND" ? { currentSessionId: null } : {}),
            });
            options.onHttpError?.();
            break;
          }
        }
      },
      onTimeout: () => {
        if (currentStreamMsgId !== streamMsgId) return;
        patchStreamMessage(streamMsgId, (m) =>
          m.thinkingStreaming === true ? { ...m, thinkingStreaming: false } : m,
        );
        currentStreamMsgId = null;
        cancelProposalBatch();
        set({ streaming: false, disconnected: true, proposals: [], streamTools: [], statusNote: null });
      },
      onEnd: () => {
        if (currentStreamMsgId !== streamMsgId) return;
        patchStreamMessage(streamMsgId, (m) =>
          m.thinkingStreaming === true ? { ...m, thinkingStreaming: false } : m,
        );
        currentStreamMsgId = null;
        set((s) => (s.streaming ? { streaming: false, statusNote: null } : {}));
      },
    });
  };

  return {
    sessions: null,
    sessionsLoading: false,
    sessionsError: null,
    currentSessionId: null,
    messages: [],
    messagesLoading: false,
    leafId: null,
    activeLeafId: null,
    branchPoints: [],
    previewLeafId: null,
    previewContinuable: false,
    continuingFromLeafId: null,

    loadSessions: async () => {
      if (get().sessionsLoading) return;
      const seq = ++loadSeq;
      set({ sessionsLoading: true });
      try {
        const sessions = await listSessions();
        if (seq !== loadSeq) return;
        set({ sessions, sessionsError: null });
        if (get().currentSessionId === null && sessions.length > 0) {
          get().setCurrentSession(sessions[0].id);
        }
      } catch (err) {
        if (seq !== loadSeq) return;
        const code = err instanceof ApiError ? err.code : "CLIENT_NETWORK_ERROR";
        set({ sessions: null, sessionsError: code });
      } finally {
        if (seq === loadSeq) set({ sessionsLoading: false });
      }
    },

    setCurrentSession: (id) => {
      if (id === get().currentSessionId) return;
      cancelProposalBatch();
      msgSeq++;
      abortCurrentStream?.();
      abortCurrentStream = null;
      currentStreamMsgId = null;
      lastSentText = null;
      resetBranchAlignment();
      branchRefreshPending = false;
      set({
        currentSessionId: id,
        messages: [],
        messagesLoading: false,
        leafId: null,
        activeLeafId: null,
        branchPoints: [],
        previewLeafId: null,
        previewContinuable: false,
        continuingFromLeafId: null,
        streaming: false,
        streamError: null,
        statusNote: null,
        disconnected: false,
        focusContext: null,
        proposals: [],
        streamTools: [],
        lastToolDetails: null,
        contextUsage: null,
        usage: null,
        speed: null,
      });
      if (id !== null) void get().loadMessages(id);
    },

    newSession: () => {
      loadSeq++;
      get().setCurrentSession(null);
    },

    clearSessions: () => {
      cancelProposalBatch();
      loadSeq++;
      msgSeq++;
      abortCurrentStream?.();
      abortCurrentStream = null;
      currentStreamMsgId = null;
      lastSentText = null;
      resetBranchAlignment();
      branchRefreshPending = false;
      set({
        sessions: null,
        sessionsLoading: false,
        sessionsError: null,
        currentSessionId: null,
        messages: [],
        messagesLoading: false,
        leafId: null,
        activeLeafId: null,
        branchPoints: [],
        previewLeafId: null,
        previewContinuable: false,
        continuingFromLeafId: null,
        streaming: false,
        streamError: null,
        statusNote: null,
        disconnected: false,
        focusContext: null,
        proposals: [],
        streamTools: [],
        lastToolDetails: null,
        contextUsage: null,
        usage: null,
        speed: null,
      });
    },

    deleteSession: async (sessionId) => {
      try {
        await deleteChatSession(sessionId);
      } catch (err) {
        const code = err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR;
        const message = err instanceof Error ? err.message : "网络请求失败";
        if (code === "SESSION_NOT_FOUND") {
          useUiStore.getState().showToast("会话不存在，已刷新列表", "error");
          await get().loadSessions();
          return;
        }
        if (code === "SESSION_BUSY") {
          useUiStore.getState().showToast("该会话正在生成中，请稍后再删", "error");
        } else {
          useUiStore.getState().showError(code, message);
        }
        throw err instanceof Error ? err : new Error(message);
      }
      set((s) => ({
        sessions: s.sessions === null ? null : s.sessions.filter((x) => x.id !== sessionId),
      }));
      if (get().currentSessionId === sessionId) get().newSession();
      useUiStore.getState().showToast("会话已删除");
    },

    loadMessages: async (sessionId, leaf) => {
      const seq = ++msgSeq;
      set({ messagesLoading: true });
      try {
        const res =
          leaf === undefined
            ? await getSessionMessages(sessionId)
            : await getSessionMessages(sessionId, leaf);
        if (seq !== msgSeq) return;
        resetBranchAlignment();
        const messages: ChatMessageView[] = res.messages.map((m) => ({
          ...m,
          sessionId: res.sessionId,
        }));
        const usage = parseChatUsage(res.usage);
        const contextUsage = parseContextUsage(res.contextUsage);
        const leafId = res.leafId ?? null;
        const activeLeafId = res.activeLeafId ?? null;
        const branchPoints = res.branchPoints ?? [];
        const previewLeafId =
          leafId !== null && activeLeafId !== null && leafId !== activeLeafId ? leafId : null;
        branchRefreshPending = false;
        set({
          messages,
          contextUsage,
          usage,
          speed: null,
          leafId,
          activeLeafId,
          branchPoints,
          previewLeafId,
          previewContinuable: leaf === undefined ? false : get().previewContinuable,
          continuingFromLeafId: null,
        });
      } catch (err) {
        if (seq !== msgSeq) return;
        if (leaf !== undefined) {
          const code = err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR;
          const message = err instanceof Error ? err.message : "预览旧分支失败";
          set({ streamError: describeStreamError(code, message) });
          return;
        }
        set({
          messages: [],
          usage: null,
          speed: null,
          branchPoints: [],
          leafId: null,
          activeLeafId: null,
          previewLeafId: null,
          previewContinuable: false,
          continuingFromLeafId: null,
        });
      } finally {
        if (seq === msgSeq) set({ messagesLoading: false });
      }
    },

    openBranchPreview: (leafId, continuable) => {
      const sessionId = get().currentSessionId;
      if (sessionId === null || get().streaming || get().messagesLoading) return;
      set({ previewContinuable: continuable });
      void get().loadMessages(sessionId, leafId);
    },

    closeBranchPreview: () => {
      const sessionId = get().currentSessionId;
      if (sessionId === null || get().previewLeafId === null) return;
      set({ previewContinuable: false });
      void get().loadMessages(sessionId);
    },

    continueFromPreview: () => {
      const previewLeafId = get().previewLeafId;
      if (previewLeafId === null || get().streaming || get().messagesLoading || !get().previewContinuable) return;
      set({ continuingFromLeafId: previewLeafId });
    },

    cancelBranchContinue: () => {
      const sessionId = get().currentSessionId;
      if (sessionId === null || get().continuingFromLeafId === null) return;
      set({ continuingFromLeafId: null });
      void get().loadMessages(sessionId);
    },

    refreshBranches: async () => {
      const sessionId = get().currentSessionId;
      if (sessionId === null) return;
      const seq = msgSeq;
      try {
        const res = await getSessionBranches(sessionId);
        if (seq !== msgSeq || get().currentSessionId !== sessionId || get().previewLeafId !== null) {
          return;
        }
        set({
          leafId: res.leafId ?? null,
          activeLeafId: res.activeLeafId ?? null,
          branchPoints: applyBranchAlignment(res.branchPoints ?? []),
        });
      } catch {
      }
    },

    streaming: false,
    streamError: null,
    setStreamError: (err) => set({ streamError: err }),
    statusNote: null,

    focusContext: null,
    setFocusContext: (ctx) => set({ focusContext: ctx }),
    clearFocusContext: () => set({ focusContext: null }),
    contextUsage: null,
    usage: null,
    speed: null,
    focusInputSeq: 0,
    requestFocusInput: () => set((s) => ({ focusInputSeq: s.focusInputSeq + 1 })),

    disconnected: false,
    setDisconnected: (v) => set({ disconnected: v }),

    proposals: [],
    proposalBatchRunning: false,
    streamTools: [],
    lastToolDetails: null,

    sendMessage: (text, sentContext) => {
      const {
        streaming,
        messagesLoading,
        currentSessionId,
        focusContext,
        messages,
        previewLeafId,
        continuingFromLeafId,
      } = get();
      const trimmed = text.trim();
      if (!trimmed || streaming || messagesLoading) return;
      if (previewLeafId !== null && continuingFromLeafId === null) return;
      abortCurrentStream?.();
      abortCurrentStream = null;
      cancelProposalBatch();

      const branchFrom = continuingFromLeafId;
      const snapshot = messages;
      const now = new Date().toISOString();
      const sessionId = currentSessionId ?? "";
      const userId = `local-${++clientMsgSeq}`;
      const streamMsgId = `local-${++clientMsgSeq}`;
      currentStreamMsgId = streamMsgId;
      lastSentText = trimmed;
      set((s) => ({
        messages: [
          ...s.messages,
          {
            id: userId,
            sessionId,
            role: "user",
            content: trimmed,
            createdAt: now,
          },
          { id: streamMsgId, sessionId, role: "assistant", content: "", createdAt: now },
        ],
        streaming: true,
        streamError: null,
        statusNote: null,
        disconnected: false,
        proposals: [],
        streamTools: [],
      }));

      const context = sentContext ?? focusContext ?? null;
      const body: SendChatMessageBody = { message: trimmed };
      if (currentSessionId) body.session_id = currentSessionId;
      if (context) body.context = context;
      if (branchFrom !== null) {
        body.branch_from = branchFrom;
        pendingBranchAlign = { kind: "branch_from", localId: userId, leafId: branchFrom };
        branchRefreshPending = true;
      }

      startChatStream({
        streamMsgId,
        body,
        onHttpError:
          branchFrom === null
            ? undefined
            : () => {
                set({ messages: snapshot });
                pendingBranchAlign = null;
                branchRefreshPending = false;
              },
      });
    },

    regenerateLast: () => {
      const { streaming, messagesLoading, messages, currentSessionId, previewLeafId } = get();
      if (streaming || messagesLoading || currentSessionId === null || previewLeafId !== null) return;
      let index = messages.length - 1;
      while (index >= 0 && messages[index]?.role !== "assistant") index -= 1;
      if (index < 0) return;
      let userIndex = index - 1;
      while (userIndex >= 0 && messages[userIndex]?.role !== "user") userIndex -= 1;
      const alignUserId = userIndex >= 0 ? messages[userIndex].id : null;
      abortCurrentStream?.();
      abortCurrentStream = null;
      cancelProposalBatch();
      const snapshot = messages;
      const streamMsgId = `local-${++clientMsgSeq}`;
      currentStreamMsgId = streamMsgId;
      const now = new Date().toISOString();
      set({
        messages: [
          ...messages.slice(0, index),
          { id: streamMsgId, sessionId: currentSessionId, role: "assistant", content: "", createdAt: now },
        ],
        streaming: true,
        streamError: null,
        statusNote: null,
        disconnected: false,
        proposals: [],
        streamTools: [],
      });
      if (alignUserId !== null) {
        pendingBranchAlign = { kind: "last", localId: alignUserId };
        branchRefreshPending = true;
      }
      startChatStream({
        streamMsgId,
        body: { message: "", session_id: currentSessionId, branch: "regenerate" },
        onHttpError: () => {
          set({ messages: snapshot });
          pendingBranchAlign = null;
          branchRefreshPending = false;
        },
      });
    },

    editLastUser: (text) => {
      const { streaming, messagesLoading, messages, currentSessionId, previewLeafId } = get();
      const trimmed = text.trim();
      if (
        trimmed === "" ||
        streaming ||
        messagesLoading ||
        currentSessionId === null ||
        previewLeafId !== null
      ) {
        return;
      }
      let index = messages.length - 1;
      while (index >= 0 && messages[index]?.role !== "user") index -= 1;
      if (index < 0) return;
      if (messages[index]?.content?.trim() === trimmed) return;
      abortCurrentStream?.();
      abortCurrentStream = null;
      cancelProposalBatch();
      const snapshot = messages;
      const streamMsgId = `local-${++clientMsgSeq}`;
      const userId = `local-${++clientMsgSeq}`;
      currentStreamMsgId = streamMsgId;
      lastSentText = trimmed;
      pendingBranchAlign = { kind: "last", localId: userId };
      branchRefreshPending = true;
      const now = new Date().toISOString();
      set({
        messages: [
          ...messages.slice(0, index),
          { id: userId, sessionId: currentSessionId, role: "user", content: trimmed, createdAt: now },
          { id: streamMsgId, sessionId: currentSessionId, role: "assistant", content: "", createdAt: now },
        ],
        streaming: true,
        streamError: null,
        statusNote: null,
        disconnected: false,
        proposals: [],
        streamTools: [],
      });
      startChatStream({
        streamMsgId,
        body: { message: trimmed, session_id: currentSessionId, branch: "edit" },
        onHttpError: () => {
          set({ messages: snapshot });
          pendingBranchAlign = null;
          branchRefreshPending = false;
        },
      });
    },

    resendLast: () => {
      const { messages, streaming } = get();
      if (streaming || !lastSentText) return;
      let next = messages;
      const last = next[next.length - 1];
      if (last?.role === "assistant") next = next.slice(0, -1);
      const lastUser = next[next.length - 1];
      if (lastUser?.role === "user" && lastUser.content === lastSentText) next = next.slice(0, -1);
      set({ messages: next });
      get().sendMessage(lastSentText);
    },

    stopStreaming: () => {
      if (currentStreamMsgId !== null) {
        patchStreamMessage(currentStreamMsgId, (m) =>
          m.thinkingStreaming === true ? { ...m, thinkingStreaming: false } : m,
        );
      }
      abortCurrentStream?.();
      abortCurrentStream = null;
      currentStreamMsgId = null;
      cancelProposalBatch();
      set({ streaming: false, statusNote: "已停止生成", proposals: [], streamTools: [] });
      if (branchRefreshPending) {
        branchRefreshPending = false;
        void get().refreshBranches();
      }
    },

    confirmProposal: async (proposalId) => {
      const outcome = await runProposalAction(proposalId, confirmProposalApi, "confirmed");
      if (outcome.status === "confirmed") useUiStore.getState().notifyDataChanged();
      else if (outcome.status === "error") {
        useUiStore.getState().showToast(outcome.message ?? "", "error");
      }
    },
    rejectProposal: async (proposalId) => {
      const outcome = await runProposalAction(proposalId, rejectProposalApi, "rejected");
      if (outcome.status === "error") {
        useUiStore.getState().showToast(outcome.message ?? "", "error");
      }
    },
    confirmAllProposals: () => runProposalBatch(confirmProposalApi, "confirmed"),
    rejectAllProposals: () => runProposalBatch(rejectProposalApi, "rejected"),
  };
});

let prevProjectId: string | null = useProjectStore.getState().config?.id ?? null;
useProjectStore.subscribe((state) => {
  const projectId = state.config?.id ?? null;
  if (projectId === prevProjectId) return;
  prevProjectId = projectId;
  useChatStore.getState().clearSessions();
  if (projectId !== null) {
    void useChatStore.getState().loadSessions();
  }
});
