import { FilterOutlined } from "@ant-design/icons";
import { Button, Checkbox, Popover } from "antd";
import { OUTLINE_STATUS, OUTLINE_STATUS_LABEL } from "@whispering233/ai-editor-shared";
import {
  EMPTY_CANVAS_FILTER,
  isCanvasFilterActive,
  type CanvasFilter,
  type CanvasVolumeOption,
} from "../../lib/outline-canvas-filter";
import { cn } from "../../lib/utils";

interface CanvasFilterControlProps {
  filter: CanvasFilter;
  volumeOptions: readonly CanvasVolumeOption[];
  tagOptions: readonly string[];
  onChange: (filter: CanvasFilter) => void;
}

function toggled(values: readonly string[], value: string): string[] {
  return values.includes(value)
    ? values.filter((candidate) => candidate !== value)
    : [...values, value];
}

export function CanvasFilterPanel({
  filter,
  volumeOptions,
  tagOptions,
  onChange,
}: CanvasFilterControlProps) {
  return (
    <div className="flex w-56 flex-col gap-2">
      {volumeOptions.length > 0 && (
        <>
          <span className="text-xs text-muted-foreground">卷</span>
          <div className="flex max-h-40 flex-col gap-1 overflow-y-auto">
            {volumeOptions.map((volume) => (
              <Checkbox
                key={volume.id}
                checked={filter.volumeIds.includes(volume.id)}
                onChange={() =>
                  onChange({ ...filter, volumeIds: toggled(filter.volumeIds, volume.id) })
                }
              >
                {volume.label}
              </Checkbox>
            ))}
          </div>
        </>
      )}
      <span className="text-xs text-muted-foreground">状态</span>
      {OUTLINE_STATUS.map((status) => (
        <Checkbox
          key={status}
          checked={filter.statuses.includes(status)}
          onChange={() => onChange({ ...filter, statuses: toggled(filter.statuses, status) })}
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
              onChange={() => onChange({ ...filter, tags: toggled(filter.tags, tag) })}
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
        disabled={!isCanvasFilterActive(filter)}
        onClick={() => onChange(EMPTY_CANVAS_FILTER)}
      >
        清除
      </Button>
    </div>
  );
}

export function CanvasFilterControl({
  filter,
  volumeOptions,
  tagOptions,
  onChange,
}: CanvasFilterControlProps) {
  const active = isCanvasFilterActive(filter);
  return (
    <Popover
      trigger="click"
      placement="bottomLeft"
      content={
        <CanvasFilterPanel
          filter={filter}
          volumeOptions={volumeOptions}
          tagOptions={tagOptions}
          onChange={onChange}
        />
      }
    >
      <div
        className={cn(
          "relative rounded-md border bg-card",
          active ? "border-primary" : "border-border",
        )}
      >
        <Button type="text" size="small" aria-label="筛选章节" title="筛选章节" icon={<FilterOutlined />} />
        {active && (
          <span aria-hidden className="absolute right-1 top-1 size-1 rounded-full bg-primary" />
        )}
      </div>
    </Popover>
  );
}
