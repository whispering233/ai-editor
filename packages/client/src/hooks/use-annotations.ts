import { useCallback, useEffect, useRef, useState } from "react";
import type { AnnotationStatus } from "@whispering233/ai-editor-shared";
import { listAnnotations, patchAnnotation, type AnnotationItem } from "../lib/api";
import {
  annotationDetailsChapterId,
  shouldRefreshAnnotations,
} from "../lib/annotation-review";
import { useChatStore } from "../stores/chat";

export interface UseAnnotationsResult {
  items: AnnotationItem[];
  counts: Record<AnnotationStatus, number>;
  loading: boolean;
  error: string | null;
  busyId: string | null;
  reload: () => Promise<void>;
  setStatus: (id: string, status: AnnotationStatus) => Promise<void>;
}

const EMPTY_COUNTS: Record<AnnotationStatus, number> = { open: 0, resolved: 0, dismissed: 0 };

export function useAnnotations(chapterId: string | undefined, reviewing: boolean): UseAnnotationsResult {
  const [items, setItems] = useState<AnnotationItem[]>([]);
  const [counts, setCounts] = useState<Record<AnnotationStatus, number>>(EMPTY_COUNTS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<void> => {
    if (chapterId === undefined) {
      setItems([]);
      setCounts(EMPTY_COUNTS);
      return;
    }
    setLoading(true);
    try {
      const res = await listAnnotations(chapterId);
      setItems(res.items);
      setCounts(res.counts);
      setError(null);
    } catch (err) {
      setItems([]);
      setCounts(EMPTY_COUNTS);
      setError(err instanceof Error ? err.message : "批注加载失败");
    } finally {
      setLoading(false);
    }
  }, [chapterId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const setStatus = useCallback(
    async (id: string, status: AnnotationStatus): Promise<void> => {
      setBusyId(id);
      try {
        await patchAnnotation(id, status);
        setError(null);
        await reload();
      } catch (err) {
        setError(err instanceof Error ? err.message : "状态更新失败");
      } finally {
        setBusyId(null);
      }
    },
    [reload],
  );

  const detailsFrame = useChatStore((s) => s.lastToolDetails);
  const detailsSeq = detailsFrame?.seq ?? null;
  const consumedSeqRef = useRef<number | null>(detailsSeq);
  useEffect(() => {
    if (
      chapterId === undefined ||
      !shouldRefreshAnnotations({
        seq: detailsSeq,
        consumedSeq: consumedSeqRef.current,
        tool: detailsFrame?.tool ?? null,
        signalChapterId: detailsFrame === null ? null : annotationDetailsChapterId(detailsFrame.details),
        chapterId,
        reviewing,
      })
    ) {
      return;
    }
    consumedSeqRef.current = detailsSeq;
    void reload();
  }, [chapterId, detailsFrame, detailsSeq, reload, reviewing]);

  return { items, counts, loading, error, busyId, reload, setStatus };
}
