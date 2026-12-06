// 命令面板（`Mod+K`）的纯逻辑：快捷键判定 + 结果行装配 + 分组。
// 契约 = `docs/ui/DESIGN.md` §Components「command-palette」/ `docs/api/170-api-search.md`。
//
// 容器（`components/search/command-palette.tsx`）只做请求与状态；这里全部可单测。
// 结构组命中由容器用 `matchOutlineNodes` 算好传进来（即时、零请求），本文件只管转成行的形状。
import type { EntityType, SearchChapterHit, SearchEntityHit } from "@whispering233/ai-editor-shared";
import { entityDetailPath } from "./entity-paths";
import { OUTLINE_SEARCH_LIMIT, type OutlineSearchableType, type OutlineSearchHit } from "./outline-search";
import { isEditableShortcutTarget } from "./panel-shortcuts";

/** 命令面板主键（`KeyboardEvent.key` 小写；设置页「快捷键」清单引用它，不另写字面量） */
export const COMMAND_PALETTE_KEY = "k";

/**
 * `Ctrl/Cmd + K` 判定（Alt / Shift 组合不算）。
 * **可编辑区一律不抢键**：与 `Mod+B` 同口径，不依赖编辑器内部是否绑定了 `Mod-K`。
 */
export function isCommandPaletteShortcut(e: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  target?: { closest(selector: string): object | null } | null;
}): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return false;
  if (e.key.toLowerCase() !== COMMAND_PALETTE_KEY) return false;
  return !isEditableShortcutTarget(e.target);
}

/** 三组结果的顺序（渲染序 = 契约序） */
export const PALETTE_GROUPS = ["structure", "chapter", "entity"] as const;
export type PaletteGroup = (typeof PALETTE_GROUPS)[number];

export const PALETTE_GROUP_LABELS: Record<PaletteGroup, string> = {
  structure: "结构",
  chapter: "正文",
  entity: "创作要素",
};

/** 每组最多渲染的条数：结构组沿用 `OUTLINE_SEARCH_LIMIT`，服务端两组请求同一个 limit */
export const PALETTE_GROUP_LIMIT = OUTLINE_SEARCH_LIMIT;

/** 行首类型徽标：结构组 = 卷 / 章 / 场，实体组 = 实体类型；正文组为 null（组名已表达「章」） */
export type PaletteRowBadge =
  | { kind: "outline"; type: OutlineSearchableType }
  | { kind: "entity"; type: EntityType };

/** 一条结果（跨组唯一 key；`detail` = 第二行信息，null 表示只有 label） */
export interface PaletteRow {
  key: string;
  group: PaletteGroup;
  label: string;
  detail: string | null;
  /** 跳转路由（`navigate()` 的入参，不含 `#`） */
  path: string;
  badge: PaletteRowBadge | null;
}

export interface PaletteInput {
  structure: readonly OutlineSearchHit[];
  chapters: readonly SearchChapterHit[];
  entities: readonly SearchEntityHit[];
}

/**
 * 装配结果行：结构 → 正文 → 实体，每组截前 `PALETTE_GROUP_LIMIT` 条。
 * 结构组与正文组**不互相去重**：同一章可以在两组各出现一次（结构行给位置、正文行给片段），
 * 两组的「共 N 条」各自是本组命中总数。
 */
export function buildPaletteRows(input: PaletteInput): PaletteRow[] {
  const rows: PaletteRow[] = [];

  for (const hit of input.structure.slice(0, PALETTE_GROUP_LIMIT)) {
    rows.push({
      key: `structure:${hit.id}`,
      group: "structure",
      label: hit.title,
      detail: hit.field === "title" ? "标题命中" : "摘要命中",
      // 与大纲 rail 的命中行同口径：章 → 写作页；卷 / 场 → 大纲页
      path: hit.type === "chapter" ? `/writing/${hit.id}` : `/outline/${hit.id}`,
      badge: { kind: "outline", type: hit.type },
    });
  }

  for (const hit of input.chapters.slice(0, PALETTE_GROUP_LIMIT)) {
    rows.push({
      key: `chapter:${hit.chapterId}`,
      group: "chapter",
      // 章号由服务端派生（`deriveChapterOrder`），这里只拼展示文案
      label: `第${hit.chapterNumber}章 ${hit.title}`,
      detail: hit.snippet,
      path: `/writing/${hit.chapterId}`,
      badge: null,
    });
  }

  for (const hit of input.entities.slice(0, PALETTE_GROUP_LIMIT)) {
    rows.push({
      key: `entity:${hit.type}:${hit.id}`,
      group: "entity",
      label: hit.name,
      detail: null,
      path: entityDetailPath(hit.type, hit.id),
      badge: { kind: "entity", type: hit.type },
    });
  }

  return rows;
}

/** 分组后的行：`index` 是全局选择下标（跨组连续，↑↓ 直接移动它） */
export interface PaletteGroupRows {
  group: PaletteGroup;
  label: string;
  rows: ReadonlyArray<{ row: PaletteRow; index: number }>;
}

/** 按契约序分组；空组不渲染（`total > 0` 但 rows 为空的情况不会出现） */
export function groupPaletteRows(rows: readonly PaletteRow[]): PaletteGroupRows[] {
  const grouped: PaletteGroupRows[] = [];
  let index = 0;
  for (const group of PALETTE_GROUPS) {
    const entries = rows
      .filter((row) => row.group === group)
      .map((row) => ({ row, index: index++ }));
    if (entries.length > 0) {
      grouped.push({ group, label: PALETTE_GROUP_LABELS[group], rows: entries });
    }
  }
  return grouped;
}
