// pi 运行时：会话上下文组成报告（调试页「会话上下文」的唯一实现点）
//
// 设计 = docs/design/20-context.md §2.2；契约 = docs/api/160-api-context.md。
//
// **数据源零复刻**：报告完全建立在 pi 的会话投影上——`buildSessionProjection`（压缩感知重放）
// 给出「这次会话现在真正带着什么」，`getCurrentSystemMessage` / `getCurrentTools` 从同一条
// system 消息里解析出**解析后**的段与工具声明（后者含所有 section 补丁与工具增删）。
// **不要**在这里重建装配（拼内核 + AGENTS + 工具注册表）：那是第二事实源，漂移时给出的是
// 「看起来精确的错数」。
//
// **数字口径**（与文档逐条对应，改这里要同步改 §2.2）：
// - 只有字符数，没有 token 估算（pi 的 `estimateTokens` 是 `ceil(chars/4)`，中文系统性低估）；
// - token 只有一处 = 最近一次真实请求的 `input + cacheRead + cacheWrite`（`promptTokensOf`）；
// - 图片计张数、不计字符（本报告口径，不是 pi 行为）；
// - 基底 = **当前上下文（压缩后）**：被压缩剔除的条目不在合计里；
// - 桶穷尽：user / assistant（含 toolCall 参数）/ toolResult / thinking / 其它，
//   首个 user 消息之前的投影消息进 `leading`，保证「三层字符和 = 前缀 + Σ 各轮」。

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

/**
 * 投影消息的结构化视图：只钉本报告真正读的两个字段。
 * （pi 的 `AgentMessage` 类型来自 `@earendil-works/pi-agent-core`，本包不直接依赖它；
 * 多角色消息（custom / 分支摘要 / 压缩摘要）本来也只能按结构读。）
 */
interface ContextMessage {
  role: string;
  content?: unknown;
  usage?: unknown;
  toolName?: string;
}

/** 每轮的分桶（顺序即展示顺序；`other` = custom / 分支摘要等） */
const BUCKETS = ["user", "assistant", "toolResult", "thinking", "other"] as const;
type Bucket = (typeof BUCKETS)[number];

/**
 * pi 的 system 段名 → 中文标签。**未知名原样回显段名**（不猜、不合并）：
 * 段名是 pi 的词汇（`preamble` / `project_context` / `cwd` / `addendum`，以及无 customPrompt 时的
 * `tools` / `rules` / `docs` / `skills`），这张表只做展示翻译，不参与判定。
 */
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

/** 字符口径的唯一定义处（见文件头） */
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

/** 消息的纯文本（预览 / 全文用；不含工具参数） */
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

/** 消息的完整文本（全文端点用：工具调用也落成文字行） */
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

interface MutableTurn extends ContextReportTurn {
  bucketOther: number;
}

/** 报告入参（`type` 只回显，不参与计算——目录由调用方按它解析） */
export interface ContextReportInput {
  type: ContextSessionType;
  info: SessionInfo;
  entries: readonly SessionEntry[];
}

/** 会话上下文组成报告（纯函数：不做 IO、不落库、不调 LLM） */
export function buildContextReport({ type, info, entries }: ContextReportInput): ContextReport {
  const projection = buildSessionProjection([...entries]);
  const systemMessage = getCurrentSystemMessage(projection.messages);
  const tools = getCurrentTools(projection.messages);

  const systemSections = systemMessage === undefined ? [] : sectionList(systemMessage, entries);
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
      if (role === "system") continue; // 段补丁不是上下文消息（解析后并入 system 层）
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
          bucketOther: 0,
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
    turns: keptTurns.map((turn) => {
      const { bucketOther: _bucketOther, ...rest } = turn;
      return rest;
    }),
    turnsOmitted: turns.length - keptTurns.length,
  };
}

/** system 段清单：段值为 null 的段不出现（null = 该段被后续补丁删除） */
function sectionList(
  systemMessage: { content: unknown; sections?: Record<string, string | null> },
  entries: readonly SessionEntry[],
): Array<{ name: string; label: string; chars: number; preview: string }> {
  const sections: Array<{ name: string; label: string; chars: number; preview: string }> = [];
  const push = (name: string, text: string): void => {
    sections.push({
      name,
      label: SECTION_LABELS[name] ?? name,
      chars: text.length,
      preview: preview(text),
    });
  };
  // 强制提示词形态（`content` 非空、无段）在投影里只剩正文
  const content = systemMessage.content;
  if (typeof content === "string" && content !== "") push("content", content);
  for (const [name, value] of Object.entries(systemMessage.sections ?? {})) {
    if (typeof value === "string") push(name, value);
  }
  if (sections.length === 0) {
    // 投影里没有段 ≠ 没有系统提示：旧格式压缩条目没存 `systemMessage` 时整段丢失，
    // 这里只按「投影为空」如实回报（`available` 由调用方判定），不再猜原始文件里有什么。
    void entries;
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

/** 家族汇总（只列实际出现的家族；按字符数降序，同值按家族名码元序） */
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

/**
 * 最近一次真实请求：usage 的判定归 pi（`getLastAssistantUsage`），再按**对象同一性**在投影里
 * 定位那条回复——定位不到说明它来自已被分支切换剔除的消息，整项省略（不给旧分支的数字）。
 */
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

/**
 * 按需全文（四种 kind）。
 * 未命中 → `null`（调用方转 404）；kind 与参数不匹配也算未命中。
 */
export function renderContextText(entries: readonly SessionEntry[], query: ContextTextQuery): ContextTextRes | null {
  const projection = buildSessionProjection([...entries]);
  const dump = (text: string): ContextTextRes => ({ kind: query.kind, ...truncateText(text) });

  if (query.kind === "section") {
    const systemMessage = getCurrentSystemMessage(projection.messages) as
      | { content: unknown; sections?: Record<string, string | null> }
      | undefined;
    if (systemMessage === undefined || query.name === undefined) return null;
    const section = sectionList(systemMessage, entries).find((item) => item.name === query.name);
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

  // summary：压缩摘要原文（按 entry id 定位；只在文件里，不在投影里也无所谓）
  const compaction = entries.find((entry) => entry.id === query.key && entry.type === "compaction") as
    | { summary?: string }
    | undefined;
  if (compaction === undefined || typeof compaction.summary !== "string") return null;
  return dump(compaction.summary);
}
