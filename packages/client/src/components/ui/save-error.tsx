import type { ReactElement, ReactNode } from "react";
import { cn } from "../../lib/utils";

export function SaveError({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}): ReactElement {
  return <p className={cn("text-sm text-error-text", className)}>{children}</p>;
}