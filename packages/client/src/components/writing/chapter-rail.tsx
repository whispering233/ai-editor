import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { RightOutlined } from "@ant-design/icons";
import type { OutlineTree } from "@whispering233/ai-editor-shared";
import type { ExpectedHookItem, WrittenUnresolvedHookItem } from "../../lib/api";
import { entityDetailPath } from "../../lib/entity-paths";
import { HOOK_STATUS_LABEL } from "../../lib/entity-list";
import { formatTextLength } from "../../lib/manuscript";
import { skeletonClass } from "../../lib/styles";
import { ErrorBanner } from "@/components/ui/error-banner";
import { OutlineSearchRow } from "../outline/outline-search-row";
import { matchOutlineNodes, type OutlineSearchHit } from "../../lib/outline-search";
import { cn } from "../../lib/utils";
import { resolveWritingRailSearchPick, type WritingRailRow } from "../../lib/writing";
import { PanelHeader } from "../ui/panel-header";
import { PanelToggleButton } from "../ui/panel-toggle-button";
import { TypeChip } from "../ui/tag-chip";

export interface ChapterRailProps {
  rows: WritingRailRow[];
  outline?: OutlineTree | null;
  selectedId: string | null;
  collapsed: Set<string>;
  onToggleVolume: (volumeId: string) => void;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  className?: string;
  width?: number;
  leading?: ReactNode;
  meta?: ReactNode;
  detailCollapsed?: boolean;
  onToggleDetail?: () => void;
  expectedHooks?: ExpectedHookItem[];
  expectedCollapsed?: boolean;
  onToggleExpected?: () => void;
  writtenUnresolved?: WrittenUnresolvedHookItem[];
}

