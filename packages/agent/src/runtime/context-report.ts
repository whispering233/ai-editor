import { getCurrentSystemMessage, getCurrentTools, type Tool } from "@earendil-works/pi-ai";
import {
  buildSessionProjection,
  getLastAssistantUsage,
  type SessionEntry,
  type SessionInfo,
} from "@earendil-works/pi-coding-agent";
import {
  CONTEXT_REPORT_MAX_TURNS,
  CONTEXT_REPORT_PREVIEW_CHARS,
  CONTEXT_REPORT_TEXT_MAX_CHARS,
  TOOL_FAMILY_LABELS,
  TOOL_FAMILIES,
  toolFamilyOf,
  type ContextReport,
  type ContextReportTurn,
  type ContextSessionType,
  type ContextTextQuery,
  type ContextTextRes,
  type ToolFamily,
} from "@whispering233/ai-editor-shared";
import { promptTokensOf } from "./usage.js";

interface ContextMessage {
  role: string;
  content?: unknown;
  usage?: unknown;
  toolName?: string;
}

const BUCKETS = ["user", "assistant", "toolResult", "thinking", "other"] as const;
type Bucket = (typeof BUCKETS)[number];

const SECTION_LABELS: Record<string, string> = {
  preamble: "内核提示词",
  project_context: "项目规则（AGENTS.md）",
  cwd: "工作目录",
  addendum: "追加说明",
  tools: "工具清单",
  rules: "规则",
  docs: "pi 文档",
  skills: "技能清单",
  content: "提示词正文",
};

interface Measurement {
  chars: number;
  images: number;
  buckets: Record<Bucket, number>;
}

function measureMessage(message: ContextMessage): Measurement {
  const buckets: Record<Bucket, number> = { user: 0, assistant: 0, toolResult: 0, thinking: 0, other: 0 };
  const role = message.role;
  const bucketOf = (): Bucket =>
    role === "user" ? "user" : role === "assistant" ? "assistant" : role === "toolResult" ? "toolResult" : "other";
  const add = (bucket: Bucket, chars: number): void => {
    buckets[bucket] += chars;
  };

  let images = 0;
  const content = message.content;
  if (typeof content === "string") {
    add(bucketOf(), content.length);
  } else if (Array.isArray(content)) {
    for (const raw of content as unknown[]) {
      const part = raw as { type?: string; text?: string; thinking?: string; arguments?: unknown; data?: string };
      if (part.type === "text") add(bucketOf(), (part.text ?? "").length);
      else if (part.type === "thinking") add("thinking", (part.thinking ?? "").length);
      else if (part.type === "toolCall") add("assistant", JSON.stringify(part.arguments ?? {}).length);
      else if (part.type === "image") images += 1;
    }
  }

  const chars = BUCKETS.reduce((sum, bucket) => sum + buckets[bucket], 0);
  return { chars, images, buckets };
}

function messageText(message: ContextMessage): string {
  const content = message.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return (content as unknown[])
    .map((raw) => {
      const part = raw as { type?: string; text?: string; thinking?: string; data?: string; mimeType?: string };
      if (part.type === "text") return part.text ?? "";
      if (part.type === "thinking") return `[思考]\n${part.thinking ?? ""}`;
      if (part.type === "image") return `[图片 ${part.mimeType ?? ""}]`;
      return "";
    })
    .filter((text) => text !== "")
    .join("\n");
}

function messageDump(message: ContextMessage): string {
  const role = message.role;
  const content = message.content;
  const lines: string[] = [];
  if (typeof content === "string") {
    lines.push(content);
  } else if (Array.isArray(content)) {
    for (const raw of content as unknown[]) {
      const part = raw as {
        type?: string;
        text?: string;
        thinking?: string;
        name?: string;
        arguments?: unknown;
        data?: string;
        mimeType?: string;
      };
      if (part.type === "text") lines.push(part.text ?? "");
      else if (part.type === "thinking") lines.push(`[思考]\n${part.thinking ?? ""}`);
      else if (part.type === "toolCall") lines.push(`[调用 ${part.name ?? ""}] ${JSON.stringify(part.arguments ?? {})}`);
      else if (part.type === "image") lines.push(`[图片 ${part.mimeType ?? ""}]`);
    }
  }
  const label =
    role === "toolResult" ? `工具结果：${(message as { toolName?: string }).toolName ?? ""}` : role;
  return `[${label}]\n${lines.join("\n")}`;
}

