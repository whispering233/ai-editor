import { HolderOutlined } from "@ant-design/icons";
import { cn } from "../../lib/utils";

export interface ResizeHandleProps {
  label: string;
  active: boolean;
  onStart: (clientX: number) => void;
  onMove: (clientX: number) => void;
  onEnd: () => void;
}

export function ResizeHandle({ label, active, onStart, onMove, onEnd }: ResizeHandleProps) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      title={label}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        onStart(e.clientX);
      }}
      onPointerMove={(e) => onMove(e.clientX)}
      onPointerUp={onEnd}
      onPointerCancel={onEnd}
      className={cn(
        "group relative z-10 h-full w-1.5 shrink-0 cursor-col-resize touch-none bg-transparent transition-colors hover:bg-border",
        active && "bg-border",
      )}
    >
      <HolderOutlined className="absolute inset-y-0 left-1/2 text-base -translate-x-1/2 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
    </div>
  );
}