// 批注列表 hook（写作页批注面）：拉取 / 三态变更 / 刷新信号
//
// 契约：`docs/api/190-api-annotations.md`、`docs/design/95-annotations.md` §5。
//
// 三条口径：
// - **列表是唯一事实源**：抽屉行与页头徽标都从同一份 `items` 派生，不各算一遍
// - **失败可见、不静默**：拉取与状态变更的错误都留给调用方渲染（返回 error 文案，不吞）
// - **刷新信号 = `submit_annotations` 的 details 帧**（`shouldRefreshAnnotations` 单源判定），
//   不等 `agent_end`——工具一落库，抽屉与徽标立刻更新
import { useCallback, useEffect, useRef, useState } from "react";
import type { AnnotationStatus } from "@whispering233/ai-editor-shared";
import { deleteAnnotation, listAnnotations, patchAnnotation, type AnnotationItem } from "../lib/api";
import {
  annotationDetailsChapterId,
  shouldRefreshAnnotations,
} from "../lib/annotation-review";
import { useChatStore } from "../stores/chat";

export interface UseAnnotationsResult {
  items: AnnotationItem[];
  counts: Record<AnnotationStatus, number>;
  /** 首次加载中（列表还没回来；空列表时抽屉显示「加载中…」而不是空态） */
  loading: boolean;
  error: string | null;
  /** 状态变更在途的批注 id（按钮禁用） */
  busyId: string | null;
  reload: () => Promise<void>;
  setStatus: (id: string, status: AnnotationStatus) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

const EMPTY_COUNTS: Record<AnnotationStatus, number> = { open: 0, resolved: 0, dismissed: 0 };

/**
 * @param chapterId 当前章（undefined = 未选中，不拉）
 * @param reviewing 本轮审稿是否在途（details 帧全部被跳过时用它判定「是不是本页这一章」）
 */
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

  /** 状态变更（幂等；失败留在抽屉里可见，不改本地列表——下一次刷新会纠正） */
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

  const remove = useCallback(
    async (id: string): Promise<void> => {
      setBusyId(id);
      try {
        await deleteAnnotation(id);
        setError(null);
        await reload();
      } catch (err) {
        setError(err instanceof Error ? err.message : "删除失败");
      } finally {
        setBusyId(null);
      }
    },
    [reload],
  );

  // 刷新信号：`submit_annotations` 的 details 帧（首帧不消费——挂载时的旧帧与本章无关）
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

  return { items, counts, loading, error, busyId, reload, setStatus, remove };
}
