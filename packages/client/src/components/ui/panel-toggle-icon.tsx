import { cn } from "../../lib/utils";

export interface PanelToggleIconProps {
  side: "left" | "right";
  className?: string;
}

export function PanelToggleIcon({ side, className }: PanelToggleIconProps) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cn("shrink-0", className)}
    >
      <rect x={3} y={4} width={18} height={16} rx={2.5} />
      <path d={side === "left" ? "M9 4 V20" : "M15 4 V20"} />
    </svg>
  );
}
