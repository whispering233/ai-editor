import { useCallback, useEffect, useRef, useState } from "react";
import type { EntityDirectoryItem } from "@whispering233/ai-editor-shared";
import { getEntityDirectory } from "../lib/api";
import { useDataRefresh } from "./use-data-refresh";

export interface UseEntityDirectoryResult {
  items: EntityDirectoryItem[];
  loading: boolean;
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
      if (seqRef.current !== seq) return;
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

  useEffect(() => {
    void reload();
  }, [reload]);

  useDataRefresh(() => {
    if (enabled) void reload();
  });

  return { items, loading, error, reload };
}
