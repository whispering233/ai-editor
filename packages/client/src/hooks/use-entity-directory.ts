// 实体名录 hook（写作页）：开关开启时挂载首拉 + 数据变更后刷新；关闭即清空、不发请求。
//
// 契约 = docs/design/96-entity-highlight.md §2 / §8。名录是书级数据：挂在 `Writing.tsx` 页面层
// （`ChapterEditor` 的 `key={chapterId}` 只重挂编辑器子树，不会重挂本 hook）。
// `useDataRefresh` 有首帧守卫（挂载不触发）⇒ 首拉必须由本文件的 effect 负责，不能只挂刷新。

import { useCallback, useEffect, useRef, useState } from "react";
import type { EntityDirectoryItem } from "@whispering233/ai-editor-shared";
import { getEntityDirectory } from "../lib/api";
import { useDataRefresh } from "./use-data-refresh";

export interface UseEntityDirectoryResult {
  items: EntityDirectoryItem[];
  loading: boolean;
  /** 失败时保留文案（页面按「辅助层静默降级」处理，不弹错误条） */
  error: string | null;
  reload: () => Promise<void>;
}

export function useEntityDirectory(enabled: boolean): UseEntityDirectoryResult {
  const [items, setItems] = useState<EntityDirectoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  const reload = useCallback(async (): Promise<void> => {
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    if (!enabled) {
      setItems([]);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await getEntityDirectory();
      if (seqRef.current !== seq) return; // 关闭 / 重新拉取后迟到的响应丢弃
      setItems(res.items);
      setError(null);
    } catch (err) {
      if (seqRef.current !== seq) return;
      setItems([]);
      setError(err instanceof Error ? err.message : "实体名录加载失败");
    } finally {
      if (seqRef.current === seq) setLoading(false);
    }
  }, [enabled]);

  // 挂载 / 开关打开时首拉；关闭时 reload 只清空不发请求
  useEffect(() => {
    void reload();
  }, [reload]);

  // 只负责数据变更后的刷新（首帧守卫不触发；首拉由上面的 effect 承担）
  useDataRefresh(() => {
    if (enabled) void reload();
  });

  return { items, loading, error, reload };
}
