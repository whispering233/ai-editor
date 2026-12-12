import { theme } from "antd";
import { useChatStore } from "../../stores/chat";
import {
  contextBarColor,
  sessionStatusView,
  type SessionStatusSegmentKey,
  type SessionStatusView,
} from "../../lib/session-status";

const NARROW_HIDE_CLASS: Partial<Record<SessionStatusSegmentKey, string>> = {
  total: "@max-[420px]:hidden",
  cache: "@max-[340px]:hidden",
};

export function SessionStatusBarView({ view }: { view: SessionStatusView }) {
  const { token } = theme.useToken();
  return (
    <div
      title={view.title}
      className="@container mt-1 flex items-center gap-x-3 overflow-hidden text-xs text-muted-foreground whitespace-nowrap tabular-nums"
    >
      {view.context !== null && (
        <span className="flex shrink-0 items-center gap-1.5">
          {view.context.percent !== null && view.context.estimated !== true && (
            <span className="block h-0.5 w-16 overflow-hidden rounded-full bg-accent">
              <span
                className="block h-full rounded-full"
                style={{
                  width: `${view.context.percent}%`,
                  background: token[contextBarColor(view.context.percent)],
                }}
              />
            </span>
          )}
          <span>{view.context.text}</span>
        </span>
      )}
      {view.segments.map((segment) => (
        <span key={segment.key} className={NARROW_HIDE_CLASS[segment.key]}>
          {segment.text}
        </span>
      ))}
    </div>
  );
}

export function SessionStatusBar() {
  const contextUsage = useChatStore((s) => s.contextUsage);
  const usage = useChatStore((s) => s.usage);
  const speed = useChatStore((s) => s.speed);
  const view = sessionStatusView({ contextUsage, usage, speed });
  return view === null ? null : <SessionStatusBarView view={view} />;
}
