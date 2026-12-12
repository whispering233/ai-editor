import { cn } from "@/lib/utils";
import { skeletonClass } from "@/lib/styles";

const SHELL_CLASS = "space-y-3 rounded-lg border border-border p-4";

const ROW_CLASS = "h-9";

export interface SkeletonBlockProps {
  rows?: number;
  className?: string;
}

export function SkeletonBlock({ rows = 3, className }: SkeletonBlockProps) {
  return (
    <div className={cn(SHELL_CLASS, className)}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className={cn(skeletonClass, ROW_CLASS)} />
      ))}
    </div>
  );
}
