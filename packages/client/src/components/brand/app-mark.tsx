import { cn } from "../../lib/utils";

export interface AppMarkProps {
  className?: string;
}

export function AppMark({ className }: AppMarkProps) {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
      className={cn("shrink-0", className)}
    >
      <g fill="none" stroke="currentColor" strokeLinecap="round">
        <path d="M12 10 V54" strokeWidth={7} />
        <path d="M26 18 H55" strokeWidth={6} />
        <path d="M26 32 H44" strokeWidth={6} />
        <path d="M26 46 H35" strokeWidth={6} />
      </g>
    </svg>
  );
}
