import { useMemo, useState } from "react";
import type { DragEvent } from "react";
import type { EntitySummary } from "@whispering233/ai-editor-shared";
import { buildTimelineModel, eventDropOrder, eventOrderIntoGroup } from "../../lib/timeline";
import type { RelationSummaryItem } from "../../lib/api";
import { TimelineGroupBlock, type TimelineDragSource } from "./TimelineGroup";

interface GroupView {
  timepoint: EntitySummary | null;
  groupId: string;
  events: EntitySummary[];
}

interface TimelineProps {
  timepoints: EntitySummary[];
  events: EntitySummary[];
  allEvents: EntitySummary[];
  occursAtEdges: RelationSummaryItem[];
  occursCount: (id: string) => number;
  hasOccursData: boolean;
  onMoveTimepoint: (id: string, order: number) => Promise<void>;
  onMoveEvent: (id: string, order: number) => Promise<void>;
  onMoveEventTo: (id: string, timepointId: string | null, order: number) => Promise<void>;
  onRenameTimepoint: (id: string, name: string) => Promise<void>;
  onDeleteTimepoint: (tp: EntitySummary) => void;
  onAddEventAt: (timepointId: string) => void;
  onDetailTimepoint: (tp: EntitySummary) => void;
  onDetail: (ev: EntitySummary) => void;
  onEditName: (id: string, name: string) => Promise<void>;
  onDelete: (ev: EntitySummary) => void;
  onRelationCreated: () => void;
  highlightedTimepointId?: string | null;
}

type DropTarget =
  | { kind: "timepoint"; side: "before" | "after"; groupId: string }
  | {
      kind: "event";
      at: "row" | "group";
      side: "before" | "after";
      groupId: string;
      anchorId: string | null;
    };

