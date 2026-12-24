import { useEffect, useMemo, useRef, useState } from "react";
import { type PracticeSampleDetail, resolveAuthor } from "@whispering233/ai-editor-shared";
import { Button, Skeleton } from "antd";
import { ApiError, getPracticeSample } from "../lib/api";
import {
  applyCopyBackspace,
  applyCopyInput,
  applyCopyInputToStore,
  buildCopyTranscript,
  copyAccuracyPercent,
  copyElapsedMs,
  copySampleCompleted,
  copySessionRecord,
  copySpeedPerMinute,
  copyStoreSummary,
  createCopySessionState,
  ensureCopySample,
  localDateKey,
  resetCopySessionState,
  withCopySampleRecord,
  type CopySessionState,
  type CopyStoreData,
  type CopyTranscriptData,
} from "../lib/copying";
import { flushCopyStore, getCopyStore, saveCopyStore } from "../lib/copying-store";
import { CopyProgressPanel, CopyMetricsRow } from "../components/copying/copy-progress";
import { CopyResultCard } from "../components/copying/copy-result-card";
import { CopyTranscript } from "../components/copying/copy-transcript";
import { CopyTypingArea } from "../components/copying/copy-typing-area";
import { useWritingPrefs } from "../hooks/use-writing-prefs";
import { useProjectStore } from "../stores/project";
import { useUiStore, type ConfirmOptions } from "../stores/ui";
import { PracticeHeader } from "./PracticeDetail";
import {
  PracticeDetailLoadFailure,
  PracticeDetailMissing,
} from "./practice-detail-shared";

export function copyResetConfirmOptions(completed: boolean): ConfirmOptions {
  return {
    title: completed ? "重新抄写？" : "从头开始？",
    description: "本轮抄写进度会清零，已完成次数与按天字数保持不变。",
    danger: true,
  };
}

