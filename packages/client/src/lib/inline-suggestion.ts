// 行内补全的客户端纯函数层（契约 = docs/design/90-inline-completion.md §4 / §5）
//
// 只做三件事：把请求体拼对（含光标前截断）、把流式增量整理成可显示的提议、判断什么时候该中止。
// **不碰编辑器**（`chapter-editor` 负责把结果交给装饰层句柄）——这样这些规则都能在 node 里测。
import {
  INLINE_SUGGESTION_AUTO_COOLDOWN_MS,
  INLINE_SUGGESTION_BEFORE_CHARS,
  isCompletionOverflow,
  trimCompletionText,
} from "@whispering233/ai-editor-shared";

/** 触发键的展示文案（键位判定见 `isInlineSuggestionTrigger`；设置页与命令帮助同源） */
export const INLINE_SUGGESTION_TRIGGER_LABEL = "Ctrl + Enter";

/** 触发键：`Ctrl/Cmd + Enter`（`Ctrl+Space` 是 Windows 中文输入法的中英切换，禁用） */
export function isInlineSuggestionTrigger(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
}): boolean {
  if (event.isComposing === true) return false; // 输入法组合态：Enter 是在确认候选
  if (!(event.ctrlKey || event.metaKey)) return false;
  if (event.altKey || event.shiftKey) return false;
  return event.key === "Enter";
}

/** 光标前的文本裁到上界（**留尾**：越靠近光标的内容越重要） */
export function clampBeforeCursor(text: string): string {
  if (text.length <= INLINE_SUGGESTION_BEFORE_CHARS) return text;
  return text.slice(text.length - INLINE_SUGGESTION_BEFORE_CHARS);
}

/** `POST /chat` 的补全请求体（补全轮的 `message` 不参与注入，但仍要过 schema） */
export interface InlineSuggestionRequestBody {
  message: string;
  context: { completion: { chapter_id: string; before_cursor: string } };
}

export function buildInlineSuggestionBody(chapterId: string, beforeCursor: string): InlineSuggestionRequestBody {
  return {
    message: "接着写",
    context: { completion: { chapter_id: chapterId, before_cursor: clampBeforeCursor(beforeCursor) } },
  };
}

/** 流式提议的累积器：喂增量 → 给出「现在该显示什么」与「是否该中止」 */
export interface SuggestionAccumulator {
  push(delta: string): { text: string; abort: boolean };
  readonly raw: string;
}

export function createSuggestionAccumulator(): SuggestionAccumulator {
  let raw = "";
  return {
    push(delta) {
      raw += delta;
      // 显示用同一把尺子裁（不跨段 + 字面上限）：模型的越界内容一个字也不显示
      return { text: trimCompletionText(raw), abort: isCompletionOverflow(raw) };
    },
    get raw() {
      return raw;
    },
  };
}

/** 从 `message_update` 帧里取正文增量（思维链增量不算）；非增量帧 → null */
export function textDeltaOfFrame(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const update = (data as { assistantMessageEvent?: unknown }).assistantMessageEvent;
  if (typeof update !== "object" || update === null) return null;
  const { type, delta } = update as { type?: unknown; delta?: unknown };
  if (type !== "text_delta") return null;
  return typeof delta === "string" ? delta : null;
}

/** 提议最终可采纳的文本（与显示同一把尺子；空 → 不可采纳） */
export function acceptableSuggestion(raw: string): string | null {
  const text = trimCompletionText(raw);
  return text === "" ? null : text;
}

// ============ 自动触发的判定（纯函数：页面只喂状态，不各写一份判据） ============

/** 自动触发的全部输入（页面负责把「现在」与「上一次」量好） */
export interface AutoTriggerState {
  /** 总闸 / 自动子开关 */
  enabled: boolean;
  auto: boolean;
  /** 专注模式：屏蔽干扰，自动暂停（手动仍可用） */
  focusMode: boolean;
  /** 中文输入法组合态 */
  composing: boolean;
  /** 有选区（非折叠）时不自动 */
  hasSelection: boolean;
  /** 现在（毫秒时间戳） */
  now: number;
  /** 上一次**自动**触发的时刻（0 = 从未） */
  lastAutoAt: number;
  /** 上一次自动触发时的光标位置（便于「同一位置只自动一次」） */
  lastAutoPos: number;
  /** 当前光标位置（用光标前文本长度当位置标尺） */
  pos: number;
}

/**
 * 该不该自动要一次提议。
 *
 * 四条硬规则（任一条不满足都静默跳过，不弹提示）：
 * 1. 总闸 + 自动子开关都开，且不在专注模式；
 * 2. 无选区、不在输入法组合态；
 * 3. 距上次自动触发 ≥ `INLINE_SUGGESTION_AUTO_COOLDOWN_MS`；
 * 4. **光标位置与上次不同**——同位置只自动一次；`Esc` 忽略后只要不再输入就不会重新计时，
 *    所以「按掉又冒出来」在这一条里天然不会发生（不需要额外的时间常量）。
 */
export function shouldAutoTrigger(state: AutoTriggerState): boolean {
  if (!state.enabled || !state.auto || state.focusMode) return false;
  if (state.composing || state.hasSelection) return false;
  if (state.lastAutoAt !== 0 && state.now - state.lastAutoAt < INLINE_SUGGESTION_AUTO_COOLDOWN_MS) return false;
  return state.pos !== state.lastAutoPos;
}

/**
 * 采纳抑制的记账：一次采纳的字数要在后续的内容增量里扣掉（AI 的字不算作者码字）。
 *
 * 形参是**增量字数**而不是文本：BlockNote 的 `onTextDelta` 给的就是字数，而且一次采纳可能被
 * 拆成多笔增量送来——只跳第一笔会漏（实测：采纳 145 字 → 本次码字 145）。所以按长度累减。
 *
 * 删除（`delta < 0`）**原样放行**，不消耗抑制额度：否则额度会自己变大，还把删除吞掉。
 */
export function consumeAcceptance(
  remaining: number,
  delta: number,
): { countable: number; remaining: number } {
  if (remaining <= 0 || delta <= 0) return { countable: delta, remaining };
  const used = Math.min(remaining, delta);
  return { countable: delta - used, remaining: remaining - used };
}
