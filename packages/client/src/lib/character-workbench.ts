import { MAX_ENTITY_LIST_LIMIT, type EntitySummary } from "@whispering233/ai-editor-shared";

export interface CharacterRailItem {
  id: string;
  name: string;
  role: string;
}

export const RAIL_LIMIT = MAX_ENTITY_LIST_LIMIT;

export function toRailItems(items: readonly EntitySummary[]): CharacterRailItem[] {
  return items.map((item) => ({
    id: item.id,
    name: item.name,
    role: typeof item.summary.role === "string" ? item.summary.role.trim().slice(0, 30) : "",
  }));
}

export function resolveListRouteSelection(input: {
  items: readonly CharacterRailItem[];
  previousId: string | null;
  previousItems: readonly CharacterRailItem[];
}): string | null {
  const { items, previousId, previousItems } = input;
  if (items.length === 0) return null;
  if (previousId === null) return items[0].id;
  if (items.some((i) => i.id === previousId)) return previousId;
  const prevIndex = previousItems.findIndex((i) => i.id === previousId);
  if (prevIndex === -1) return items[0].id;
  const candidates = [previousItems[prevIndex + 1], previousItems[prevIndex - 1]];
  for (const candidate of candidates) {
    if (candidate !== undefined && items.some((i) => i.id === candidate.id)) return candidate.id;
  }
  return items[0].id;
}

export interface RailSortOption {
  value: string;
  label: string;
  sort: "updated_at" | "name" | "created_at" | "priority";
  order: "asc" | "desc";
}

export const RAIL_SORT_OPTIONS: readonly RailSortOption[] = [
  { value: "priority:asc", label: "角色优先级", sort: "priority", order: "asc" },
  { value: "updated_at:desc", label: "最近更新", sort: "updated_at", order: "desc" },
  { value: "name:asc", label: "名称（A→Z）", sort: "name", order: "asc" },
  { value: "name:desc", label: "名称（Z→A）", sort: "name", order: "desc" },
  { value: "created_at:desc", label: "创建时间（新→旧）", sort: "created_at", order: "desc" },
  { value: "created_at:asc", label: "创建时间（旧→新）", sort: "created_at", order: "asc" },
];

export const RAIL_DEFAULT_SORT = RAIL_SORT_OPTIONS[0].value;

export function resolveRailSort(value: string): {
  sort: RailSortOption["sort"];
  order: "asc" | "desc";
} {
  const option = RAIL_SORT_OPTIONS.find((o) => o.value === value) ?? RAIL_SORT_OPTIONS[0];
  return { sort: option.sort, order: option.order };
}

export function railOverflowHint(total: number, loaded: number): string {
  if (total <= loaded || loaded === 0) return "";
  return `共 ${total} 个，仅显示前 ${loaded} 个（用搜索缩小范围）`;
}
