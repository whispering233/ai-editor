// 错误条唯一实现（见 docs/ui/DESIGN.md「error-banner」）：两个布局——`row`（一行说明 + 右端按钮）/ `stack`（说明 + 垂直 block 按钮）。
// - **外边距不进组件**：`mb-*` / `mt-*` / `m-*` 由调用点 `className` 传（同 `lib/styles.ts` 的「易变属性由调用点决定」）。
// - `onRetry` 缺省时不渲染重试按钮；额外动作（「返回列表」/「还原上级」）走 `actions`，尺寸由调用点定。
// - 不属于本控件的三种错误面：`ErrorBoundary` 整页兜底 / `FeedbackHost` 全局 fixed 横幅 / `compute-preview` 带图标与
//   条目列表的「状态冲突」警示块——形态与语义都不同，不要迁进来。
import type { ReactNode } from "react";
import { Button } from "antd";

import { cn } from "@/lib/utils";

const SHELL =
  "rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive";

export interface ErrorBannerProps {
  message: ReactNode;
  onRetry?: () => void;
  /** 额外动作（非重试语义的按钮），尺寸由调用点给 */
  actions?: ReactNode;
  layout?: "row" | "stack";
  /** 只承载外边距（`mb-3` / `mt-2` / `shrink-0` …） */
  className?: string;
}

export function ErrorBanner({
  message,
  onRetry,
  actions,
  layout = "row",
  className,
}: ErrorBannerProps) {
  if (layout === "stack") {
    return (
      <div className={cn(SHELL, "flex flex-col gap-2", className)}>
        <span className="min-w-0">{message}</span>
        {(onRetry !== undefined || actions !== undefined) && (
          <div className="flex flex-col gap-2">
            {onRetry !== undefined && (
              <Button size="small" block onClick={onRetry}>
                重试
              </Button>
            )}
            {actions}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className={cn(SHELL, "flex items-center gap-3", className)}>
      <span className="min-w-0 flex-1">{message}</span>
      {onRetry !== undefined && (
        <Button size="small" onClick={onRetry}>
          重试
        </Button>
      )}
      {actions}
    </div>
  );
}
