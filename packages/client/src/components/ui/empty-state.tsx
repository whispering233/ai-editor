import type { ReactNode } from "react";
import { Empty } from "antd";
import { cn } from "@/lib/utils";

const PADDING_CLASS = {
  sm: "py-10",
  md: "py-12",
  lg: "py-14",
} as const;

export interface EmptyStateProps {
  children: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  padding?: keyof typeof PADDING_CLASS;
  className?: string;
}

export function EmptyState({ children, icon, action, padding = "md", className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "rounded-lg border border-dashed border-border px-6 text-center",
        PADDING_CLASS[padding],
        className,
      )}
    >
      {icon}
      <Empty image={false} classNames={{ image: "hidden" }} description={children} />
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
