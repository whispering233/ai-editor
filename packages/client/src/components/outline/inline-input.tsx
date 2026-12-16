import { Input } from "antd";
import type { KeyboardEvent } from "react";
import { MAX_NODE_TITLE_CHARS } from "@whispering233/ai-editor-shared";

export interface InlineInputProps {
  value: string;
  onChange: (v: string) => void;
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
  onBlur: () => void;
  placeholder: string;
  maxLength?: number;
}

export function InlineInput({
  value,
  onChange,
  onKeyDown,
  onBlur,
  placeholder,
  maxLength = MAX_NODE_TITLE_CHARS,
}: InlineInputProps) {
  return (
    <Input
      size="small"
      className="min-w-0 flex-1"
      autoComplete="off"
      autoFocus
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
      maxLength={maxLength}
      placeholder={placeholder}
    />
  );
}
