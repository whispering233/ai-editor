import { useState } from "react";
import { Button, Switch } from "antd";
import { CopyOutlined } from "@ant-design/icons";
import { cn } from "@/lib/utils";

const SHELL_CLASS = "rounded-md border border-border bg-muted/40";

const BODY_CLASS = "max-h-96 overflow-auto p-2 font-mono text-xs leading-5";

const LINE_CLASS = "flex min-h-5";

const LINE_NUMBER_CLASS = "min-w-6 shrink-0 select-none pr-2 text-right tabular-nums text-muted-foreground/70";

export interface TextBlockProps {
  text: string;
  label: string;
  onCopy?: (text: string) => void;
  defaultWrap?: boolean;
  className?: string;
}

export function TextBlock({ text, label, onCopy, defaultWrap = true, className }: TextBlockProps) {
  const [wrap, setWrap] = useState(defaultWrap);
  const lines = text.split("\n");

  return (
    <div className={cn(SHELL_CLASS, className)}>
      <div className="flex items-center gap-2 border-b border-border/60 px-2 py-1">
        <span className="text-xs text-muted-foreground">换行</span>
        <Switch size="small" checked={wrap} onChange={setWrap} aria-label="换行" />
        {onCopy !== undefined && (
          <Button
            size="small"
            type="text"
            icon={<CopyOutlined />}
            className="ml-auto"
            onClick={() => onCopy(text)}
          >
            复制
          </Button>
        )}
      </div>
      <div
        role="region"
        aria-label={label}
        className={cn(BODY_CLASS, wrap ? "whitespace-pre-wrap" : "whitespace-pre")}
      >
        {lines.map((line, index) => (
          <div key={index} className={LINE_CLASS}>
            <span aria-hidden className={LINE_NUMBER_CLASS}>
              {index + 1}
            </span>
            <span className="min-w-0 flex-1 break-words">{line}</span>
          </div>
        ))}
      </div>
    </div>
  );
}