import { cn } from "../../lib/utils";

export interface DropIndicatorProps {
  position: "top" | "bottom";
}

export function DropIndicator({ position }: DropIndicatorProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-x-0 z-10 flex items-center",
        position === "top" ? "-top-[3px]" : "-bottom-[3px]",
      )}
    >
      <span className="size-2 shrink-0 rounded-full bg-primary" />
      <span className="h-[3px] flex-1 rounded-full bg-primary" />
      <span className="size-2 shrink-0 rounded-full bg-primary" />
    </div>
  );
}
