import { useState } from "react";
import type { DragEvent, MouseEvent } from "react";
import { Button, Input } from "antd";
import type { EntitySummary } from "@whispering233/ai-editor-shared";
import { DeleteOutlined, PlusOutlined, RightOutlined } from "@ant-design/icons";
import { RowContextMenu } from "../entity/row-context-menu";
import { DropIndicator } from "../ui/drop-indicator";
import { cn } from "../../lib/utils";
import { useSaveShortcut } from "../../lib/save-shortcut";
import { TimelineEvent, type EventDragHandlers } from "./TimelineEvent";
import { MAX_ENTITY_NAME_CHARS } from "@whispering233/ai-editor-shared";

export type TimelineDragSource = { kind: "timepoint"; id: string } | { kind: "event"; id: string };

interface TimelineGroupBlockProps {
  timepoint: EntitySummary | null;
  groupId: string;
  events: EntitySummary[];
  collapsed: boolean;
  dragSource: TimelineDragSource | null;
  busy: boolean;
  occursCount: (id: string) => number;
  hasOccursData: boolean;
  showInsertBefore: boolean;
  showInsertAfter: boolean;
  onToggleCollapse: () => void;
  onRename: (id: string, name: string) => Promise<void>;
  onDeleteTimepoint: (tp: EntitySummary) => void;
  onAddEventAt: (timepointId: string) => void;
  onDetailTimepoint: (tp: EntitySummary) => void;
  onDragStart: (e: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  onDragOver: (e: DragEvent<HTMLDivElement>) => void;
  onDrop: (e: DragEvent<HTMLDivElement>) => void;
  eventDrag: EventDragHandlers;
  eventInsertLines: (eventId: string) => { before: boolean; after: boolean };
  onDetail: (ev: EntitySummary) => void;
  onEditName: (id: string, name: string) => Promise<void>;
  onDelete: (ev: EntitySummary) => void;
  onRelationCreated: () => void;
  highlighted?: boolean;
}

export function TimelineGroupBlock({
  timepoint,
  groupId,
  events,
  collapsed,
  dragSource,
  busy,
  occursCount,
  hasOccursData,
  showInsertBefore,
  showInsertAfter,
  onToggleCollapse,
  onRename,
  onDeleteTimepoint,
  onAddEventAt,
  onDetailTimepoint,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  eventDrag,
  eventInsertLines,
  onDetail,
  onEditName,
  onDelete,
  onRelationCreated,
  highlighted = false,
}: TimelineGroupBlockProps) {
  const [editing, setEditing] = useState(false);
  const [nameValue, setNameValue] = useState("");
  const [saving, setSaving] = useState(false);
  const isUngrouped = timepoint === null;
  const title = isUngrouped ? "未挂载" : timepoint.name;
  const groupDragging =
    dragSource !== null && dragSource.kind === "timepoint" && dragSource.id === groupId;

  function startRename() {
    if (timepoint === null) return;
    setNameValue(timepoint.name);
    setEditing(true);
  }

  async function commitRename() {
    if (timepoint === null || saving) return;
    const name = nameValue.trim();
    if (name === "" || name === timepoint.name) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await onRename(timepoint.id, name);
      setEditing(false);
    } catch {
      return false;
    } finally {
      setSaving(false);
    }
  }

  useSaveShortcut(() => commitRename(), editing);

  function handleRowClick(e: MouseEvent<HTMLDivElement>) {
    if (timepoint === null) return;
    if ((e.target as HTMLElement).closest("button, input, a")) return;
    if (editing) return;
    onDetailTimepoint(timepoint);
  }