export function ChapterRail({
  rows,
  outline = null,
  selectedId,
  collapsed,
  onToggleVolume,
  loading = false,
  error = null,
  onRetry,
  className,
  width,
  leading,
  meta,
  detailCollapsed,
  onToggleDetail,
  expectedHooks = [],
  expectedCollapsed = false,
  onToggleExpected,
  writtenUnresolved = [],
}: ChapterRailProps) {
  const selectedRef = useRef<HTMLAnchorElement | null>(null);
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  const [search, setSearch] = useState("");
  const searchHits = useMemo(
    () => matchOutlineNodes(outline?.children ?? [], search, { types: ["volume", "chapter"] }),
    [outline, search],
  );
  const railLabels = useMemo(() => new Map(rows.map((row) => [row.id, row.label])), [rows]);
  const volumeHitCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const hit of searchHits) {
      if (hit.type !== "chapter" || hit.path.length < 2) continue;
      const volumeId = hit.path[hit.path.length - 2]!;
      counts.set(volumeId, (counts.get(volumeId) ?? 0) + 1);
    }
    return counts;
  }, [searchHits]);

  function pickSearchHit(hit: OutlineSearchHit): void {
    const pick = resolveWritingRailSearchPick(hit, collapsed);
    if (pick.expandVolumeId !== null) onToggleVolume(pick.expandVolumeId);
    setSearch("");
    if (pick.navigateChapterId !== null) {
      window.location.hash = `#/writing/${pick.navigateChapterId}`;
      return;
    }
    if (pick.scrollVolumeId !== null) {
      requestAnimationFrame(() => {
        document
          .querySelector(`[data-volume-id="${pick.scrollVolumeId}"]`)
          ?.scrollIntoView({ block: "nearest" });
      });
    }
  }

  const visibleRows = rows.filter(
    (row) => row.kind === "volume" || row.volumeId === null || !collapsed.has(row.volumeId),
  );

  return (
    <aside
      aria-label="卷章导航栏"
      style={width === undefined ? undefined : { width }}
      className={cn("flex shrink-0 flex-col border-r border-border", className)}
    >
      <PanelHeader
        title="卷章"
        leading={leading}
        meta={meta}
        className="mb-0"
        insetClassName={leading !== undefined || onToggleDetail !== undefined ? "px-6" : undefined}
        actions={
          onToggleDetail === undefined ? undefined : (
            <PanelToggleButton
              side="right"
              collapsed={detailCollapsed ?? false}
              label="右侧详情"
              onToggle={onToggleDetail}
            />
          )
        }
      />

      <OutlineSearchRow
        value={search}
        onChange={setSearch}
        hits={searchHits}
        labels={railLabels}
        placeholder="搜索卷章…"
        hintOf={(hit) => {
          if (hit.type === "volume") return `${volumeHitCount.get(hit.id) ?? 0} 章命中`;
          const volumeId = hit.path.length >= 2 ? hit.path[hit.path.length - 2]! : null;
          return volumeId !== null ? (railLabels.get(volumeId) ?? null) : null;
        }}
        onPick={pickSearchHit}
      />

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {error !== null ? (
          <ErrorBanner layout="stack" message={error} onRetry={onRetry} />
        ) : loading ? (
          <div className="space-y-1.5">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className={cn(skeletonClass, "h-8")} />
            ))}
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="px-2 py-6 text-center">
            <p className="text-xs text-muted-foreground">还没有章节</p>
          </div>
        ) : (
          <ul className="space-y-0.5">
            {visibleRows.map((row) => {
              if (row.kind === "volume") {
                const isCollapsed = collapsed.has(row.id);
                const volumeContent = (
                  <>
                    {row.chapterCount > 0 ? (
                      <span className="-ml-2 flex w-6 shrink-0 items-center justify-center">
                        <RightOutlined
                          className={cn(
                            "text-sm transition-transform",
                            !isCollapsed && "rotate-90",
                          )}
                        />
                      </span>
                    ) : (
                      <span className="-ml-2 w-6 shrink-0" aria-hidden />
                    )}
                    <TypeChip className="min-w-14 shrink-0 justify-center tabular-nums">
                      {row.label}
                    </TypeChip>
                    <span className="min-w-0 flex-1 truncate text-sm" title={row.title}>
                      {row.title}
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {row.chapterCount}章
                    </span>
                  </>
                );
                return (
                  <li key={row.id}>
                    {row.chapterCount > 0 ? (
                      <button
                        type="button"
                        data-volume-id={row.id}
                        onClick={() => onToggleVolume(row.id)}
                        aria-expanded={!isCollapsed}
                        aria-label={`${isCollapsed ? "展开" : "折叠"}「${row.title}」`}
                        className="flex h-8 w-full items-center gap-2 rounded-sm px-2 text-left text-foreground transition-colors hover:bg-muted"
                      >
                        {volumeContent}
                      </button>
                    ) : (
                      <div
                        data-volume-id={row.id}
                        className="flex h-8 w-full items-center gap-2 rounded-sm px-2 text-foreground"
                      >
                        {volumeContent}
                      </div>
                    )}
                  </li>
                );
              }

              const selected = row.id === selectedId;
              const lengthLabel = formatTextLength(row.textLength);
              return (
                <Fragment key={row.id}>
                  <li>
                    <a
                      ref={selected ? selectedRef : undefined}
                      data-chapter-id={row.id}
                      href={`#/writing/${row.id}`}
                      aria-current={selected ? "page" : undefined}
                      className={cn(
                        "flex h-8 w-full items-center gap-2 rounded-sm px-2 text-foreground transition-colors",
                        selected ? "bg-accent text-foreground" : "hover:bg-muted",
                      )}
                    >
                      <span className="-ml-2 w-6 shrink-0" aria-hidden />
                      <TypeChip
                        tone="soft"
                        className="min-w-14 shrink-0 justify-center tabular-nums"
                      >
                        {row.label}
                      </TypeChip>
                      <span className="min-w-0 flex-1 truncate text-sm" title={row.title}>
                        {row.title}
                      </span>
                      {lengthLabel !== null && (
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          {lengthLabel}
                        </span>
                      )}
                    </a>
                  </li>
                  {selected && onToggleExpected !== undefined && expectedHooks.length > 0 && (
                    <li>
                      <button
                        type="button"
                        onClick={onToggleExpected}
                        aria-expanded={!expectedCollapsed}
                        className="flex h-8 w-full items-center gap-2 rounded-sm px-2 text-left text-muted-foreground transition-colors hover:bg-muted"
                      >
                        <span className="-ml-2 flex w-6 shrink-0 items-center justify-center">
                          <RightOutlined
                            className={cn(
                              "text-sm transition-transform",
                              !expectedCollapsed && "rotate-90",
                            )}
                          />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-xs">
                          本章待回收 · {expectedHooks.length}
                        </span>
                      </button>
                      {!expectedCollapsed && (
                        <ul className="space-y-0.5">
                          {expectedHooks.map((hook) => (
                            <li key={hook.id}>
                              <a
                                href={`#${entityDetailPath("hook", hook.id)}`}
                                data-expected-hook-id={hook.id}
                                className="flex h-7 items-center gap-2 rounded-sm px-2 text-foreground transition-colors hover:bg-muted"
                              >
                                <span className="-ml-2 w-6 shrink-0" aria-hidden />
                                <span
                                  className="min-w-0 flex-1 truncate text-sm"
                                  title={hook.name}
                                >
                                  {hook.name}
                                </span>
                                <span className="shrink-0 text-xs text-muted-foreground">
                                  {HOOK_STATUS_LABEL[hook.status] ?? hook.status}
                                </span>
                              </a>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  )}
                  {selected && writtenUnresolved.length > 0 && (
                    <li>
                      <a
                        href="#/hooks"
                        title="预计回收的章已经写过正文，但伏笔还没回收"
                        className="flex h-8 w-full items-center gap-2 rounded-sm px-2 text-muted-foreground transition-colors hover:bg-muted"
                      >
                        <span className="-ml-2 w-6 shrink-0" aria-hidden />
                        <span className="min-w-0 flex-1 truncate text-xs">
                          已写未回收 · {writtenUnresolved.length}
                        </span>
                      </a>
                    </li>
                  )}
                </Fragment>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
