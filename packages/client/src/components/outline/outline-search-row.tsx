// 大纲树 rail 的搜索行（定位型，2026-12）：header 下常驻、不随行区滚动。
//
// 纯展示 + 回调：命中由页面用 `lib/outline-search.ts` 的 `matchOutlineNodes` 算，
// 本组件只管输入、命中列表与「点一条」的事件。命中列表**内联**（不用浮层：rail 的
// `overflow-y-auto` 会裁掉绝对定位面板，portal 又会脱离 rail 的焦点顺序）。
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
  /** 筛选是否生效（生效时命中只在筛选结果内，给一行说明） */
  filterActive?: boolean;
  /** 卷 / 章编号徽标映射（`numberOutline(outline).labels`；场没有） */
  labels: ReadonlyMap<string, string>;
  /** 输入框占位文案（缺省「搜索大纲…」；写作 rail 用「搜索卷章…」） */
  placeholder?: string;
  /** 命中行尾的附加提示（如卷命中的「N 章命中」）；null = 不显示 */
  hintOf?: (hit: OutlineSearchHit) => string | null;
  /** 覆盖外层容器（画布工具条里用 `w-48 px-0 pb-0` 收掉 rail 的内距） */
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