export default function CopySession({ sampleId }: { sampleId: string }) {
  const projectId = useProjectStore((s) => s.config?.id ?? null);
  const author = resolveAuthor(useProjectStore((s) => s.config?.authorId ?? null));
  const { prefs: writingPrefs } = useWritingPrefs();

  const [detail, setDetail] = useState<PracticeSampleDetail | null>(null);
  const [loadError, setLoadError] = useState<{ code: string; message: string } | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [session, setSession] = useState<CopySessionState | null>(null);
  const [store, setStore] = useState<CopyStoreData>(() => getCopyStore(projectId));
  const [now, setNow] = useState<number>(() => Date.now());

  const sessionRef = useRef<CopySessionState | null>(null);
  const storeRef = useRef<CopyStoreData>(store);
  const resetPendingRef = useRef(false);

  const transcript = useMemo<CopyTranscriptData | null>(
    () => (detail === null ? null : buildCopyTranscript(detail.text)),
    [detail],
  );

  useEffect(() => {
    let cancelled = false;
    setDetail(null);
    setLoadError(null);
    setSession(null);
    sessionRef.current = null;
    getPracticeSample(sampleId)
      .then((res) => {
        if (cancelled) return;
        const data = buildCopyTranscript(res.text);
        const loadedStore = getCopyStore(projectId);
        const ensured = ensureCopySample(loadedStore, sampleId, data.chars);
        if (ensured.changed) saveCopyStore(projectId, ensured.store, { immediate: true });
        storeRef.current = ensured.store;
        const nextSession = createCopySessionState(ensured.record, data.chars);
        sessionRef.current = nextSession;
        setStore(ensured.store);
        setSession(nextSession);
        setDetail(res);
        setNow(Date.now());
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError({
          code: err instanceof ApiError ? err.code : "CLIENT_NETWORK_ERROR",
          message: err instanceof ApiError ? err.message : "加载失败，请重试",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [sampleId, reloadTick, projectId]);

  useEffect(() => {
    const flush = () => flushCopyStore(projectId);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flushCopyStore(projectId);
    };
  }, [projectId]);

  const active = session !== null && session.startedAt !== null && session.endedAt === null;
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);

  function commitTyped(result: ReturnType<typeof applyCopyInput>, at: number): void {
    sessionRef.current = result.state;
    setSession(result.state);
    setNow(at);
    if (projectId === null) return;
    const nextStore = applyCopyInputToStore(
      storeRef.current,
      sampleId,
      result,
      localDateKey(new Date(at)),
    );
    storeRef.current = nextStore;
    setStore(nextStore);
    saveCopyStore(projectId, nextStore, { immediate: result.completionsAdded > 0 });
  }

  function handleType(text: string): CopySessionState | null {
    const current = sessionRef.current;
    if (current === null || transcript === null) return null;
    const at = Date.now();
    const result = applyCopyInput(current, transcript.chars, text, at);
    if (result.state === current) return current;
    commitTyped(result, at);
    return result.state;
  }

  function handleBackspace(): CopySessionState | null {
    const current = sessionRef.current;
    if (current === null) return null;
    const next = applyCopyBackspace(current);
    if (next === current) return current;
    const at = Date.now();
    sessionRef.current = next;
    setSession(next);
    setNow(at);
    if (projectId === null) return next;
    const nextStore = withCopySampleRecord(storeRef.current, sampleId, copySessionRecord(next));
    storeRef.current = nextStore;
    setStore(nextStore);
    saveCopyStore(projectId, nextStore);
    return next;
  }

  function applyReset(current: CopySessionState): void {
    const reset = resetCopySessionState(current);
    sessionRef.current = reset;
    setSession(reset);
    setNow(Date.now());
    if (projectId === null) return;
    const nextStore = withCopySampleRecord(storeRef.current, sampleId, copySessionRecord(reset));
    storeRef.current = nextStore;
    setStore(nextStore);
    saveCopyStore(projectId, nextStore, { immediate: true });
  }

  async function requestReset(): Promise<void> {
    if (resetPendingRef.current) return;
    const current = sessionRef.current;
    if (current === null) return;
    resetPendingRef.current = true;
    try {
      const ok = await useUiStore
        .getState()
        .confirm(copyResetConfirmOptions(copySampleCompleted(copySessionRecord(current))));
      if (!ok) return;
      const latest = sessionRef.current;
      if (latest === null) return;
      applyReset(latest);
    } finally {
      resetPendingRef.current = false;
    }
  }

  const missing = loadError?.code === "PRACTICE_NOT_FOUND";
  if (missing) {
    return <PracticeDetailMissing message="该范文样本不存在或已被删除" returnPath="/copy" />;
  }
  if (loadError !== null && detail === null) {
    return (
      <PracticeDetailLoadFailure
        title="范文样本加载失败"
        message={loadError.message}
        onRetry={() => setReloadTick((t) => t + 1)}
      />
    );
  }

  const completed =
    session !== null && session.total > 0 && session.pos >= session.total;
  const summary = copyStoreSummary(store, localDateKey(new Date(now)));
  const elapsedMs = session === null ? 0 : copyElapsedMs(session, now);
  const speed = session === null ? 0 : copySpeedPerMinute(session, now);
  const accuracy = session === null ? 0 : copyAccuracyPercent(session);

  return (
    <section className="flex h-full min-h-0 flex-col">
      <PracticeHeader
        detail={detail}
        author={author}
        fallbackTitle="抄写练习"
        action={
          session === null ? undefined : (
            <Button onClick={() => void requestReset()}>
              {completed ? "重新抄写" : "从头开始"}
            </Button>
          )
        }
      />
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
        {detail === null || session === null || transcript === null ? (
          <Skeleton active title={false} paragraph={{ rows: 6 }} />
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <CopyProgressPanel pos={session.pos} total={session.total} />
              <CopyMetricsRow
                elapsedMs={elapsedMs}
                speed={speed}
                accuracy={accuracy}
                errorCount={session.errorCount}
                todayChars={summary.todayChars}
                totalChars={summary.totalChars}
              />
            </div>
            {completed && (
              <CopyResultCard
                metrics={{
                  elapsedMs,
                  speed,
                  accuracy,
                  errorCount: session.errorCount,
                  todayChars: summary.todayChars,
                  totalChars: summary.totalChars,
                  totalCompletions: summary.completions,
                  sampleCompletions: session.completions,
                }}
                onReset={() => void requestReset()}
              />
            )}
            <div className="@container flex min-h-0 flex-1 flex-col">
              <div className="flex min-h-[360px] flex-1 flex-col gap-4 @min-[560px]:flex-row">
                <CopyTranscript
                  transcript={transcript}
                  state={session}
                  writingPrefs={writingPrefs}
                />
                <CopyTypingArea
                  transcript={transcript}
                  state={session}
                  writingPrefs={writingPrefs}
                  onType={handleType}
                  onBackspace={handleBackspace}
                />
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
