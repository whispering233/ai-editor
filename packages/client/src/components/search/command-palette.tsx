// 命令面板（`Mod+K`）——跨域检索的唯一实现。
// 契约 = `docs/ui/DESIGN.md` §Components「command-palette」/ `docs/api/170-api-search.md`。
//
// 结构组 = 已加载大纲树的本地匹配（`matchOutlineNodes`，即时、零请求）；
// 正文 + 创作要素两组 = `GET /api/v1/search`（防抖 + AbortController 取消上一次）。
// 跳转先过离开守卫；可编辑区不抢键（判定在 `lib/command-palette.ts`，与 `Mod+B` 同口径）。
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Input } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import { ENTITY_TYPE_LABELS, type SearchRes } from "@whispering233/ai-editor-shared";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { ErrorBanner } from "../ui/error-banner";
import { TypeChip } from "../ui/tag-chip";
import { TYPE_LABEL } from "../outline/dialogs";
import { searchAll } from "../../lib/api";
import {
  buildPaletteRows,
  groupPaletteRows,
  PALETTE_GROUP_LIMIT,
  type PaletteGroup,
  type PaletteRow,
  type PaletteRowBadge,
} from "../../lib/command-palette";
import { confirmLeave } from "../../lib/leave-guard";
import { matchOutlineNodes } from "../../lib/outline-search";
import { SEARCH_DEBOUNCE_MS } from "../../lib/ui-timing";
import { cn } from "../../lib/utils";
import { navigate } from "../../hooks/use-route";
import { useProjectStore } from "../../stores/project";

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** 每组命中总数（结构组 = 本地匹配总数，正文 / 实体 = 服务端 `total`） */
type PaletteTotals = Record<PaletteGroup, number>;

/** 行首类型徽标文案（枚举 → 中文的唯一映射仍在上游：大纲 `TYPE_LABEL` / shared `ENTITY_TYPE_LABELS`） */
function badgeLabel(badge: PaletteRowBadge): string {
  return badge.kind === "outline" ? TYPE_LABEL[badge.type] : ENTITY_TYPE_LABELS[badge.type];
}

export interface CommandPaletteBodyProps {
  query: string;
  onQueryChange: (value: string) => void;
  rows: readonly PaletteRow[];
  selected: number;
  onSelect: (index: number) => void;
  onMove: (delta: number) => void;
  onActivate: (row: PaletteRow) => void;
  totals: PaletteTotals;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

/**
 * 面板正文（纯展示）：Dialog 之外的宿主可分别单测（SSR 直渲染，不依赖 portal）。
 * 空查询 = 一句引导、不渲染分组；请求失败只落在服务端两组的位置，结构组照常可点。
 */
export function CommandPaletteBody({
  query,
  onQueryChange,
  rows,
  selected,
  onSelect,
  onMove,
  onActivate,
  totals,
  loading,
  error,
  onRetry,
}: CommandPaletteBodyProps): ReactNode {
  const grouped = useMemo(() => groupPaletteRows(rows), [rows]);
  const empty = query.trim() === "";
  const selectedRef = useRef<HTMLButtonElement | null>(null);

  // 选中项滚动进可视区（`block: "nearest"` 只在不全可见时滚）
  useEffect(() => {
    selectedRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [selected]);

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>): void {
    // 中文输入法组字期间的回车 / ↑↓ 属于输入法，不当作面板操作
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      onMove(1);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      onMove(-1);
      return;
    }
    if (e.key === "Enter") {
      const row = rows[selected];
      if (row !== undefined) {
        e.preventDefault();
        onActivate(row);
      }
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Input
        autoFocus
        allowClear
        prefix={<SearchOutlined className="text-muted-foreground" />}
        placeholder="搜索章 / 正文 / 创作要素…"
        aria-label="检索"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={onKeyDown}
      />

      {empty ? (
        <p className="caption-text px-1">
          输入关键词：结构（卷 / 章 / 场）即时命中，正文与创作要素自动检索；选中后 Enter 打开。
        </p>
      ) : (
        <div className="max-h-[56vh] overflow-y-auto">
          {grouped.map((group) => (
            <section key={group.group}>
              <p className="caption-text px-2 pt-2 pb-1">{group.label}</p>
              {group.rows.map(({ row, index }) => (
                <button
                  key={row.key}
                  ref={index === selected ? selectedRef : undefined}
                  type="button"
                  // 用 mousemove 而非 mouseenter：确认框/遮罩消失后浏览器会把指针下的元素当作「新进入」
                  // ，mouseenter 会就把选中项改掉（契约要求取消后选中不变）；只有真实移动指针才跟随
                  onMouseMove={() => onSelect(index)}
                  onClick={() => onActivate(row)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left",
                    index === selected ? "bg-accent" : "hover:bg-muted",
                  )}
                >
                  {row.badge !== null && <TypeChip>{badgeLabel(row.badge)}</TypeChip>}
                  <span className="min-w-0 flex-1 truncate text-sm">{row.label}</span>
                  {row.detail !== null && (
                    <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{row.detail}</span>
                  )}
                </button>
              ))}
              {totals[group.group] > group.rows.length && (
                <p className="caption-text px-2 pb-1">共 {totals[group.group]} 条</p>
              )}
            </section>
          ))}

          {/* 请求失败只落在服务端两组的位置：结构组（本地）照常可点，不砸掉它 */}
          {error !== null && (
            <ErrorBanner
              layout="row"
              message={`正文 / 创作要素检索失败：${error}`}
              onRetry={onRetry}
              className="mx-2 my-1"
            />
          )}

          {loading && <p className="caption-text px-2 py-1">检索中…</p>}
          {!loading && error === null && rows.length === 0 && (
            <p className="caption-text px-2 py-1">没有命中</p>
          )}
        </div>
      )}

      <p className="caption-text">↑↓ 选择 · Enter 打开 · Esc 关闭</p>
    </div>
  );
}

