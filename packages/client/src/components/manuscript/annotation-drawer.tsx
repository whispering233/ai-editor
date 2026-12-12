import { useEffect, useMemo, useState } from "react";
import { Button, Drawer } from "antd";
import { ANNOTATION_KIND_LABELS, type AnnotationStatus } from "@whispering233/ai-editor-shared";
import {
  ANNOTATION_ACTION_LABELS,
  ANNOTATION_EMPTY_TEXT,
  ANNOTATION_KIND_ALL,
  ANNOTATION_KIND_ALL_LABEL,
  ANNOTATION_KIND_EMPTY_TEXT,
  ANNOTATION_KIND_FILTERS,
  ANNOTATION_ORPHAN_LABEL,
  ANNOTATION_REVIEWING_TEXT,
  ANNOTATION_STATUS_LABELS,
  countAnnotationRows,
  filterAnnotationRows,
  shouldResetAnnotationKindFilter,
  type AnnotationKindFilter,
  type AnnotationRow,
} from "../../lib/annotation-review";
import { TypeChip } from "../ui/tag-chip";
import { cn } from "../../lib/utils";
import { useUiStore } from "../../stores/ui";

const DRAWER_WIDTH = 480;

const ACTIONS: AnnotationStatus[] = ["resolved", "dismissed", "open"];