function preview(text: string): string {
  return text.length > CONTEXT_REPORT_PREVIEW_CHARS
    ? `${text.slice(0, CONTEXT_REPORT_PREVIEW_CHARS)}…`
    : text;
}

function truncateText(text: string): { text: string; chars: number; truncated: boolean } {
  const chars = text.length;
  return chars > CONTEXT_REPORT_TEXT_MAX_CHARS
    ? { text: text.slice(0, CONTEXT_REPORT_TEXT_MAX_CHARS), chars, truncated: true }
    : { text, chars, truncated: false };
}

type MutableTurn = ContextReportTurn;

export interface ContextReportInput {
  type: ContextSessionType;
  info: SessionInfo;
  entries: readonly SessionEntry[];
}

export function buildContextReport({ type, info, entries }: ContextReportInput): ContextReport {
  const projection = buildSessionProjection([...entries]);
  const systemMessage = getCurrentSystemMessage(projection.messages);
  const tools = getCurrentTools(projection.messages);

  const systemSections = systemMessage === undefined ? [] : sectionList(systemMessage);
  const systemChars = systemSections.reduce((sum, section) => sum + section.chars, 0);

  const toolItems = tools.map((tool) => measureTool(tool));
  const toolChars = toolItems.reduce((sum, tool) => sum + tool.chars, 0);

  const turns: MutableTurn[] = [];
  const leading = { chars: 0, messages: 0 };
  let images = 0;
  let messageCount = 0;
  let current: MutableTurn | null = null;

  for (const projected of projection.entries) {
    for (const message of projected.messages) {
      const role = message.role;
      if (role === "system") continue;
      const measured = measureMessage(message);
      images += measured.images;
      messageCount += 1;
      if (role === "user") {
        current = {
          entryId: projected.sourceEntry.id,
          index: turns.length + 1,
          chars: 0,
          messages: 0,
          images: 0,
          user: 0,
          assistant: 0,
          toolResult: 0,
          thinking: 0,
          other: 0,
          toolNames: [],
          preview: preview(messageText(message)),
        };
        turns.push(current);
      }
      if (current === null) {
        leading.chars += measured.chars;
        leading.messages += 1;
        continue;
      }
      current.chars += measured.chars;
      current.messages += 1;
      current.images += measured.images;
      for (const bucket of BUCKETS) current[bucket] += measured.buckets[bucket];
      for (const name of toolCallNames(message)) {
        if (!current.toolNames.includes(name)) current.toolNames.push(name);
      }
    }
  }

  const compactions = entries
    .filter((entry) => entry.type === "compaction")
    .map((entry) => {
      const compaction = entry as { id: string; summary: string; tokensBefore: number };
      return {
        entryId: compaction.id,
        tokensBefore: compaction.tokensBefore,
        summaryChars: (compaction.summary ?? "").length,
      };
    });

  const turnChars = turns.reduce((sum, turn) => sum + turn.chars, 0);
  const keptTurns = turns.slice(Math.max(0, turns.length - CONTEXT_REPORT_MAX_TURNS));

  return {
    session: {
      id: info.id,
      type,
      ...(info.name === undefined ? {} : { name: info.name }),
      model: projection.model === null ? null : `${projection.model.provider}/${projection.model.modelId}`,
      thinkingLevel: projection.thinkingLevel,
      createdAt: info.created.toISOString(),
      updatedAt: info.modified.toISOString(),
      entries: entries.length,
    },
    totals: {
      chars: systemChars + toolChars + leading.chars + turnChars,
      images,
      turns: turns.length,
      messages: messageCount,
      leading,
    },
    ...(lastRequestOf(projection) === undefined ? {} : { lastRequest: lastRequestOf(projection)! }),
    compactions,
    system: { available: systemMessage !== undefined, chars: systemChars, sections: systemSections },
    tools: { chars: toolChars, families: familySummary(toolItems), items: toolItems },
    turns: keptTurns,
    turnsOmitted: turns.length - keptTurns.length,
  };
}

function sectionList(systemMessage: {
  content: unknown;
  sections?: Record<string, string | null>;
}): Array<{ name: string; label: string; chars: number; preview: string }> {
  const sections: Array<{ name: string; label: string; chars: number; preview: string }> = [];
  const push = (name: string, text: string): void => {
    sections.push({
      name,
      label: SECTION_LABELS[name] ?? name,
      chars: text.length,
      preview: preview(text),
    });
  };
  const content = systemMessage.content;
  if (typeof content === "string" && content !== "") push("content", content);
  for (const [name, value] of Object.entries(systemMessage.sections ?? {})) {
    if (typeof value === "string") push(name, value);
  }
  return sections;
}

