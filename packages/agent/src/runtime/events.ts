import type { AgentSessionEvent, ContextUsage } from "@earendil-works/pi-coding-agent";
import { PROPOSAL_TOOLS, TOOL_DETAILS_TO_CLIENT, type ChatUsage } from "@whispering233/ai-editor-shared";
import { getThinkingPreview, projectMessageForWire, type WireMessage } from "./message-projection.js";
import type { SpeedMeter } from "./speed.js";

export interface SseFrame {
  event: string;
  data: Record<string, unknown>;
}

export interface SseProjectionOptions {
  getContextUsage?: () => ContextUsage | undefined;
  getSessionUsage?: () => ChatUsage | undefined;
  speedMeter?: SpeedMeter;
}

type MessageUpdateEvent = Extract<AgentSessionEvent, { type: "message_update" }>;
type AssistantMessageEventOf = MessageUpdateEvent["assistantMessageEvent"];

const DETAILS_TO_CLIENT_TOOL_NAME_SET: ReadonlySet<string> = new Set<string>([
  ...PROPOSAL_TOOLS,
  ...TOOL_DETAILS_TO_CLIENT,
]);

const DROPPED_EVENT_TYPES: ReadonlySet<string> = new Set<string>([
  "entry_appended",
  "queue_update",
  "session_info_changed",
  "thinking_level_changed",
  "agent_settled",
  "summarization_retry_scheduled",
  "summarization_retry_attempt_start",
  "summarization_retry_finished",
  "bash_execution_update",
]);

export function createSessionFrame(sessionId: string): SseFrame {
  return { event: "session", data: { session_id: sessionId } };
}

export function createPingFrame(): SseFrame {
  return { event: "ping", data: {} };
}

export function contextUsageField(options: SseProjectionOptions): Record<string, unknown> {
  const usage = options.getContextUsage?.();
  if (usage === undefined) return {};
  return {
    contextUsage: { percent: usage.percent, tokens: usage.tokens, contextWindow: usage.contextWindow },
  };
}

function usageField(options: SseProjectionOptions): Record<string, unknown> {
  const usage = options.getSessionUsage?.();
  return usage === undefined ? {} : { usage };
}

function toolCallMetadata(event: MessageUpdateEvent): { id: string; toolName: string } | null {
  const assistantEvent = event.assistantMessageEvent as {
    type: string;
    contentIndex?: unknown;
    partial?: { content?: unknown };
  };
  if (assistantEvent.type !== "toolcall_start" && assistantEvent.type !== "toolcall_delta") return null;
  const content = assistantEvent.partial?.content;
  const contentIndex = assistantEvent.contentIndex;
  if (!Array.isArray(content) || typeof contentIndex !== "number") return null;
  const block = content[contentIndex] as { type?: unknown; id?: unknown; name?: unknown } | undefined;
  if (block === undefined || block.type !== "toolCall") return null;
  const id = typeof block.id === "string" ? block.id : null;
  const toolName = typeof block.name === "string" ? block.name : null;
  return id !== null && toolName !== null ? { id, toolName } : null;
}

function projectAssistantMessageEvent(event: AssistantMessageEventOf): Record<string, unknown> {
  if (event.type === "done") return { type: "done", reason: event.reason };
  if (event.type === "error") return { type: "error", reason: event.reason };

  // SAFETY: pi 的 assistant 消息事件是纯 JSON 可序列化对象（own 可枚举键即线协议字段），
  // 故 spread 出的 `rest` 可直接下发（TS 无法校验这一点）。
  const { partial: _partial, ...rest } = event as unknown as Record<string, unknown> & { partial?: unknown };
  void _partial;
  if (event.type === "thinking_end" && typeof rest.content === "string") {
    return { ...rest, content: getThinkingPreview(rest.content), contentLength: rest.content.length };
  }
  const metadata = toolCallMetadata({ assistantMessageEvent: event } as MessageUpdateEvent);
  return metadata === null ? rest : { ...rest, ...metadata };
}

function lastAssistantFailure(messages: readonly unknown[]): Record<string, unknown> {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index] as { role?: unknown; stopReason?: unknown; errorMessage?: unknown } | undefined;
    if (message === undefined || message.role !== "assistant") continue;
    const stopReason = typeof message.stopReason === "string" ? message.stopReason : undefined;
    if (stopReason !== "error" && stopReason !== "aborted") return {};
    return {
      stopReason,
      ...(typeof message.errorMessage === "string" ? { errorMessage: message.errorMessage } : {}),
    };
  }
  return {};
}

