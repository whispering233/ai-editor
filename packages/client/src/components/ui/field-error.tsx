import type { ReactElement, ReactNode } from "react";
import { cn } from "../../lib/utils";

export function FieldError({
  children,
  className,
  as = "p",
}: {
  children: ReactNode;
  className?: string;
  as?: "p" | "span";
}): ReactElement {
  const Tag = as;
  return <Tag className={cn("text-xs text-error-text", className)}>{children}</Tag>;
}