import { useRef, useState } from "react";
import { HolderOutlined } from "@ant-design/icons";
import { Button, Input } from "antd";
import type { InputRef } from "antd";
import { enterBehavior, moveArrayItem } from "@/lib/tags-editor";
import { cn } from "@/lib/utils";
import { SuggestionDatalist } from "./suggestion-datalist";
import { RefChip } from "./ref-chip";

const SUGGESTIONS_LIST_ID = "entity-tags-suggestions";

export interface TagsEditorProps {
  values: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  suggestions?: readonly string[];
  quickTags?: readonly string[];
}

export function TagsEditor({ values, onChange, placeholder, suggestions, quickTags }: TagsEditorProps) {
  const inputRefs = useRef<Array<InputRef | null>>([]);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  return (
    <div className="flex flex-col gap-1.5">
      {values.map((v, i) => (
        <div
          key={i}
          className={cn(
            "flex items-center gap-1.5 rounded-md px-0.5 py-0.5 transition-colors",
            dragIndex === i && "opacity-40",
            dragOverIndex === i &&
              dragIndex !== null &&
              dragIndex !== i &&
              "bg-muted/60 ring-1 ring-ring",
          )}
          onDragOver={(e) => {
            if (dragIndex === null) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            if (dragOverIndex !== i) setDragOverIndex(i);
          }}
          onDrop={(e) => {
            if (dragIndex === null) return;
            e.preventDefault();
            if (dragIndex !== i) onChange(moveArrayItem(values, dragIndex, i));
            setDragIndex(null);
            setDragOverIndex(null);
          }}
        >
          <span className="flex shrink-0 cursor-grab active:cursor-grabbing">
            <Button
              color="default"
              variant="text"
              size="small"
              draggable
              title="拖拽排序"
              aria-label="拖拽排序"
              onDragStart={(e) => {
                setDragIndex(i);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", String(i));
              }}
              onDragEnd={() => {
                setDragIndex(null);
                setDragOverIndex(null);
              }}
              icon={<HolderOutlined className="text-base" />}
            />
          </span>
          <Input
            value={v}
            onChange={(e) => {
              const next = [...values];
              next[i] = e.target.value;
              onChange(next);
            }}
            ref={(el) => {
              inputRefs.current[i] = el;
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              const b = enterBehavior(values, i);
              if (!b) return;
              if (b.append) onChange([...values, ""]);
              requestAnimationFrame(() => inputRefs.current[b.focusIndex]?.focus());
            }}
            placeholder={placeholder}
            list={suggestions && suggestions.length > 0 ? SUGGESTIONS_LIST_ID : undefined}
            className="flex-1"
          />
          <Button onClick={() => onChange(values.filter((_, j) => j !== i))}>删除</Button>
        </div>
      ))}
      <Button className="self-start" onClick={() => onChange([...values, ""])}>
        + 添加
      </Button>
      {quickTags && quickTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-xs text-muted-foreground">已有标签：</span>
          {quickTags
            .filter((t) => !values.includes(t))
            .map((t) => (
              <RefChip key={t} onClick={() => onChange([...values, t])} className="text-xs">
                {t}
              </RefChip>
            ))}
        </div>
      )}
      {suggestions && suggestions.length > 0 && (
        <SuggestionDatalist id={SUGGESTIONS_LIST_ID} options={suggestions} />
      )}
    </div>
  );
}
