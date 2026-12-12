import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import { PageTitle } from "./page-title";

export function PageDivider({ className }: { className?: string }) {
  return <div className={cn("h-px w-full shrink-0 bg-border", className)} />;
}

export interface PageHeaderProps {
  title?: ReactNode;
  titleNode?: ReactNode;
  leading?: ReactNode;
  action?: ReactNode;
  description?: ReactNode;
  controls?: ReactNode;
  divider?: boolean;
  truncateTitle?: boolean;
  className?: string;
}

export function PageHeader({
  title,
  titleNode,
  leading,
  action,
  description,
  controls,
  divider = true,
  truncateTitle,
  className,
}: PageHeaderProps) {
  return (
    <header className={cn("mb-4 flex shrink-0 flex-col", className)}>
      <div className={cn("flex items-center gap-3", leading !== undefined && "flex-wrap")}>
        {leading !== undefined && <div className="flex shrink-0 items-center">{leading}</div>}
        {titleNode ?? (
          <PageTitle className={cn("min-w-0", truncateTitle && "truncate")}>{title}</PageTitle>
        )}
        {action !== undefined && (
          <div
            className={cn(
              "ml-auto flex items-center gap-2",
              leading !== undefined ? "min-w-0 flex-wrap justify-end" : "shrink-0",
            )}
          >
            {action}
          </div>
        )}
      </div>
      {description !== undefined && <div className="mt-1">{description}</div>}
      {controls !== undefined && (
        <div className="mt-3 flex flex-wrap items-center gap-3">{controls}</div>
      )}
      {divider && (
        <div className="mt-3">
          <PageDivider />
        </div>
      )}
    </header>
  );
}