function measureTool(tool: Tool): ContextReport["tools"]["items"][number] {
  const descriptionChars = (tool.description ?? "").length;
  const paramsChars = JSON.stringify(tool.parameters ?? {}).length;
  return {
    name: tool.name,
    family: toolFamilyOf(tool.name),
    chars: tool.name.length + descriptionChars + paramsChars,
    descriptionChars,
    paramsChars,
    preview: preview(tool.description ?? ""),
  };
}

function familySummary(
  items: ContextReport["tools"]["items"],
): ContextReport["tools"]["families"] {
  const totals = new Map<ToolFamily, { count: number; chars: number }>();
  for (const item of items) {
    const current = totals.get(item.family) ?? { count: 0, chars: 0 };
    totals.set(item.family, { count: current.count + 1, chars: current.chars + item.chars });
  }
  return TOOL_FAMILIES.filter((family) => totals.has(family))
    .map((family) => ({
      family,
      label: TOOL_FAMILY_LABELS[family],
      count: totals.get(family)!.count,
      chars: totals.get(family)!.chars,
    }))
    .sort((a, b) => b.chars - a.chars || (a.family < b.family ? -1 : a.family > b.family ? 1 : 0));
}

function toolCallNames(message: ContextMessage): string[] {
  const content = message.content;
  if (!Array.isArray(content)) return [];
  return (content as unknown[])
    .map((raw) => raw as { type?: string; name?: string })
    .filter((part) => part.type === "toolCall" && typeof part.name === "string")
    .map((part) => part.name as string);
}

function lastRequestOf(projection: ReturnType<typeof buildSessionProjection>): ContextReport["lastRequest"] {
  const usage = getLastAssistantUsage(projection.entries.map((entry) => entry.sourceEntry));
  if (usage === undefined) return undefined;
  const index = projection.messages.findIndex((message) => (message as { usage?: unknown }).usage === usage);
  if (index < 0) return undefined;
  const trailingMessages = projection.messages
    .slice(index + 1)
    .filter((message) => (message as ContextMessage).role !== "system").length;
  return {
    tokens: promptTokensOf(usage),
    input: usage.input,
    cacheRead: usage.cacheRead,
    cacheWrite: usage.cacheWrite,
    trailingMessages,
  };
}

export function renderContextText(entries: readonly SessionEntry[], query: ContextTextQuery): ContextTextRes | null {
  const projection = buildSessionProjection([...entries]);
  const dump = (text: string): ContextTextRes => ({ kind: query.kind, ...truncateText(text) });

  if (query.kind === "section") {
    const systemMessage = getCurrentSystemMessage(projection.messages) as
      | { content: unknown; sections?: Record<string, string | null> }
      | undefined;
    if (systemMessage === undefined || query.name === undefined) return null;
    const section = sectionList(systemMessage).find((item) => item.name === query.name);
    if (section === undefined) return null;
    const content = systemMessage.content;
    if (query.name === "content" && typeof content === "string") return dump(content);
    const value = systemMessage.sections?.[query.name];
    return typeof value === "string" ? dump(value) : null;
  }

  if (query.kind === "tool") {
    if (query.name === undefined) return null;
    const tool = getCurrentTools(projection.messages).find((item) => item.name === query.name);
    if (tool === undefined) return null;
    return dump(`${tool.description ?? ""}\n\n${JSON.stringify(tool.parameters ?? {})}`);
  }

  if (query.kind === "turn") {
    if (query.key === undefined) return null;
    const startIndex = projection.entries.findIndex(
      (projected) =>
        projected.sourceEntry.id === query.key &&
        (projected.messages as ContextMessage[]).some((message) => message.role === "user"),
    );
    if (startIndex < 0) return null;
    const chunks: string[] = [];
    for (let index = startIndex; index < projection.entries.length; index += 1) {
      const projected = projection.entries[index]!;
      for (const message of projected.messages) {
        const role = message.role;
        if (role === "system") continue;
        if (index > startIndex && role === "user") return dump(chunks.join("\n\n"));
        chunks.push(messageDump(message));
      }
    }
    return dump(chunks.join("\n\n"));
  }

  const compaction = entries.find((entry) => entry.id === query.key && entry.type === "compaction") as
    | { summary?: string }
    | undefined;
  if (compaction === undefined || typeof compaction.summary !== "string") return null;
  return dump(compaction.summary);
}
