// 上下文组成卡的展示派生（契约 = docs/ui/DESIGN.md `context-inspector`）
//
// 为什么单独成文件：三段占比条的宽度、本层占比、「推演 · MM-DD HH:mm」的派生名、字符数千分位、
// 工具行排序、工具/轮次全文的 JSON 美化都是**展示口径**，组件只消费它们（不手写百分比 /
// 不各写一份格式化 / 不在 JSX 里 parse JSON）——与 `lib/writing-goal.ts` 相同的分工。数字格式刻意不用 `toLocaleString`：它依赖运行环境的 ICU，Windows 与 CI 输出
// 可能不同（AGENTS.md「排序键必须平台无关」同一条理由）。
import type {
  ChatSessionSummary,
  ContextReport,
  ContextSessionType,
  ContextTextKind,
} from "@whispering233/ai-editor-shared";
import { CONTEXT_SESSION_TYPES } from "@whispering233/ai-editor-shared";

/** 空清单（每个会话类型一条空数组）：分组集从 shared 派生 ⇒ 新增会话类型不会漏建键 */
export function emptyContextSessions(): Record<ContextSessionType, ChatSessionSummary[]> {
  return Object.fromEntries(CONTEXT_SESSION_TYPES.map((type) => [type, [] as ChatSessionSummary[]])) as Record<
    ContextSessionType,
    ChatSessionSummary[]
  >;
}

/** 三层（系统提示 / 工具声明 / 历史消息）的展示段 */
export interface LayerShare {
  key: "system" | "tools" | "messages";
  label: string;
  chars: number;
  /** 占三层字符的整数百分比（三段之和恒 = 100；总量为 0 时全是 0） */
  percent: number;
}