function messageField(message: unknown): Record<string, unknown> | null {
  const projected: WireMessage | null = projectMessageForWire(message);
  return projected === null ? null : { message: projected };
}

export function toSseFrame(event: AgentSessionEvent, options: SseProjectionOptions = {}): SseFrame | null {
  const speed = options.speedMeter?.onEvent(event) ?? null;
  const type = (event as { type: string }).type;
  if (DROPPED_EVENT_TYPES.has(type)) return null;

  switch (type) {
    case "agent_start":
    case "turn_start":
      return { event: type, data: {} };

    case "message_start":
    case "message_end": {
      const message = (event as { message: unknown }).message;
      const data = messageField(message);
      if (data === null) return null;
      if (type !== "message_end" || speed === null || (message as { role?: unknown }).role !== "assistant") {
        return { event: type, data };
      }
      return { event: type, data: { ...data, speed } };
    }

    case "message_update": {
      const update = event as MessageUpdateEvent;
      const role = (update.message as { role?: unknown } | undefined)?.role;
      if (role !== "assistant") return null;
      return {
        event: "message_update",
        data: { assistantMessageEvent: projectAssistantMessageEvent(update.assistantMessageEvent) },
      };
    }

    case "tool_execution_start":
    case "tool_execution_update": {
      const execution = event as { toolCallId: string; toolName: string; args?: unknown; partialResult?: unknown };
      return {
        event: type,
        data: {
          toolCallId: execution.toolCallId,
          toolName: execution.toolName,
          ...(type === "tool_execution_start"
            ? { args: execution.args }
            : { partialResult: execution.partialResult }),
        },
      };
    }

    case "tool_execution_end": {
      const execution = event as { toolCallId: string; toolName: string; result: unknown; isError: boolean };
      return {
        event: "tool_execution_end",
        data: {
          toolCallId: execution.toolCallId,
          toolName: execution.toolName,
          result: projectToolResult(execution.toolName, execution.result),
          isError: execution.isError,
        },
      };
    }

    case "turn_end": {
      const turn = event as { toolResults: readonly unknown[] };
      return {
        event: "turn_end",
        data: {
          toolResults: turn.toolResults
            .map((result) => projectMessageForWire(result))
            .filter((result): result is WireMessage => result !== null),
          ...contextUsageField(options),
          ...usageField(options),
        },
      };
    }

    case "compaction_start": {
      const compaction = event as { reason: string };
      return { event: "compaction_start", data: { reason: compaction.reason } };
    }

    case "compaction_end": {
      const compaction = event as {
        reason: string;
        result: unknown;
        aborted: boolean;
        willRetry: boolean;
        errorMessage?: string;
      };
      return {
        event: "compaction_end",
        data: {
          reason: compaction.reason,
          ...(compaction.result === undefined ? {} : { result: compaction.result }),
          aborted: compaction.aborted,
          willRetry: compaction.willRetry,
          ...(compaction.errorMessage === undefined ? {} : { errorMessage: compaction.errorMessage }),
        },
      };
    }

    case "auto_retry_start": {
      const retry = event as { attempt: number; maxAttempts: number; delayMs: number; errorMessage: string };
      return {
        event: "auto_retry_start",
        data: {
          attempt: retry.attempt,
          maxAttempts: retry.maxAttempts,
          delayMs: retry.delayMs,
          errorMessage: retry.errorMessage,
        },
      };
    }

    case "auto_retry_end": {
      const retry = event as { success: boolean; attempt: number; finalError?: string };
      return {
        event: "auto_retry_end",
        data: {
          success: retry.success,
          attempt: retry.attempt,
          ...(retry.finalError === undefined ? {} : { finalError: retry.finalError }),
        },
      };
    }

    case "agent_end": {
      const end = event as { messages: readonly unknown[] };
      return {
        event: "agent_end",
        data: { ...lastAssistantFailure(end.messages), ...contextUsageField(options), ...usageField(options) },
      };
    }

    default:
      return null;
  }
}

function projectToolResult(toolName: string, result: unknown): Record<string, unknown> {
  const record = (typeof result === "object" && result !== null ? result : {}) as Record<string, unknown>;
  const content = record.content ?? [];
  if (!DETAILS_TO_CLIENT_TOOL_NAME_SET.has(toolName)) return { content };
  return record.details === undefined ? { content } : { content, details: record.details };
}
