// 当日码字悬浮面板（`stats-hud`；DESIGN.md「当日码字悬浮面板」/ config.md `ai-editor:stats-panel`、`ai-editor:stats-hud`）。
//
// 宿主 = MainPanel 的 `<main>`：本组件是**绝对定位直接子元素**（`absolute inset-0`），不能放进
// `overflow-y-auto` 内容区（否则随正文滚动）。入口固定在中栏右下「问 AI」正上方（z 20 < AI 的 30）。
// 渲染条件 = 小说工作区 + 已打开项目 + 非专注模式；练习 / 无项目 / 专注都不渲染，
// 书架 / 概览等仍在已打开项目内的页面照常显示（应用级）；但**追踪器与归零照常**
// （组件始终挂载 ⇒ syncProject effect 始终执行；专注期间数字继续累计）。
//
// 数字：本次四项来自 `stores/writing-session` 内存态（不落库 / 不发请求）；「今日目标」读既有
// `GET /writing-stats`（该端点的第三个消费点，仅可见 + 目标开启时拉取；打开面板 + 章节保存后
// 按 `WRITING_PROGRESS_REFRESH_MS` 节流，无定时器）。面板**位置**与开关偏好分别持久化（lib/stats-hud）。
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
  /** 上一次「保存触发」的刷新时刻；打开面板那次请求不占窗口 */
  const lastRefreshAt = useRef<number | null>(null);
  const lastSaveVersion = useRef(saveVersion);

  // 换书 / 关闭项目立即归零（不等下一次增量）：用 layout effect——绘制前完成归零，
  // 不会有一帧旧书数字
  useLayoutEffect(() => {
    syncProject(projectId);
  }, [projectId, syncProject]);

  // 今日目标：仅可见 + 目标开启 + 小说工作区时拉；打开面板由 enabled 变 true 触发首拉。
  // 注意 hooks 必须在下面的 early return 之前。
  const { stats: progressStats } = useWritingProgress({
    enabled:
      hudEnabled && visible && goalPreference.enabled && !focusMode && config?.kind === "novel",
    tick: statsTick,
    projectId,
  });

  // 章节保存信号 → 按节流窗口重拉（复用写作页同一窗口与判定；无定时器）。
  // 打开面板不改 saveVersion，因此不会与 enabled 的首拉重复。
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

  // 空闲时间秒级刷新：只在面板可见时跑 interval（隐藏 / 专注 / 卸载即清理）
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

  // 首次显示 / 中栏尺寸变化 / 今日目标节延迟出现：把位置收敛进宿主矩形
  // （区块出现会改变面板高度，必须重测；只观察宿主 resize 不够）。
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
    if (typeof ResizeObserver === "undefined") return; // 无 ResizeObserver 的环境安全跳过
    const observer = new ResizeObserver(() => measure());
    observer.observe(host);
    return () => observer.disconnect();
  }, [visible, focusMode, hasGoalSection]);

  // 拖动期间禁止选中文本（松手即恢复）
  useEffect(() => {
    if (!dragging) return;
    document.body.classList.add("select-none");
    return () => document.body.classList.remove("select-none");
  }, [dragging]);

  /** 指针位置 → 面板位置（按宿主矩形与面板尺寸 clamp） */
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
      writeStatsPanelPosition(next); // 只存位置，不存数字
    }
  }

  // 练习工作区 / 无项目 / 专注模式 / 开关关闭：不渲染入口与面板（syncProject 仍在上面的 effect 里执行）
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
