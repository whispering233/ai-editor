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

function FilterPanel({ filter, tagOptions, onChange }: OutlineFilterControlProps) {
  return (
    <div className="flex w-56 flex-col gap-2">
      <span className="text-xs text-muted-foreground">状态</span>
      {OUTLINE_STATUS.map((status) => (
        <Checkbox
          key={status}
          checked={filter.statuses.includes(status)}
          onChange={() =>
            onChange({ ...filter, statuses: toggleFilterValue(filter.statuses, status) })
          }
        >
          {OUTLINE_STATUS_LABEL[status]}
        </Checkbox>
      ))}
      <span className="text-xs text-muted-foreground">剧情线标签</span>
      {tagOptions.length === 0 ? (
        <span className="text-xs text-muted-foreground">还没有标签</span>
      ) : (
        <div className="flex max-h-56 flex-col gap-1 overflow-y-auto">
          {tagOptions.map((tag) => (
            <Checkbox
              key={tag}
              checked={filter.tags.includes(tag)}
              onChange={() => onChange({ ...filter, tags: toggleFilterValue(filter.tags, tag) })}
            >
              #{tag}
            </Checkbox>
          ))}
        </div>
      )}
      <Button
        type="text"
        size="small"
        block
        disabled={!isOutlineFilterActive(filter)}
        onClick={() => onChange(EMPTY_OUTLINE_FILTER)}
      >
        清除
      </Button>
    </div>
  );
}

export function OutlineFilterControl({ filter, tagOptions, onChange }: OutlineFilterControlProps) {
  const active = isOutlineFilterActive(filter);
  return (
    <Popover
      trigger="click"
      placement="bottomLeft"
      content={<FilterPanel filter={filter} tagOptions={tagOptions} onChange={onChange} />}
    >
      <div
        className={cn(
          "relative rounded-md border bg-card",
          active ? "border-primary" : "border-border",
        )}
      >
        <Button
          type="text"
          size="small"
          aria-label="筛选大纲"
          title="筛选大纲"
          icon={<FilterOutlined />}
        />
        {active && (
          <span aria-hidden className="absolute right-1 top-1 size-1 rounded-full bg-primary" />
        )}
      </div>
    </Popover>
  );
}