/** 千分位（确定性实现：不用 `toLocaleString`，见文件头） */
export function formatChars(chars: number): string {
  const digits = String(Math.max(0, Math.trunc(chars)));
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * 三层占比：历史消息段 = `leading` + 各轮（即 `totals.chars - system - tools`），
 * 保证「三段之和 = 报告总量」，不会因为少算前缀而对不上。
 */
export function layerShares(report: ContextReport): LayerShare[] {
  const messages = Math.max(0, report.totals.chars - report.system.chars - report.tools.chars);
  const layers: Array<{ key: LayerShare["key"]; label: string; chars: number }> = [
    { key: "system", label: "系统提示", chars: report.system.chars },
    { key: "tools", label: "工具声明", chars: report.tools.chars },
    { key: "messages", label: "历史消息", chars: messages },
  ];
  const total = layers.reduce((sum, layer) => sum + layer.chars, 0);
  const shares = layers.map((layer) => ({
    ...layer,
    percent: total === 0 ? 0 : Math.round((layer.chars / total) * 100),
  }));
  // 四舍五入可能让总和偏离 100：把差额补给占比最大的那段（只影响显示，不改字数）
  const delta = (total === 0 ? 0 : 100) - shares.reduce((sum, share) => sum + share.percent, 0);
  if (delta !== 0) {
    const biggest = shares.reduce((a, b) => (b.chars > a.chars ? b : a), shares[0]!);
    biggest.percent += delta;
  }
  return shares;
}

/** 会话在清单里的显示名：聊天 = pi 名字或末条消息；推演 = 派生名（会话文件没有名字） */
export function sessionLabel(
  type: ContextSessionType,
  session: Pick<ChatSessionSummary, "name" | "lastMessage" | "updatedAt">,
): string {
  if (type === "deduction") return `推演 · ${formatMonthDayHourMinute(session.updatedAt)}`;
  // 补全是一性的（每次一句 / 一段），没有用户可见的名字 ⇒ 仍用派生名
  if (type === "completion") return `补全 · ${formatMonthDayHourMinute(session.updatedAt)}`;
  const name = session.name?.trim();
  if (name !== undefined && name !== "") return name;
  const last = session.lastMessage.trim();
  return last === "" ? "未命名会话" : last;
}

/** `MM-DD HH:mm`（本地时区；推演 / 补全会话的派生名） */
export function formatMonthDayHourMinute(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * 会话清单里一项的 key（下拉选项值）：`<type>:<id>`。
 *
 * 类型集合**只能从 shared `CONTEXT_SESSION_TYPES` 派生**——手写 `chat|deduction` 曾让补全会话
 * 选不中：`splitContextSessionKey` 返回 null ⇒ 报告不刷新（停在上一份聊天报告上，看起来像
 * 「补全会话显示的是创作顾问提示词 + 37 个工具」）、「查看全文」也静默无反应。
 */
export function contextSessionKey(type: ContextSessionType, id: string): string {
  return `${type}:${id}`;
}

/** 反向解析（未知类型 = null，不猜） */
export function splitContextSessionKey(key: string): { type: ContextSessionType; id: string } | null {
  const index = key.indexOf(":");
  if (index <= 0) return null;
  const rawType = key.slice(0, index);
  const id = key.slice(index + 1);
  if (id === "") return null;
  const type = CONTEXT_SESSION_TYPES.find((candidate) => candidate === rawType);
  return type === undefined ? null : { type, id };
}

/** 默认选中：按 shared 声明的类型顺序取第一个有内容的组 */
export function firstContextSessionKey(sessions: Record<ContextSessionType, { id: string }[]>): string | null {
  for (const type of CONTEXT_SESSION_TYPES) {
    const first = sessions[type][0];
    if (first !== undefined) return contextSessionKey(type, first.id);
  }
  return null;
}

/**
 * 本层占比（整数百分比）：分母 = 各自那一层（系统 / 工具 / 历史）。
 * 分母为 0 时返回 0（不是 NaN）：空会话（`available = false`）也要能渲染。
 * **各组之间不可相加、组内也不求和到 100%**——轮次行不含 `leading`、各行各自四舍五入。
 */
export function layerPercentOf(chars: number, layerChars: number): number {
  if (layerChars <= 0) return 0;
  return Math.round((Math.max(0, chars) / layerChars) * 100);
}

/**
 * 工具行按字数降序（家族内），同值按名称**码元序**——`localeCompare` 的结果取决于 ICU
 * （Windows zh-CN 与 CI 的 C locale 不同），排序一旦进入断言就会两平台打架（AGENTS.md 同名纪律）。
 */
export function sortToolsByChars<T extends { chars: number; name: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => b.chars - a.chars || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** 尝试把一个字符串当 JSON 对象解析（数组 / 标量不算；失败返回 null） */
function asJsonObject(text: string): object | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * 工具全文的美化（**只影响展示**，服务端响应与 `chars` 口径都不变）：
 * 服务端把 `kind = tool` 拼成 `description + "\n\n" + 紧凑 JSON`，这里把尾部 JSON 缩进。
 * 说明文字本身可能含 `"\n\n{"` ⇒ 从**最后一个**分隔符往前逐个试，第一个能解析成对象的分割点胜出；
 * 全都不成立（`truncated = true` / 说明里恰好有花括号）就原样返回，不猜、不修补。
 */
export function prettyToolText(text: string): string {
  let from = text.length;
  for (;;) {
    const at = text.lastIndexOf("\n\n", from);
    if (at < 0) return text;
    const head = text.slice(0, at);
    const tail = text.slice(at + 2);
    const parsed = asJsonObject(tail);
    if (parsed !== null) return `${head}\n\n${JSON.stringify(parsed, null, 2)}`;
    from = at - 1;
  }
}

/** 轮次全文里的 `[调用 <name>] {…}` 行：行首标记命中**且** JSON 能解析才换行缩进，否则原样 */
export function prettyTurnText(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const match = /^\[调用 (.+?)\] (\{.*\})$/.exec(line);
      if (match === null) return line;
      const parsed = asJsonObject(match[2]!);
      return parsed === null ? line : `[调用 ${match[1]}]\n${JSON.stringify(parsed, null, 2)}`;
    })
    .join("\n");
}

/** 按全文种类选美化方式（`section` / `summary` 是纯文本，不动） */
export function prettyContextText(kind: ContextTextKind, text: string): string {
  if (kind === "tool") return prettyToolText(text);
  if (kind === "turn") return prettyTurnText(text);
  return text;
}