/** 命令面板（`AppShell` 只在小说工作区挂载；练习工作区不注册快捷键） */
export function CommandPalette({ open, onOpenChange }: CommandPaletteProps): ReactNode {
  const outline = useProjectStore((s) => s.outline);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [result, setResult] = useState<SearchRes | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState(0);

  // 每次打开归零（关闭时不清：内容不可见，重开由这里重置）
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setDebounced("");
    setResult(null);
    setError(null);
    setLoading(false);
    setSelected(0);
  }, [open]);

  // 输入 → 防抖（空串立刻生效、不发请求）
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed === "") {
      setDebounced("");
      return;
    }
    const timer = window.setTimeout(() => setDebounced(trimmed), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  // 正文 + 实体：防抖后一次请求；输入变化即中止上一次（结果一并清掉，避免旧查询的行挂在新查询下）
  useEffect(() => {
    if (!open || debounced === "") {
      setResult(null);
      setError(null);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    setLoading(true);
    setError(null);
    setResult(null);
    void searchAll(debounced, PALETTE_GROUP_LIMIT, controller.signal)
      .then((res) => {
        if (cancelled) return;
        setResult(res);
        setSelected(0);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [open, debounced, attempt]);

  // 结构组：本地匹配（不请求）——`query` 而不是 `debounced`，打开即出
  const structureHits = useMemo(
    () => (query.trim() === "" ? [] : matchOutlineNodes(outline?.children ?? [], query)),
    [outline, query],
  );

  const rows = useMemo(
    () =>
      buildPaletteRows({
        structure: structureHits,
        chapters: result?.chapters.items ?? [],
        entities: result?.entities.items ?? [],
      }),
    [structureHits, result],
  );

  const totals = useMemo<PaletteTotals>(
    () => ({
      structure: structureHits.length,
      chapter: result?.chapters.total ?? 0,
      entity: result?.entities.total ?? 0,
    }),
    [structureHits.length, result],
  );

  // 行数变化（新查询 / 新响应）后把选中项夹回范围内
  useEffect(() => {
    setSelected((current) => (rows.length === 0 ? 0 : Math.min(current, rows.length - 1)));
  }, [rows.length]);

  const onMove = useCallback(
    (delta: number) => {
      setSelected((current) => {
        if (rows.length === 0) return 0;
        return (current + delta + rows.length) % rows.length;
      });
    },
    [rows.length],
  );

  // 跳转先过离开守卫（同一动作只问一次）；取消 → 面板保持打开、选中不变
  const onActivate = useCallback(
    async (row: PaletteRow) => {
      if (!(await confirmLeave())) return;
      navigate(row.path);
      onOpenChange(false);
    },
    [onOpenChange],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent width="xl">
        <DialogHeader>
          <DialogTitle>检索</DialogTitle>
        </DialogHeader>
        <CommandPaletteBody
          query={query}
          onQueryChange={setQuery}
          rows={rows}
          selected={selected}
          onSelect={setSelected}
          onMove={onMove}
          onActivate={(row) => void onActivate(row)}
          totals={totals}
          loading={loading}
          error={error}
          onRetry={() => setAttempt((n) => n + 1)}
        />
      </DialogContent>
    </Dialog>
  );
}
