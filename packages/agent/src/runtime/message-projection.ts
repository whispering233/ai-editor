import type {
  AssistantMessage,
  TextContent,
  ThinkingContent,
  ToolResultMessage,
  UserMessage,
} from "@earendil-works/pi-ai";

export const THINKING_PREVIEW_MAX_CHARS = 240;

const THINKING_PREVIEW_RE = new RegExp(`^[^\\r\\n]{0,${THINKING_PREVIEW_MAX_CHARS}}`, "u");

export interface ThinkingPreviewProjection {
  preview: string;
  deferred: true;
  blockIndex: number;
  length: number;
}

export interface WireToolCall {
  id: string;
  name: string;
  arguments: unknown;
}

export interface WireMessage {
  role: "user" | "assistant" | "tool";
  content: string;
  thinking?: ThinkingPreviewProjection[];
  toolCalls?: WireToolCall[];
  toolCallId?: string;
  isError?: boolean;
  createdAt: string;
}

export function getThinkingPreview(thinking: string): string {
  return thinking.trimStart().match(THINKING_PREVIEW_RE)?.[0].trimEnd() ?? "";
}

export function projectThinkingBlock(block: ThinkingContent, blockIndex: number): ThinkingPreviewProjection {
  return {
    preview: getThinkingPreview(block.thinking),
    deferred: true,
    blockIndex,
    length: block.thinking.length,
  };
}

export function extractText(content: string | readonly (TextContent | { type: string; text?: string })[]): string {
  if (typeof content === "string") return content;
  return content
    .filter((block): block is TextContent => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("");
}

function toIso(timestamp: number | undefined): string {
  return new Date(typeof timestamp === "number" ? timestamp : Date.now()).toISOString();
}

export function projectUserMessage(message: UserMessage): WireMessage {
  return { role: "user", content: extractText(message.content), createdAt: toIso(message.timestamp) };
}

export function projectAssistantMessage(message: AssistantMessage): WireMessage {
  const thinking: ThinkingPreviewProjection[] = [];
  const toolCalls: WireToolCall[] = [];
  message.content.forEach((block, index) => {
    if (block.type === "thinking") {
      if (block.thinking.trim() === "") return;
      thinking.push(projectThinkingBlock(block, index));
      return;
    }
    if (block.type === "toolCall") {
      toolCalls.push({ id: block.id, name: block.name, arguments: block.arguments });
    }
  });
  return {
    role: "assistant",
    content: extractText(message.content),
    ...(thinking.length === 0 ? {} : { thinking }),
    ...(toolCalls.length === 0 ? {} : { toolCalls }),
    createdAt: toIso(message.timestamp),
  };
}

export function projectToolResultMessage(message: ToolResultMessage): WireMessage {
  return {
    role: "tool",
    content: extractText(message.content),
    toolCallId: message.toolCallId,
    isError: message.isError,
    createdAt: toIso(message.timestamp),
  };
}

export function projectMessageForWire(message: unknown): WireMessage | null {
  if (typeof message !== "object" || message === null) return null;
  const role = (message as { role?: unknown }).role;
  if (role === "user") return projectUserMessage(message as UserMessage);
  if (role === "assistant") return projectAssistantMessage(message as AssistantMessage);
  if (role === "toolResult") return projectToolResultMessage(message as ToolResultMessage);
  return null;
}