export function Timeline({
  timepoints,
  events,
  allEvents,
  occursAtEdges,
  occursCount,
  hasOccursData,
  onMoveTimepoint,
  onMoveEvent,
  onMoveEventTo,
  onRenameTimepoint,
  onDeleteTimepoint,
  onAddEventAt,
  onDetailTimepoint,
  onDetail,
  onEditName,
  onDelete,
  onRelationCreated,
  highlightedTimepointId = null,
}: TimelineProps) {
  const renderModel = useMemo(
    () => buildTimelineModel(timepoints, events, occursAtEdges),
    [timepoints, events, occursAtEdges],
  );
  const orderModel = useMemo(
    () => buildTimelineModel(timepoints, allEvents, occursAtEdges),
    [timepoints, allEvents, occursAtEdges],
  );
  const viewGroups = useMemo<GroupView[]>(
    () => [
      ...renderModel.groups.map((g) => ({
        timepoint: g.timepoint,
        groupId: g.timepoint.id,
        events: g.events,
      })),
      ...(renderModel.ungrouped.length > 0
        ? [{ timepoint: null as EntitySummary | null, groupId: "", events: renderModel.ungrouped }]
        : []),
    ],
    [renderModel],
  );
  const eventGroupOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const g of renderModel.groups) for (const ev of g.events) m.set(ev.id, g.timepoint.id);
    for (const ev of renderModel.ungrouped) m.set(ev.id, "");
    return m;
  }, [renderModel]);
  const timepointIds = useMemo(() => timepoints.map((t) => t.id), [timepoints]);

  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [drag, setDrag] = useState<TimelineDragSource | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [busy, setBusy] = useState(false);

  function insertSideFromEvent(e: DragEvent<HTMLDivElement>): "before" | "after" {
    const rect = e.currentTarget.getBoundingClientRect();
    return e.clientY < rect.top + rect.height / 2 ? "before" : "after";
  }

  function targetIndexOf(groupId: string): number {
    if (groupId === "") return -1;
    return orderModel.groups.findIndex((g) => g.timepoint.id === groupId);
  }

  function setEventDrop(
    e: DragEvent<HTMLDivElement>,
    groupId: string,
    anchor: { at: "row" | "group"; anchorId: string | null },
  ) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const side = insertSideFromEvent(e);
    setDropTarget((prev) => {
      if (
        prev !== null &&
        prev.kind === "event" &&
        prev.at === anchor.at &&
        prev.side === side &&
        prev.groupId === groupId &&
        prev.anchorId === anchor.anchorId
      ) {
        return prev;
      }
      return { kind: "event", at: anchor.at, side, groupId, anchorId: anchor.anchorId };
    });
  }

  function handleTimepointDragStart(e: DragEvent<HTMLDivElement>, g: GroupView) {
    if (g.timepoint === null) return;
    e.dataTransfer.setData("text/plain", g.timepoint.id);
    e.dataTransfer.effectAllowed = "move";
    setDrag({ kind: "timepoint", id: g.timepoint.id });
    setDropTarget(null);
  }

  function handleEventDragStart(e: DragEvent<HTMLDivElement>, ev: EntitySummary) {
    e.dataTransfer.setData("text/plain", ev.id);
    e.dataTransfer.effectAllowed = "move";
    setDrag({ kind: "event", id: ev.id });
    setDropTarget(null);
  }

  function clearDrag() {
    setDrag(null);
    setDropTarget(null);
  }

  function handleGroupDragOver(e: DragEvent<HTMLDivElement>, g: GroupView) {
    const cur = drag;
    if (cur === null) return;
    if (cur.kind === "timepoint" && g.timepoint === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const side = insertSideFromEvent(e);
    if (cur.kind === "timepoint") {
      setDropTarget((prev) =>
        prev !== null &&
        prev.kind === "timepoint" &&
        prev.side === side &&
        prev.groupId === g.groupId
          ? prev
          : { kind: "timepoint", side, groupId: g.groupId },
      );
      return;
    }
    const anchorId =
      g.events.length === 0
        ? null
        : side === "before"
          ? g.events[0].id
          : g.events[g.events.length - 1].id;
    setEventDrop(e, g.groupId, { at: "group", anchorId });
  }

  function handleEventDragOver(e: DragEvent<HTMLDivElement>, ev: EntitySummary, g: GroupView) {
    const cur = drag;
    if (cur === null) return;
    if (cur.kind === "timepoint" && g.timepoint === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (cur.kind === "timepoint") {
      const side = insertSideFromEvent(e);
      setDropTarget((prev) =>
        prev !== null &&
        prev.kind === "timepoint" &&
        prev.side === side &&
        prev.groupId === g.groupId
          ? prev
          : { kind: "timepoint", side, groupId: g.groupId },
      );
      return;
    }
    setEventDrop(e, g.groupId, { at: "row", anchorId: ev.id });
  }

  async function executeEventDrop(
    e: DragEvent<HTMLDivElement>,
    g: GroupView,
    anchorId: string | null,
  ) {
    const cur = drag;
    if (cur === null || cur.kind !== "event" || busy) return;
    e.preventDefault();
    if (anchorId === cur.id) {
      clearDrag();
      return;
    }
    const side = insertSideFromEvent(e);
    const order = eventOrderIntoGroup(
      orderModel.groups,
      orderModel.ungrouped,
      targetIndexOf(g.groupId),
      side,
      cur.id,
    );
    const currentGroupId = eventGroupOf.get(cur.id) ?? "";
    setBusy(true);
    try {
      if (g.groupId === currentGroupId) {
        await onMoveEvent(cur.id, order);
      } else {
        await onMoveEventTo(cur.id, g.groupId === "" ? null : g.groupId, order);
      }
    } finally {
      setBusy(false);
      clearDrag();
    }
  }

  function handleGroupDrop(e: DragEvent<HTMLDivElement>, g: GroupView) {
    const cur = drag;
    if (cur === null || busy) return;
    e.preventDefault();
    if (cur.kind === "timepoint") {
      if (g.timepoint === null) return;
      if (g.groupId === cur.id) {
        clearDrag();
        return;
      }
      const side = insertSideFromEvent(e);
      const order = eventDropOrder(timepointIds, { kind: side, id: g.groupId }, cur.id);
      setBusy(true);
      void onMoveTimepoint(cur.id, order).finally(() => {
        setBusy(false);
        clearDrag();
      });
      return;
    }
    const side = insertSideFromEvent(e);
    const anchorId =
      g.events.length === 0
        ? null
        : side === "before"
          ? g.events[0].id
          : g.events[g.events.length - 1].id;
    void executeEventDrop(e, g, anchorId);
  }

  function handleEventDrop(e: DragEvent<HTMLDivElement>, ev: EntitySummary, g: GroupView) {
    const cur = drag;
    if (cur !== null && cur.kind === "timepoint") {
      handleGroupDrop(e, g);
      return;
    }
    void executeEventDrop(e, g, ev.id);
  }

  function toggleCollapse(groupId: string) {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  }

  return (
    <div className="relative flex flex-col gap-2">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 bottom-0 left-[11px] w-0.5 bg-border"
      />
      {viewGroups.map((g) => {
        const groupLine =
          dropTarget !== null &&
          ((dropTarget.kind === "timepoint" && dropTarget.groupId === g.groupId) ||
            (dropTarget.kind === "event" &&
              dropTarget.at === "group" &&
              dropTarget.groupId === g.groupId));
        const showInsertBefore = groupLine && dropTarget !== null && dropTarget.side === "before";
        const showInsertAfter = groupLine && dropTarget !== null && dropTarget.side === "after";
        const rowLineBefore =
          dropTarget !== null &&
          dropTarget.kind === "event" &&
          dropTarget.at === "row" &&
          dropTarget.side === "before";
        const rowLineAfter =
          dropTarget !== null &&
          dropTarget.kind === "event" &&
          dropTarget.at === "row" &&
          dropTarget.side === "after";
        const eventDragHandlers = {
          onDragStart: handleEventDragStart,
          onDragEnd: clearDrag,
          onDragOver: (e: DragEvent<HTMLDivElement>, ev: EntitySummary) =>
            handleEventDragOver(e, ev, g),
          onDrop: (e: DragEvent<HTMLDivElement>, ev: EntitySummary) => handleEventDrop(e, ev, g),
        };
        return (
          <TimelineGroupBlock
            key={g.groupId === "" ? "__ungrouped__" : g.groupId}
            timepoint={g.timepoint}
            groupId={g.groupId}
            events={g.events}
            collapsed={collapsedGroups.has(g.groupId)}
            dragSource={drag}
            busy={busy}
            occursCount={occursCount}
            hasOccursData={hasOccursData}
            showInsertBefore={showInsertBefore}
            showInsertAfter={showInsertAfter}
            onToggleCollapse={() => toggleCollapse(g.groupId)}
            onRename={onRenameTimepoint}
            onDeleteTimepoint={onDeleteTimepoint}
            onAddEventAt={onAddEventAt}
            onDetailTimepoint={onDetailTimepoint}
            onDragStart={(e) => handleTimepointDragStart(e, g)}
            onDragEnd={clearDrag}
            onDragOver={(e) => handleGroupDragOver(e, g)}
            onDrop={(e) => handleGroupDrop(e, g)}
            eventDrag={eventDragHandlers}
            eventInsertLines={(eventId) => ({
              before:
                rowLineBefore &&
                dropTarget !== null &&
                dropTarget.kind === "event" &&
                dropTarget.anchorId === eventId,
              after:
                rowLineAfter &&
                dropTarget !== null &&
                dropTarget.kind === "event" &&
                dropTarget.anchorId === eventId,
            })}
            onDetail={onDetail}
            onEditName={onEditName}
            onDelete={onDelete}
            onRelationCreated={onRelationCreated}
            highlighted={g.groupId !== "" && g.groupId === highlightedTimepointId}
          />
        );
      })}
    </div>
  );
}