export function AnnotationList({
  rows,
  filter,
  counts,
  onFilterChange,
  onSelect,
  onStatusChange,
  busyId,
  selectedId,
}: {
  rows: AnnotationRow[];
  filter: AnnotationKindFilter;
  counts: Record<AnnotationKindFilter, number>;
  onFilterChange: (filter: AnnotationKindFilter) => void;
  onSelect: (id: string) => void;
  onStatusChange: (id: string, status: AnnotationStatus) => void;
  busyId: string | null;
  selectedId: string | null;
}) {
  const emptyText = filter === ANNOTATION_KIND_ALL ? ANNOTATION_EMPTY_TEXT : ANNOTATION_KIND_EMPTY_TEXT;
  const firstOrphanIndex = rows.findIndex((row) => row.orphan);
  return (
    <div className="flex flex-col gap-2">
      <AnnotationKindFilterBar filter={filter} counts={counts} onChange={onFilterChange} />
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <ul className="flex flex-col gap-1">
            {rows.map((row, index) => (
              <li key={`group-${row.id}`} className="contents">
                {index === firstOrphanIndex && (
                  <p className="px-1 pt-1 text-xs text-muted-foreground">{ANNOTATION_ORPHAN_LABEL}</p>
                )}
                <AnnotationRowItem
                  row={row}
                  onSelect={onSelect}
                  onStatusChange={onStatusChange}
                  busy={busyId === row.id}
                  selected={selectedId === row.id}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function AnnotationKindFilterBar({
  filter,
  counts,
  onChange,
}: {
  filter: AnnotationKindFilter;
  counts: Record<AnnotationKindFilter, number>;
  onChange: (filter: AnnotationKindFilter) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="按类型筛选">
      {ANNOTATION_KIND_FILTERS.map((value) => {
        const active = value === filter;
        const label = value === ANNOTATION_KIND_ALL ? ANNOTATION_KIND_ALL_LABEL : ANNOTATION_KIND_LABELS[value];
        return (
          <button
            key={value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(value)}
            className={cn(
              "rounded border px-1.5 py-0.5 text-xs",
              active ? "border-type-badge-border bg-accent" : "border-border text-muted-foreground hover:bg-accent",
            )}
          >
            {label} · {counts[value]}
          </button>
        );
      })}
    </div>
  );
}

function AnnotationRowItem({
  row,
  onSelect,
  onStatusChange,
  busy,
  selected,
}: {
  row: AnnotationRow;
  onSelect: (id: string) => void;
  onStatusChange: (id: string, status: AnnotationStatus) => void;
  busy: boolean;
  selected: boolean;
}) {
  return (
    <li className="rounded-md border border-border">
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        onClick={() => onSelect(row.id)}
        title={row.orphan ? "这一条在当前正文里找不到位置" : "跳到正文"}
        className={cn(
          "flex w-full flex-col gap-0.5 rounded-t-md px-2 py-1.5 text-left",
          selected ? "bg-accent" : "hover:bg-accent",
        )}
      >
        <span className="flex items-center gap-2">
          <TypeChip className="shrink-0">{ANNOTATION_KIND_LABELS[row.kind]}</TypeChip>
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {row.orphan ? `${ANNOTATION_ORPHAN_LABEL} · ${row.quote}` : row.quote}
          </span>
          <span className="shrink-0 text-xs text-muted-foreground">
            {ANNOTATION_STATUS_LABELS[row.status]}
          </span>
        </span>
        <span className="truncate text-sm">{row.body}</span>
      </button>
      <div className="flex items-center justify-end gap-1 px-2 pb-1.5">
        {ACTIONS.filter((status) => status !== row.status).map((status) => (
          <Button
            key={status}
            size="small"
            type="text"
            disabled={busy}
            onClick={() => onStatusChange(row.id, status)}
          >
            {ANNOTATION_ACTION_LABELS[status]}
          </Button>
        ))}
      </div>
    </li>
  );
}

export interface AnnotationDrawerProps {
  chapterTitle: string;
  rows: AnnotationRow[];
  loading: boolean;
  reviewing: boolean;
  busyId: string | null;
  selectedId: string | null;
  error: string | null;
  onRequestReview: () => void;
  onSelect: (id: string) => void;
  onStatusChange: (id: string, status: AnnotationStatus) => void;
  onClose: () => void;
}

export function AnnotationDrawer({
  chapterTitle,
  rows,
  loading,
  reviewing,
  busyId,
  selectedId,
  error,
  onRequestReview,
  onSelect,
  onStatusChange,
  onClose,
}: AnnotationDrawerProps) {
  const setChatPanelSuppressed = useUiStore((s) => s.setChatPanelSuppressed);
  const [filter, setFilter] = useState<AnnotationKindFilter>(ANNOTATION_KIND_ALL);
  const counts = useMemo(() => countAnnotationRows(rows), [rows]);
  const filteredRows = useMemo(() => filterAnnotationRows(rows, filter), [rows, filter]);

  useEffect(() => {
    setChatPanelSuppressed(true);
    return () => useUiStore.getState().setChatPanelSuppressed(false);
  }, [setChatPanelSuppressed]);

  useEffect(() => {
    const selectedKind = selectedId === null ? null : (rows.find((row) => row.id === selectedId)?.kind ?? null);
    if (shouldResetAnnotationKindFilter(filter, selectedKind)) setFilter(ANNOTATION_KIND_ALL);
  }, [filter, rows, selectedId]);

  return (
    <Drawer
      open
      placement="right"
      size={DRAWER_WIDTH}
      zIndex={40}
      mask={false}
      title={`批注 · ${chapterTitle}`}
      onClose={onClose}
      footer={
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            批注只锚定原句，不改正文；改不改由你决定
          </span>
          <Button type="primary" loading={reviewing} onClick={onRequestReview}>
            {reviewing ? ANNOTATION_REVIEWING_TEXT : "审这一章"}
          </Button>
        </div>
      }
    >
      {error !== null && <p className="mb-2 text-sm text-error-text">{error}</p>}
      {loading ? (
        <p className="text-sm text-muted-foreground">加载中…</p>
      ) : (
        <AnnotationList
          rows={filteredRows}
          filter={filter}
          counts={counts}
          onFilterChange={setFilter}
          onSelect={onSelect}
          onStatusChange={onStatusChange}
          busyId={busyId}
          selectedId={selectedId}
        />
      )}
    </Drawer>
  );
}
