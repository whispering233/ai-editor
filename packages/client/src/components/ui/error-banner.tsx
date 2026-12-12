import type { ReactNode } from "react";
import { Button } from "antd";

import { cn } from "@/lib/utils";

const SHELL =
  "rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive";

export interface ErrorBannerProps {
  message: ReactNode;
  onRetry?: () => void;
  actions?: ReactNode;
  layout?: "row" | "stack";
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
