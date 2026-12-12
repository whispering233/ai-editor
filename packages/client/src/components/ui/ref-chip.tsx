import type { MouseEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";

const SHELL_CLASS =
  "inline-flex items-center gap-1 rounded-sm border border-border px-1.5 py-0.5 hover:bg-muted";

const TONE_CLASS = {
  default: "text-foreground",
  muted: "text-muted-foreground hover:text-foreground",
  primary: "text-primary",
} as const;

export type RefChipTone = keyof typeof TONE_CLASS;

export interface RefChipProps {
  children: ReactNode;
  to?: string;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  tone?: RefChipTone;
  ariaExpanded?: boolean;
  draggable?: boolean;
  className?: string;
  title?: string;
}

export function RefChip({
  children,
  to,
  onClick,
  tone = "default",
  ariaExpanded,
  draggable,
  className,
  title,
}: RefChipProps) {
  const shell = cn(SHELL_CLASS, TONE_CLASS[tone], className);
  if (to !== undefined) {
    return (
      <a href={`#${to}`} onClick={onClick} draggable={draggable} title={title} className={shell}>
        {children}
      </a>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      draggable={draggable}
      title={title}
      aria-expanded={ariaExpanded}
      className={shell}
    >
      {children}
    </button>
  );
}
