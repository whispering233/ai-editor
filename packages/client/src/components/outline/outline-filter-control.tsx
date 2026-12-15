import type { ReactNode } from "react";
import { FilterOutlined } from "@ant-design/icons";
import { Button, Checkbox, Popover } from "antd";
import { OUTLINE_STATUS, OUTLINE_STATUS_LABEL } from "@whispering233/ai-editor-shared";
import {
  EMPTY_OUTLINE_FILTER,
  isOutlineFilterActive,
  toggleFilterValue,
  type OutlineFilter,
} from "../../lib/outline-tree";
import { cn } from "../../lib/utils";

interface OutlineFilterControlProps {
  filter: OutlineFilter;
  tagOptions: readonly string[];
  onChange: (filter: OutlineFilter) => void;
}

export function FilterPopover({ label, active, children }: { label: string; active: boolean; children: ReactNode }) {
  return (
    <Popover trigger="click" placement="bottomLeft" content={children}>
      <div className={cn("relative rounded-md border bg-card", active ? "border-primary" : "border-border")}>
        <Button type="text" size="small" aria-label={label} title={label} icon={<FilterOutlined />} />
        {active && (
          <span aria-hidden className="absolute right-1 top-1 size-1 rounded-full bg-primary" />
        )}
      </div>
    </Popover>
  );
}

export function StatusFilterSection({ selected, onToggle }: { selected: readonly string[]; onToggle: (status: string) => void }) {
  return (
    <>
      <span className="text-xs text-muted-foreground">状态</span>
      {OUTLINE_STATUS.map((status) => (
        <Checkbox key={status} checked={selected.includes(status)} onChange={() => onToggle(status)}>
          {OUTLINE_STATUS_LABEL[status]}
        </Checkbox>
      ))}
    </>
  );
}

export function TagFilterSection({ selected, tagOptions, onToggle }: { selected: readonly string[]; tagOptions: readonly string[]; onToggle: (tag: string) => void }) {
  return (
    <>
      <span className="text-xs text-muted-foreground">剧情线标签</span>
      {tagOptions.length === 0 ? (
        <span className="text-xs text-muted-foreground">还没有标签</span>
      ) : (
        <div className="flex max-h-56 flex-col gap-1 overflow-y-auto">
          {tagOptions.map((tag) => (
            <Checkbox key={tag} checked={selected.includes(tag)} onChange={() => onToggle(tag)}>
              #{tag}
            </Checkbox>
          ))}
        </div>
      )}
    </>
  );
}

function FilterPanel({ filter, tagOptions, onChange }: OutlineFilterControlProps) {
  return (
    <div className="flex w-56 flex-col gap-2">
      <StatusFilterSection selected={filter.statuses} onToggle={(status) => onChange({ ...filter, statuses: toggleFilterValue(filter.statuses, status) })} />
      <TagFilterSection selected={filter.tags} tagOptions={tagOptions} onToggle={(tag) => onChange({ ...filter, tags: toggleFilterValue(filter.tags, tag) })} />
      <Button type="text" size="small" block disabled={!isOutlineFilterActive(filter)} onClick={() => onChange(EMPTY_OUTLINE_FILTER)}>
        清除
      </Button>
    </div>
  );
}

export function OutlineFilterControl({ filter, tagOptions, onChange }: OutlineFilterControlProps) {
  const active = isOutlineFilterActive(filter);
  return (
    <FilterPopover label="筛选大纲" active={active}>
      <FilterPanel filter={filter} tagOptions={tagOptions} onChange={onChange} />
    </FilterPopover>
  );
}
