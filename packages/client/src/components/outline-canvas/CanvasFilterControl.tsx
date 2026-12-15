import { Button, Checkbox } from "antd";
import {
  EMPTY_CANVAS_FILTER,
  isCanvasFilterActive,
  type CanvasFilter,
  type CanvasVolumeOption,
} from "../../lib/outline-canvas-filter";
import { toggleFilterValue } from "../../lib/outline-tree";
import {
  FilterPopover,
  StatusFilterSection,
  TagFilterSection,
} from "../outline/outline-filter-control";

interface CanvasFilterControlProps {
  filter: CanvasFilter;
  volumeOptions: readonly CanvasVolumeOption[];
  tagOptions: readonly string[];
  onChange: (filter: CanvasFilter) => void;
}

export function CanvasFilterPanel({ filter, volumeOptions, tagOptions, onChange }: CanvasFilterControlProps) {
  return (
    <div className="flex w-56 flex-col gap-2">
      {volumeOptions.length > 0 && (
        <>
          <span className="text-xs text-muted-foreground">卷</span>
          <div className="flex max-h-40 flex-col gap-1 overflow-y-auto">
            {volumeOptions.map((volume) => (
              <Checkbox key={volume.id} checked={filter.volumeIds.includes(volume.id)} onChange={() => onChange({ ...filter, volumeIds: toggleFilterValue(filter.volumeIds, volume.id) })}>
                {volume.label}
              </Checkbox>
            ))}
          </div>
        </>
      )}
      <StatusFilterSection selected={filter.statuses} onToggle={(status) => onChange({ ...filter, statuses: toggleFilterValue(filter.statuses, status) })} />
      <TagFilterSection selected={filter.tags} tagOptions={tagOptions} onToggle={(tag) => onChange({ ...filter, tags: toggleFilterValue(filter.tags, tag) })} />
      <Button type="text" size="small" block disabled={!isCanvasFilterActive(filter)} onClick={() => onChange(EMPTY_CANVAS_FILTER)}>
        清除
      </Button>
    </div>
  );
}

export function CanvasFilterControl({ filter, volumeOptions, tagOptions, onChange }: CanvasFilterControlProps) {
  const active = isCanvasFilterActive(filter);
  return (
    <FilterPopover label="筛选章节" active={active}>
      <CanvasFilterPanel filter={filter} volumeOptions={volumeOptions} tagOptions={tagOptions} onChange={onChange} />
    </FilterPopover>
  );
}
