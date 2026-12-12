import type { ReactNode } from "react";
import { SearchOutlined } from "@ant-design/icons";
import { Input } from "antd";
import { TYPE_LABEL } from "./dialogs";
import { OUTLINE_SEARCH_LIMIT, type OutlineSearchHit } from "../../lib/outline-search";
import { cn } from "../../lib/utils";

export interface OutlineSearchRowProps {
  value: string;
  onChange: (value: string) => void;
  hits: readonly OutlineSearchHit[];
  filterActive?: boolean;
  labels: ReadonlyMap<string, string>;
  placeholder?: string;
  hintOf?: (hit: OutlineSearchHit) => string | null;
  className?: string;
  onPick: (hit: OutlineSearchHit) => void;
}

export function OutlineSearchRow({
  value,
  onChange,
  hits,
  filterActive = false,
  labels,
  placeholder = "搜索大纲…",
  hintOf,
  className,
  onPick,
}: OutlineSearchRowProps): ReactNode {
  const open = value.trim() !== "";
  return (
    <div className={cn("shrink-0 px-3 pb-1", className)}>
      <Input
        size="small"
        allowClear
        prefix={<SearchOutlined className="text-muted-foreground" />}
        placeholder={placeholder}
        aria-label={placeholder.replace(/…$/, "")}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {open && (
        <div className="mt-1 max-h-52 overflow-y-auto rounded-md border border-border bg-popover">
          {filterActive && (
            <p className="px-2 py-1 text-xs text-muted-foreground">筛选中，只在筛选结果内搜索</p>
          )}
          {hits.length === 0 ? (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">无命中</p>
          ) : (
            hits.slice(0, OUTLINE_SEARCH_LIMIT).map((hit) => {
              const label = labels.get(hit.id);
              const hint = hintOf?.(hit) ?? null;
              return (
                <button
                  key={hit.id}
                  type="button"
                  onClick={() => onPick(hit)}
                  className="flex h-7 w-full shrink-0 items-center gap-2 px-2 text-left text-sm text-foreground transition-colors hover:bg-muted"
                  title={hit.title}
                >
                  <span className="shrink-0 text-xs text-muted-foreground">{TYPE_LABEL[hit.type]}</span>
                  {hit.type !== "scene" && label !== undefined && (
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{label}</span>
                  )}
                  <span className="min-w-0 flex-1 truncate">{hit.title}</span>
                  {hint !== null && (
                    <span className="shrink-0 text-xs text-muted-foreground">{hint}</span>
                  )}
                  {hit.field === "summary" && (
                    <span className="shrink-0 text-xs text-muted-foreground">摘要</span>
                  )}
                </button>
              );
            })
          )}
          {hits.length > OUTLINE_SEARCH_LIMIT && (
            <p className="px-2 py-1 text-xs text-muted-foreground">
              仅显示前 {OUTLINE_SEARCH_LIMIT} 条（共 {hits.length} 条）
            </p>
          )}
        </div>
      )}
    </div>
  );
}
