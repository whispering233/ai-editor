// 实体高亮的本机偏好（契约 = docs/design/96-entity-highlight.md §6；key 清单见 docs/design/config.md）
//
// 默认开：高亮是读稿辅助，不是 AI 写正文那种需要显式授权的成本闸门。读取宽容（缺键 / 坏值 / 非对象
// → 缺省开）；只有显式 `{ enabled: false }` 才关闭。模块级订阅 + `useSyncExternalStore`，
// 保证页头开关与（将来的）其他读取面看到同一份状态。

import { useSyncExternalStore } from "react";

/** 本机偏好 key（**不进项目文件 / 备份 / 云端 / 导出**） */
export const ENTITY_HIGHLIGHT_PREFS_KEY = "ai-editor:entity-highlight";

export interface EntityHighlightPrefs {
  /** false = 不请求名录、不画装饰、不显示悬停卡 */
  enabled: boolean;
}

/** 缺省开（缺键 / 坏值 / 非对象都回落到这里，读侧宽容） */
export const DEFAULT_ENTITY_HIGHLIGHT_PREFS: EntityHighlightPrefs = { enabled: true };

/** 解析本机偏好原文（纯函数；坏 JSON / 非对象 / 非布尔值 → 缺省开） */
export function parseEntityHighlightPrefs(raw: string | null | undefined): EntityHighlightPrefs {
  if (raw === null || raw === undefined) return DEFAULT_ENTITY_HIGHLIGHT_PREFS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return DEFAULT_ENTITY_HIGHLIGHT_PREFS;
    const enabled = (parsed as { enabled?: unknown }).enabled;
    return { enabled: typeof enabled === "boolean" ? enabled : true };
  } catch {
    return DEFAULT_ENTITY_HIGHLIGHT_PREFS;
  }
}

/** 读本机偏好（宽容：任何异常 → 缺省） */
export function readEntityHighlightPrefs(): EntityHighlightPrefs {
  try {
    return parseEntityHighlightPrefs(globalThis.localStorage?.getItem(ENTITY_HIGHLIGHT_PREFS_KEY));
  } catch {
    return DEFAULT_ENTITY_HIGHLIGHT_PREFS;
  }
}

let current: EntityHighlightPrefs | null = null;
const listeners = new Set<() => void>();

function snapshot(): EntityHighlightPrefs {
  current ??= readEntityHighlightPrefs();
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 写本机偏好并通知同 tab 的所有读取面 */
export function writeEntityHighlightPrefs(patch: Partial<EntityHighlightPrefs>): void {
  current = { ...snapshot(), ...patch };
  try {
    globalThis.localStorage?.setItem(ENTITY_HIGHLIGHT_PREFS_KEY, JSON.stringify(current));
  } catch {
    // 存不下（隐私模式 / 配额）不影响本次会话内的行为
  }
  for (const listener of listeners) listener();
}

export function useEntityHighlightPrefs(): {
  prefs: EntityHighlightPrefs;
  setPref: <K extends keyof EntityHighlightPrefs>(key: K, value: EntityHighlightPrefs[K]) => void;
} {
  const prefs = useSyncExternalStore(subscribe, snapshot, snapshot);
  return {
    prefs,
    setPref: (key, value) =>
      writeEntityHighlightPrefs({ [key]: value } as Partial<EntityHighlightPrefs>),
  };
}
