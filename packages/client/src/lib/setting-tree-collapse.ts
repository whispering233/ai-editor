const SETTING_TREE_COLLAPSE_PREFIX = "ai-editor:setting-tree:";

const NO_COLLAPSED_IDS: ReadonlySet<string> = new Set<string>();

export function settingTreeCollapseStorageKey(projectId: string): string {
  return `${SETTING_TREE_COLLAPSE_PREFIX}${projectId}`;
}

export function parseSettingTreeCollapsed(raw: string | null): string[] {
  if (raw === null || raw === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const item of parsed) {
    if (typeof item !== "string") return [];
    if (item === "" || seen.has(item)) continue;
    seen.add(item);
    ids.push(item);
  }
  return ids;
}

export function pruneSettingTreeCollapsed(
  ids: Iterable<string>,
  expandableIds: readonly string[],
): string[] {
  const expandable = new Set(expandableIds);
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (!expandable.has(id) || seen.has(id)) continue;
    seen.add(id);
    kept.push(id);
  }
  return kept;
}

export function effectiveCollapsedIds(
  collapsedIds: ReadonlySet<string>,
  filterActive: boolean,
): ReadonlySet<string> {
  return filterActive ? NO_COLLAPSED_IDS : collapsedIds;
}

export function readSettingTreeCollapsed(projectId: string | null): string[] {
  if (projectId === null) return [];
  try {
    return parseSettingTreeCollapsed(localStorage.getItem(settingTreeCollapseStorageKey(projectId)));
  } catch {
    return [];
  }
}

export function writeSettingTreeCollapsed(projectId: string | null, ids: readonly string[]): void {
  if (projectId === null) return;
  try {
    localStorage.setItem(settingTreeCollapseStorageKey(projectId), JSON.stringify(ids));
  } catch {
  }
}
