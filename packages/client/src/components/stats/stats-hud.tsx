import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { FloatButton } from "antd";
import { BarChartOutlined } from "@ant-design/icons";
import { useProjectStore } from "../../stores/project";
import { useWritingSessionStore } from "../../stores/writing-session";
import { useWritingGoal } from "../../hooks/use-writing-goal";
import { useWritingProgress } from "../../hooks/use-writing-progress";
import {
  clampStatsPanelPosition,
  readStatsPanelPosition,
  resolveStatsPanelPosition,
  writeStatsPanelPosition,
  STATS_PANEL_ENTRY_BOTTOM,
  STATS_PANEL_ENTRY_INSET_END,
  STATS_PANEL_WIDTH,
  type StatsPanelPosition,
} from "../../lib/stats-hud";
import { goalPercent, goalProgress } from "../../lib/writing-goal";
import { shouldRefreshProgress } from "../../lib/writing-progress";
import { cn } from "../../lib/utils";
import { StatsHudView, type StatsHudGoal } from "./stats-hud-view";

export function StatsHud({ focusMode }: { focusMode: boolean }) {
  const config = useProjectStore((s) => s.config);
  const projectId = config?.id ?? null;
  const syncProject = useWritingSessionStore((s) => s.syncProject);
  const chars = useWritingSessionStore((s) => s.chars);
  const typingMs = useWritingSessionStore((s) => s.typingMs);
  const lastEditAt = useWritingSessionStore((s) => s.lastEditAt);
  const visible = useWritingSessionStore((s) => s.visible);
  const hudEnabled = useWritingSessionStore((s) => s.hudEnabled);
  const saveVersion = useWritingSessionStore((s) => s.saveVersion);
  const open = useWritingSessionStore((s) => s.open);
  const dismiss = useWritingSessionStore((s) => s.dismiss);
  const { preference: goalPreference } = useWritingGoal(projectId);

  const [now, setNow] = useState(() => Date.now());
  const [position, setPosition] = useState<StatsPanelPosition | null>(null);
  const [dragging, setDragging] = useState(false);
  const [statsTick, setStatsTick] = useState(0);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const lastRefreshAt = useRef<number | null>(null);
  const lastSaveVersion = useRef(saveVersion);

  useLayoutEffect(() => {
    syncProject(projectId);
  }, [projectId, syncProject]);

  const { stats: progressStats } = useWritingProgress({
    enabled:
      hudEnabled && visible && goalPreference.enabled && !focusMode && config?.kind === "novel",
    tick: statsTick,
    projectId,
  });

  useEffect(() => {
    if (!visible) {
      lastRefreshAt.current = null;
      lastSaveVersion.current = saveVersion;
      return;
    }
    if (saveVersion === lastSaveVersion.current) return;
    lastSaveVersion.current = saveVersion;
    const nowAtSave = Date.now();
    if (shouldRefreshProgress(lastRefreshAt.current, nowAtSave)) {
      lastRefreshAt.current = nowAtSave;
      setStatsTick((tick) => tick + 1);
    }
  }, [saveVersion, visible]);

  useEffect(() => {
    if (!visible || focusMode) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [visible, focusMode]);

  const todayProgress =
    progressStats === null
      ? null
      : goalProgress(progressStats.days, progressStats.today, goalPreference.goal);
  const goalInfo: StatsHudGoal | null =
    todayProgress === null || !goalPreference.enabled
      ? null
      : {
          chars: todayProgress.chars,
          goal: goalPreference.goal,
          percent: goalPercent(todayProgress.chars, goalPreference.goal),
        };

  const hasGoalSection = goalInfo !== null;
  useLayoutEffect(() => {
    if (!visible) return;
    const host = hostRef.current;
    const panel = panelRef.current;
    if (host === null || panel === null) return;
    const measure = (): void => {
      const bounds = host.getBoundingClientRect();
      const size = { width: panel.offsetWidth, height: panel.offsetHeight };
      setPosition((current) =>
        clampStatsPanelPosition(
          current ?? resolveStatsPanelPosition(readStatsPanelPosition(), bounds, size),
          bounds,
          size,
        ),
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(host);
    return () => observer.disconnect();
  }, [visible, focusMode, hasGoalSection]);

  useEffect(() => {
    if (!dragging) return;
    document.body.classList.add("select-none");
    return () => document.body.classList.remove("select-none");
  }, [dragging]);

  function dragPosition(clientX: number, clientY: number): StatsPanelPosition | null {
    const host = hostRef.current;
    const panel = panelRef.current;
    if (host === null || panel === null) return null;
    const bounds = host.getBoundingClientRect();
    return clampStatsPanelPosition(
      {
        left: clientX - bounds.left - dragOffsetRef.current.x,
        top: clientY - bounds.top - dragOffsetRef.current.y,
      },
      bounds,
      { width: panel.offsetWidth, height: panel.offsetHeight },
    );
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    const panel = panelRef.current;
    if (panel === null) return;
    const panelRect = panel.getBoundingClientRect();
    dragOffsetRef.current = { x: event.clientX - panelRect.left, y: event.clientY - panelRect.top };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    if (!dragging) return;
    const next = dragPosition(event.clientX, event.clientY);
    if (next !== null) setPosition(next);
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLDivElement>): void {
    if (!dragging) return;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const next = dragPosition(event.clientX, event.clientY);
    if (next !== null) {
      setPosition(next);
      writeStatsPanelPosition(next);
    }
  }

  if (config === null || config.kind === "practice" || focusMode || !hudEnabled) return null;

  const idle = lastEditAt === null ? 0 : now - lastEditAt;

  return (
    <div ref={hostRef} className="pointer-events-none absolute inset-0 z-20">
      {!visible && (
        <FloatButton
          icon={<BarChartOutlined className="text-base" />}
          aria-label="码字统计"
          tooltip={{ title: "码字统计", placement: "left" }}
          onClick={open}
          className="pointer-events-auto"
          style={{
            position: "absolute",
            insetInlineEnd: STATS_PANEL_ENTRY_INSET_END,
            bottom: STATS_PANEL_ENTRY_BOTTOM,
            zIndex: 20,
          }}
        />
      )}
      {visible && (
        <div
          ref={panelRef}
          role="region"
          aria-label="码字统计"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={cn(
            "pointer-events-auto absolute touch-none rounded-lg bg-popover p-3 shadow-md ring-1 ring-foreground/10",
            dragging ? "cursor-grabbing" : "cursor-grab",
          )}
          style={
            position === null
              ? {
                  width: STATS_PANEL_WIDTH,
                  insetInlineEnd: STATS_PANEL_ENTRY_INSET_END,
                  bottom: STATS_PANEL_ENTRY_BOTTOM,
                }
              : { width: STATS_PANEL_WIDTH, left: position.left, top: position.top }
          }
        >
          <StatsHudView
            chars={chars}
            typingMs={typingMs}
            idleMs={idle}
            goal={goalInfo}
            onClose={dismiss}
          />
        </div>
      )}
    </div>
  );
}
