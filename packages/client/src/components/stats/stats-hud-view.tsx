// 码字悬浮面板的内容层（纯展示，无 store / 无请求）：便于 SSR 覆盖「有 / 无今日目标」两态；
// 拖动、位置收敛与数据接线留在 stats-hud.tsx。契约 = DESIGN.md「当日码字悬浮面板」。
import { Button, Typography } from "antd";
import { CloseOutlined } from "@ant-design/icons";
import { GoalGrid } from "./goal-grid";
import { cn } from "../../lib/utils";
import { formatDuration, formatRate } from "../../lib/writing-session";
import { formatChars } from "../../lib/writing-stats";

/** 今日目标一节的读数（null = 目标关闭 / 统计未加载 / 拉取失败：整节不渲染） */
export interface StatsHudGoal {
  chars: number;
  goal: number;
  percent: number;
}

export interface StatsHudViewProps {
  /** 本次会话码字（内存态） */
  chars: number;
  /** 本次会话码字时间（ms） */
  typingMs: number;
  /** 距最后变更的空闲时间（ms） */
  idleMs: number;
  /** 今日目标读数；null = 整节不渲染 */
  goal: StatsHudGoal | null;
  onClose: () => void;
}

/** 一项指标：标签 12px 次级色 + 值 20px 等宽数字 */
function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl tabular-nums">{value}</div>
    </div>
  );
}

/** 悬浮面板内容：标题行 + 「今日目标」+ 分隔线 + 「本次」四项 */
export function StatsHudView({ chars, typingMs, idleMs, goal, onClose }: StatsHudViewProps) {
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Typography.Title level={5}>码字统计</Typography.Title>
          <div className="text-xs text-muted-foreground">拖动面板移动</div>
        </div>
        <Button
          size="small"
          color="default"
          variant="text"
          icon={<CloseOutlined />}
          aria-label="关闭码字统计"
          className="shrink-0"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onClose}
        />
      </div>

      {goal !== null && (
        <div className="mt-3">
          <div className="text-xs text-muted-foreground">今日目标</div>
          <GoalGrid chars={goal.chars} goal={goal.goal} className="mt-2 w-full" />
          <div className="mt-2 text-sm tabular-nums">
            今日 {formatChars(goal.chars)} / {formatChars(goal.goal)} 字 · {goal.percent}%
          </div>
        </div>
      )}

      <div className={cn("mt-3", goal !== null && "border-t border-border pt-3")}>
        <div className="text-xs text-muted-foreground">本次</div>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <Metric label="本次码字" value={formatChars(chars)} />
          <Metric label="码字速率（字/时）" value={formatRate(chars, typingMs)} />
          <Metric label="码字时间" value={formatDuration(typingMs)} />
          <Metric label="空闲时间" value={formatDuration(idleMs)} />
        </div>
      </div>
    </>
  );
}