  return (
    <div className="relative flex flex-col gap-2">
      {showInsertBefore && <DropIndicator position="top" />}
      {showInsertAfter && <DropIndicator position="bottom" />}
      {(() => {
        const rowProps = {
          "data-timepoint-id": isUngrouped ? undefined : groupId,
          tabIndex: isUngrouped ? undefined : -1,
          draggable: !isUngrouped && !busy && !editing,
          onDragStart,
          onDragEnd,
          onDragOver,
          onDrop,
          onClick: handleRowClick,
          title: !isUngrouped ? "拖拽调整时间点顺序（组内事件不动）" : undefined,
          className: cn(
            "flex items-start",
            !isUngrouped && groupDragging && "opacity-50",
            highlighted && "rounded-md bg-primary/10 ring-1 ring-primary/30 ring-inset",
          ),
        };
        const rowChildren = (
          <>
            <div className="w-[22px] shrink-0">
              <span
                aria-hidden="true"
                className={cn(
                  "relative z-10 mx-auto mt-[6px] block size-4 rounded-full border-2 bg-background",
                  isUngrouped ? "border-dashed border-border" : "border-primary",
                )}
              />
            </div>
            <div className="flex min-w-0 flex-1 items-center gap-2 px-3 py-1">
              <Button
                color="default" variant="text"
                size="small"
                draggable={false}
                aria-expanded={!collapsed}
                aria-label={`${collapsed ? "展开" : "折叠"}「${title}」组`}
                onClick={onToggleCollapse}
                icon={
                  <RightOutlined
                    className={cn(
                      "text-base transition-transform duration-200",
                      !collapsed && "rotate-90",
                    )}
                  />
                }
              />
              {editing ? (
                <div className="w-40">
                  <Input
                    size="small"

                    autoComplete="off"
                    autoFocus
                    value={nameValue}
                    onChange={(e) => setNameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void commitRename();
                      } else if (e.key === "Escape") {
                        setEditing(false);
                      }
                    }}
                    onBlur={() => void commitRename()}
                    maxLength={MAX_ENTITY_NAME_CHARS}
                    aria-label="时间点名称"
                  />
                </div>
              ) : (
                <span
                  className={cn(
                    "min-w-0 truncate text-sm font-medium",
                    isUngrouped
                      ? "text-muted-foreground italic"
                      : "cursor-text text-foreground hover:underline",
                  )}
                  title={title}
                  onClick={(e) => {
                    if (timepoint === null) return;
                    e.stopPropagation();
                    startRename();
                  }}
                >
                  {title}
                </span>
              )}
              <span className="ml-auto flex shrink-0 items-center gap-1">
                <span className="shrink-0 text-xs text-muted-foreground">
                  {events.length} 个事件
                </span>
                {timepoint !== null && !editing && (
                  <Button
                    color="default" variant="text"
                    size="small"
                    draggable={false}
                    title="在此时间点新建事件"
                    aria-label={`在此时间点新建事件`}
                    onClick={() => onAddEventAt(groupId)}
                    icon={<PlusOutlined className="text-sm" />}
                  />
                )}
                {timepoint !== null && !editing && (
                  <Button
                    color="default" variant="text"
                    size="small"
                    draggable={false}
                    title="移入回收站"
                    aria-label={`移入回收站「${timepoint.name}」`}
                    onClick={() => onDeleteTimepoint(timepoint)}
                    icon={<DeleteOutlined className="text-sm" />}
                  />
                )}
              </span>
            </div>
          </>
        );
        return timepoint !== null && !editing ? (
          <RowContextMenu
            focus={{ focus_entity_type: "timepoint", focus_entity_id: groupId }}
            source={{ type: "timepoint", id: groupId, name: timepoint.name }}
            onCreated={onRelationCreated}
            trigger={<div {...rowProps} />}
          >
            {rowChildren}
          </RowContextMenu>
        ) : (
          <div {...rowProps}>{rowChildren}</div>
        );
      })()}
      {!collapsed && (
        <div className="flex flex-col gap-2">
          {events.map((ev) => {
            const lines = eventInsertLines(ev.id);
            return (
              <TimelineEvent
                key={ev.id}
                ev={ev}
                occursCount={occursCount}
                hasOccursData={hasOccursData}
                dragging={
                  dragSource !== null && dragSource.kind === "event" && dragSource.id === ev.id
                }
                busy={busy}
                showInsertBefore={lines.before}
                showInsertAfter={lines.after}
                eventDrag={eventDrag}
                onDetail={onDetail}
                onEditName={onEditName}
                onDelete={onDelete}
                onRelationCreated={onRelationCreated}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
