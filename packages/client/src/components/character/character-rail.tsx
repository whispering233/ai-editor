import type { ReactNode } from "react";
import { Input, Select } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import { skeletonClass } from "@/lib/styles";
import { ErrorBanner } from "@/components/ui/error-banner";
import { cn } from "../../lib/utils";
import { RAIL_SORT_OPTIONS, type CharacterRailItem } from "../../lib/character-workbench";

export const RAIL_WIDTH_CLASS = "w-60";

export interface CharacterRailProps {
  items: CharacterRailItem[];
  selectedId: string | null;
  loading: boolean;
  error: string | null;
  qInput: string;
  onQInputChange: (value: string) => void;
  sortValue: string;
  onSortChange: (value: string) => void;
  overflowHint: string;
  onSelect: (id: string) => void;
  onRetry: () => void;
  headerExtra?: ReactNode;
  emptyAction?: ReactNode;
  className?: string;
}

export function CharacterRail({
  items,
  selectedId,
  loading,
  error,
  qInput,
  onQInputChange,
  sortValue,
  onSortChange,
  overflowHint,
  onSelect,
  onRetry,
  headerExtra,
  emptyAction,
  className,
}: CharacterRailProps) {
  return (
    <aside
      className={cn("flex shrink-0 flex-col border-r border-border", RAIL_WIDTH_CLASS, className)}
    >
      <div className="flex shrink-0 flex-col gap-2 border-b border-border px-3 py-2">
        <div className="w-48">
          <Input
            prefix={<SearchOutlined />}
            allowClear
            value={qInput}
            onChange={(e) => onQInputChange(e.target.value)}
            placeholder="搜索人物名称…"
          />
        </div>
        <div className="flex items-center gap-2">
          <Select
            size="small"
            className="min-w-0 flex-1"
            value={sortValue}
            onChange={onSortChange}
            options={RAIL_SORT_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
            popupMatchSelectWidth={false}
            aria-label="排序"
          />
          {headerExtra}
        </div>
        {overflowHint !== "" && <p className="text-xs text-muted-foreground">{overflowHint}</p>}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {error !== null && <ErrorBanner layout="stack" message={error} onRetry={onRetry} />}

        {error === null && loading && items.length === 0 && (
          <div className="space-y-1.5">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className={cn(skeletonClass, "h-8")} />
            ))}
          </div>
        )}

        {error === null && !loading && items.length === 0 && (
          <div className="px-2 py-6 text-center">
            <p className="text-xs text-muted-foreground">
              {qInput.trim() === "" ? "还没有人物" : "没有匹配的人物"}
            </p>
            {qInput.trim() === "" && emptyAction !== undefined && (
              <div className="mt-3">{emptyAction}</div>
            )}
          </div>
        )}

        {error === null && items.length > 0 && (
          <ul className="space-y-0.5">
            {items.map((item) => {
              const selected = item.id === selectedId;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    data-character-id={item.id}
                    onClick={() => onSelect(item.id)}
                    title={item.role === "" ? item.name : `${item.name}（${item.role}）`}
                    className={cn(
                      "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left transition-colors",
                      selected ? "bg-accent text-foreground" : "text-foreground hover:bg-muted",
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate text-sm">{item.name}</span>
                    {item.role !== "" && (
                      <span className="max-w-[45%] shrink-0 truncate text-xs text-character-role">
                        {item.role}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
