// 设定树节点折叠态（契约：docs/ui/DESIGN.md `setting-page`「节点折叠态（2026-12）」；key 形状 = docs/design/config.md）
//
// 折叠态是**本机展示偏好**：`localStorage` `ai-editor:setting-tree:{projectId}` 存折叠的节点 id 数组，
// 按书隔离；不进 data.db / 备份 / 导出 / 云端包（跨设备不同步是有意取舍）。
// 与 rail 宽度 / 两档收起那一份（`use-setting-rail`）是两个东西：那份全局一份、不随书。
//
// 三条纪律：
// ① 读侧宽容：缺键 / 坏 JSON / 非数组 / 非字符串项 → **整体**回退空集（全展开），不抛错、不弹提示；
// ② 写侧剪枝：只写当前树里**可折叠且存在**的 id（叶子 / 已删节点不入存储），
//    判定输入 = 树的 `expandableSettingNodeIds`（调用方给，本模块不解析树）；
// ③ 筛选生效时整树强制展开（`effectiveCollapsedIds` 返回空集）——用户的折叠态**不清**，退出筛选即恢复。

/** localStorage key 前缀（按书隔离：`ai-editor:setting-tree:{projectId}`） */
const SETTING_TREE_COLLAPSE_PREFIX = "ai-editor:setting-tree:";

/** 空折叠集（筛选生效 / 无持久化值时共用同一个实例，避免逐行新建空 Set） */
const NO_COLLAPSED_IDS: ReadonlySet<string> = new Set<string>();

/** localStorage key（按书隔离；`#/setting` 一直在同一本书内切换） */
export function settingTreeCollapseStorageKey(projectId: string): string {
  return `${SETTING_TREE_COLLAPSE_PREFIX}${projectId}`;
}

/**
 * 解析持久化的折叠 id 数组（`null` = 没存过）。
 * 缺键 / 空串 / 坏 JSON / 非数组 → 空集（全展开）；
 * **非字符串项 = 整份坏值**（不半信半疑地保留其余项，否则「坏值」会以半份折叠态出现）；
 * 空串与重复项丢掉（空串不是 id，重复项无意义）。
 */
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

/**
 * 写侧剪枝：只留 `expandableIds`（当前树的可折叠节点）里的 id。
 * 已删 / 已变成叶子的节点由此退出存储；顺序按入参、重复项丢掉。
 */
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

/** 生效折叠集合：筛选生效时整树强制展开（命中不能藏在折叠父下），退出筛选恢复用户折叠态 */
export function effectiveCollapsedIds(
  collapsedIds: ReadonlySet<string>,
  filterActive: boolean,
): ReadonlySet<string> {
  return filterActive ? NO_COLLAPSED_IDS : collapsedIds;
}

/** 读本书的折叠态：**未打开项目不读**（`projectId = null` 时折叠态只活在内存里） */
export function readSettingTreeCollapsed(projectId: string | null): string[] {
  if (projectId === null) return [];
  try {
    return parseSettingTreeCollapsed(localStorage.getItem(settingTreeCollapseStorageKey(projectId)));
  } catch {
    return []; // 存储不可用（隐私模式 / SSR）：退化成「不记住折叠」
  }
}

/** 写本书的折叠态：未打开项目不写；写失败（配额 / 隐私模式）静默——折叠态只是展示偏好 */
export function writeSettingTreeCollapsed(projectId: string | null, ids: readonly string[]): void {
  if (projectId === null) return;
  try {
    localStorage.setItem(settingTreeCollapseStorageKey(projectId), JSON.stringify(ids));
  } catch {
    /* 同上：不因展示偏好写失败打断设定树 */
  }
}
