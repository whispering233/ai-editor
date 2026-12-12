import type { ReactNode } from "react";
import { tagTintClass } from "../../lib/tag-tint";
import { cn } from "../../lib/utils";

const CHIP_BASE = "inline-flex items-center rounded-sm px-1 py-0.5 text-xs whitespace-nowrap";

export interface TagChipProps {
  children: ReactNode;
  label?: string;
  className?: string;
  title?: string;
}

export function TagChip({ children, label: labelProp, className, title }: TagChipProps) {
  const label = labelProp ?? (typeof children === "string" ? children : "");
  return (
    <span title={title} className={cn(CHIP_BASE, "text-foreground", tagTintClass(label), className)}>
      {children}
    </span>
  );
}

export interface TypeChipProps {
  children: ReactNode;
  className?: string;
  title?: string;
  tone?: "default" | "soft";
}

const TYPE_CHIP_BORDER_CLASS: Record<NonNullable<TypeChipProps["tone"]>, string> = {
  default: "border-type-badge-border",
  soft: "border-type-badge-border-soft",
};

export function TypeChip({ children, className, title, tone = "default" }: TypeChipProps) {
  return (
    <span
      title={title}
      className={cn(
        CHIP_BASE,
        "border bg-accent text-foreground",
        TYPE_CHIP_BORDER_CLASS[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
