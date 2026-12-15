import { useLayoutEffect, useRef, useState } from "react";
import type { DragEvent, KeyboardEvent, MouseEvent } from "react";
import { Button, Input } from "antd";
import type { EntitySummary } from "@whispering233/ai-editor-shared";
import { DeleteOutlined } from "@ant-design/icons";
import { RowContextMenu } from "../entity/row-context-menu";
import { TagChip } from "../ui/tag-chip";
import { RefChip } from "../ui/ref-chip";
import { DropIndicator } from "../ui/drop-indicator";
import { eventDescription, eventTagsOf } from "../../lib/timeline";
import { useSaveShortcut } from "../../lib/save-shortcut";
import { cn } from "../../lib/utils";
import { MAX_ENTITY_NAME_CHARS } from "@whispering233/ai-editor-shared";

export interface EventDragHandlers {
  onDragStart: (e: DragEvent<HTMLDivElement>, ev: EntitySummary) => void;
  onDragEnd: () => void;
  onDragOver: (e: DragEvent<HTMLDivElement>, ev: EntitySummary) => void;
  onDrop: (e: DragEvent<HTMLDivElement>, ev: EntitySummary) => void;
}

export function useInlineNameEditor(original: string | null, onCommit: (name: string) => Promise<void>) {
  const [editing, setEditing] = useState(false);
  const [nameValue, setNameValue] = useState("");
  const [saving, setSaving] = useState(false);

  async function commit() {
    if (original === null || saving) return;
    const name = nameValue.trim();
    if (name === "" || name === original) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await onCommit(name);
      setEditing(false);
    } catch {
      return false;
    } finally {
      setSaving(false);
    }
  }

  useSaveShortcut(() => commit(), editing);

  function start() {
    if (original === null) return;
    setNameValue(original);
    setEditing(true);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      void commit();
    } else if (e.key === "Escape") {
      setEditing(false);
    }
  }

  return { editing, nameValue, setNameValue, saving, start, commit, handleKeyDown };
}

interface TimelineEventProps {
  ev: EntitySummary;
  occursCount: (id: string) => number;
  hasOccursData: boolean;
  dragging: boolean;
  busy: boolean;
  showInsertBefore: boolean;
  showInsertAfter: boolean;
  eventDrag: EventDragHandlers;
  onDetail: (ev: EntitySummary) => void;
  onEditName: (id: string, name: string) => Promise<void>;
  onDelete: (ev: EntitySummary) => void;
  onRelationCreated: () => void;
}

export function TimelineEvent({
  ev,
  occursCount,
  hasOccursData,
  dragging,
  busy,
  showInsertBefore,
  showInsertAfter,
  eventDrag,
  onDetail,
  onEditName,
  onDelete,
  onRelationCreated,
}: TimelineEventProps) {
  const tags = eventTagsOf(ev);
  const description = eventDescription(ev);
  const count = occursCount(ev.id);
  const { editing, nameValue, setNameValue, start: startEdit, commit: commitEdit, handleKeyDown } = useInlineNameEditor(ev.name, (name) => onEditName(ev.id, name));
  const [expanded, setExpanded] = useState(false);
  const descRef = useRef<HTMLParagraphElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  useLayoutEffect(() => {
    const el = descRef.current;
    if (el === null) return;
    const check = () => {
      if (expanded) return;
      setOverflowing(el.scrollHeight > el.clientHeight + 1);
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, [description, expanded]);

  function handleRowClick(e: MouseEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest("button, input, a")) return;
    if (editing) return;
    onDetail(ev);
  }

  const rowProps = {
    draggable: !busy && !editing,
    onDragStart: (e: DragEvent<HTMLDivElement>) => eventDrag.onDragStart(e, ev),
    onDragEnd: eventDrag.onDragEnd,
    onDragOver: (e: DragEvent<HTMLDivElement>) => eventDrag.onDragOver(e, ev),
    onDrop: (e: DragEvent<HTMLDivElement>) => eventDrag.onDrop(e, ev),
    onClick: handleRowClick,
    title: "拖拽调整事件顺序/挂载；单击查看详情",
    className: cn("relative flex items-start", dragging && "opacity-50"),
  };
  const rowChildren = (
    <>
      {showInsertBefore && <DropIndicator position="top" />}
      {showInsertAfter && <DropIndicator position="bottom" />}
      <div className="w-[22px] shrink-0">
        <span
          aria-hidden="true"
          className="mx-auto mt-[16px] block size-2 rounded-full bg-primary/60"
        />
      </div>
      <div className="min-w-0 flex-1 rounded-md border border-border bg-card px-3 py-2">
        <div className="flex items-center gap-2">
          {editing ? (
            <Input
              size="small"
              className="min-w-0 flex-1"
              autoComplete="off"
              autoFocus
              value={nameValue}
              onChange={(e) => setNameValue(e.target.value)}
              onKeyDown={handleKeyDown}
              onBlur={() => void commitEdit()}
              maxLength={MAX_ENTITY_NAME_CHARS}
              aria-label="事件名称"
            />
          ) : (
            <span
              className="min-w-0 cursor-text truncate font-medium text-foreground hover:underline"
              title="点击编辑名称"
              onClick={(e) => {
                e.stopPropagation();
                startEdit();
              }}
            >
              {ev.name}
            </span>
          )}
          {tags.map((tag) => (
            <TagChip key={tag} className="shrink-0">
              {tag}
            </TagChip>
          ))}
          <span className="ml-auto flex shrink-0 items-center gap-1">
            {hasOccursData && (
              <span className="shrink-0 text-xs text-muted-foreground">{count} 节点</span>
            )}
            <Button
              color="default" variant="text"
              size="small"
              draggable={false}
              icon={<DeleteOutlined className="text-sm" />}
              title="移入回收站"
              aria-label={`${ev.name} 移入回收站`}
              onClick={() => onDelete(ev)}
            />
          </span>
        </div>
        {description.trim() !== "" && (
          <div className="mt-1.5">
            <p
              ref={descRef}
              className={cn(
                "text-sm leading-relaxed text-muted-foreground",
                !expanded && "line-clamp-2",
              )}
            >
              {description}
            </p>
            {(expanded || overflowing) && (
              <RefChip
                draggable={false}
                onClick={() => setExpanded((v) => !v)}
                tone="primary"
                ariaExpanded={expanded}
                className="mt-1 text-xs"
              >
                {expanded ? "收起" : "展开"}
              </RefChip>
            )}
          </div>
        )}
      </div>
    </>
  );
  return editing ? (
    <div {...rowProps}>{rowChildren}</div>
  ) : (
    <RowContextMenu
      focus={{ focus_entity_type: "event", focus_entity_id: ev.id }}
      source={{ type: "event", id: ev.id, name: ev.name }}
      onCreated={onRelationCreated}
      trigger={<div {...rowProps} />}
    >
      {rowChildren}
    </RowContextMenu>
  );
}
