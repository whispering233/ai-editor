import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import { PageDivider } from "./page-header";

export interface PanelHeaderProps {
  title: ReactNode;
  leading?: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
  className?: string;
  insetClassName?: string;
}

export function PanelHeader({
  title,
  leading,
  actions,
  meta,
  className,
  insetClassName = "px-3",
}: PanelHeaderProps) {
  return (
    <header className={cn("mb-4 flex shrink-0 flex-col", className)}>
      <div className={cn("flex flex-col", insetClassName)}>
        <div className="flex h-10 min-w-0 items-center gap-2">
          {leading !== undefined && (
            <span className="flex shrink-0 items-center">{leading}</span>
          )}
          <span className="min-w-0 flex-1 truncate text-base font-semibold">{title}</span>
          {actions !== undefined && (
            <span className="flex shrink-0 items-center gap-1">{actions}</span>
          )}
        </div>
        <div className="flex h-6 min-w-0 items-center gap-2">{meta}</div>
      </div>
      <PageDivider />
    </header>
  );
}
