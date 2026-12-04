// 行内补全的本机偏好（契约 = docs/design/90-inline-completion.md §8；key 清单见 docs/design/config.md）
//
// 两个开关：`enabled` = 总闸（关 = 连请求都不发），`auto` = 停顿后自动出现（总闸关时无意义）。
// **默认两个都关**：这是「AI 文本可进正文」这条红线条例的成本闸门，也是「有人讨厌灰字自动冒出」的尊重。
//
// 与 `useWritingGoal` 同款：模块级订阅 + `useSyncExternalStore`，保证同 tab 内多个读取面（写作页页头、
// 将来的设置项）看到同一份状态——各写一份 useState 会互不同步。
import { useSyncExternalStore } from "react";

/** 本机偏好 key（**不进项目文件 / 备份 / 云端 / 导出**） */
export const INLINE_SUGGESTION_PREFS_KEY = "ai-editor:inline-suggestion";

export interface InlineSuggestionPrefs {
  /** 总闸：关 = 不请求、不显示灰字、`Tab` 回到缩进 */
  enabled: boolean;
  /** 停顿后自动出现（光标空闲 `INLINE_SUGGESTION_IDLE_MS`）；总闸关时无意义 */
  auto: boolean;
}

/** 缺省：两个都关（缺键 / 坏值 / 非对象都回落到这里，读侧宽容） */
export const DEFAULT_INLINE_SUGGESTION_PREFS: InlineSuggestionPrefs = { enabled: false, auto: false };

/** 读本机偏好（宽容：任何异常 → 缺省） */
export function readInlineSuggestionPrefs(): InlineSuggestionPrefs {
  try {
    const raw = globalThis.localStorage?.getItem(INLINE_SUGGESTION_PREFS_KEY);
    if (raw === null || raw === undefined) return DEFAULT_INLINE_SUGGESTION_PREFS;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return DEFAULT_INLINE_SUGGESTION_PREFS;
    const value = parsed as Partial<Record<keyof InlineSuggestionPrefs, unknown>>;
    return {
      enabled: value.enabled === true,
      auto: value.auto === true,
    };
  } catch {
    return DEFAULT_INLINE_SUGGESTION_PREFS;
  }
}

let current: InlineSuggestionPrefs | null = null;
const listeners = new Set<() => void>();

function snapshot(): InlineSuggestionPrefs {
  current ??= readInlineSuggestionPrefs();
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 写本机偏好并通知同 tab 的所有读取面 */
export function writeInlineSuggestionPrefs(patch: Partial<InlineSuggestionPrefs>): void {
  current = { ...snapshot(), ...patch };
  try {
    globalThis.localStorage?.setItem(INLINE_SUGGESTION_PREFS_KEY, JSON.stringify(current));
  } catch {
    // 存不下（隐私模式 / 配额）不影响本次会话内的行为
  }
  for (const listener of listeners) listener();
}

/** 测试用：丢弃缓存（换 localStorage 内容后重读） */
export function resetInlineSuggestionPrefsCache(): void {
  current = null;
}

export function useInlineSuggestionPrefs(): {
  prefs: InlineSuggestionPrefs;
  setPref: <K extends keyof InlineSuggestionPrefs>(key: K, value: InlineSuggestionPrefs[K]) => void;
} {
  const prefs = useSyncExternalStore(subscribe, snapshot, snapshot);
  return {
    prefs,
    setPref: (key, value) => writeInlineSuggestionPrefs({ [key]: value } as Partial<InlineSuggestionPrefs>),
  };
}
