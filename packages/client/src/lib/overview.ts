// 项目概览页（`#/overview`）的派生口径：底部状态行条目、最近会话行、书级三字段的 patch、
// 继续写作 / 阅读进度的章信息。契约 = `docs/ui/DESIGN.md` §「项目概览页」；
// 三字段语义（谁进提示、谁会在途 409）= `docs/design/10-data-model.md` §17。
//
// 本模块只有纯函数（无 React、无 store）：页面与卡片组件只做渲染接线，
// 单测 = `overview.test.ts`。
import {
  ENTITY_TYPE_LABELS,
  formatRelativeTime,
  numberVisibleOutline,
  truncate,
} from "@whispering233/ai-editor-shared";
import type {
  ChatSessionSummary,
  EntityType,
  OutlineChapter,
  OutlineNode,
  OutlineTree,
  ProjectLanguage,
} from "@whispering233/ai-editor-shared";
import type { UpdateProjectConfigBody } from "./api";
import { resolveWritingTarget } from "./writing";

// ============ 栅格断点 ============

/**
 * 三列 bento 的最小**容器**宽度（px）：低于它退化为单列。
 * 用容器查询（`@container` + `@min-[...]`）而不是视口 `lg:`——右栏聊天展开时中栏只剩 ~309px，
 * 视口断点仍判「宽屏」就会把三列压成 201/92 并出现横向滚动。
 * 算法：右列 ≥ ~142px 才放得下 `data-row`（消息截断 + 时间）⇒ 3 × 142 + 2 × 16 ≈ 458，取 460。
 * **字面量同步**：`Dashboard.tsx` 的 `@min-[460px]:` 由 `dashboard-overview.test.ts` 与本常量对齐
 * （Tailwind 只扫字面量类名，不能写成模板串）。
 */
export const OVERVIEW_THREE_COLUMN_MIN_WIDTH = 460;

// ============ 底部状态行 ============

/** 状态行的实体计数顺序（人物 · 设定 · 地点 · 伏笔）：并行取 `total` 的请求同序，别处不再手抄一遍 */
export const OVERVIEW_ENTITY_ORDER: readonly EntityType[] = [
  "character",
  "setting",
  "location",
  "hook",
];

/** 大纲树统计（「信息层级」没有现成汇总字段，前端自算；同一份结果喂状态行与「最近更新」） */
export interface OutlineSummary {
  volumes: number;
  chapters: number;
  scenes: number;
  /** 树中最大 `updatedAt`（ISO 字符串字典序比较，时间格式统一由应用层保证）；空树 → null */
  updatedAt: string | null;
}

/** 递归统计大纲树：卷 / 章 / 场景计数 + 最近更新（树最大 `updatedAt`） */
export function summarizeOutline(nodes: readonly OutlineNode[]): OutlineSummary {
  const acc: OutlineSummary = { volumes: 0, chapters: 0, scenes: 0, updatedAt: null };
  const walk = (list: readonly OutlineNode[]): void => {
    for (const node of list) {
      if (node.type === "volume") acc.volumes += 1;
      else if (node.type === "chapter") acc.chapters += 1;
      else acc.scenes += 1;
      if (acc.updatedAt === null || node.updatedAt > acc.updatedAt) acc.updatedAt = node.updatedAt;
      if (node.type !== "scene") walk(node.children ?? []);
    }
  };
  walk(nodes);
  return acc;
}

/** 计数占位（未加载 / 该类拉取失败）与时间占位（没有任何节点）——两个符号不同语义，不要合并 */
const MISSING_COUNT = "–";
const MISSING_TIME = "—";

export interface OverviewStatusInput {
  language: ProjectLanguage;
  /** 大纲统计：null = 尚未加载（或加载失败）→ 卷 / 章 / 场与最近更新都给占位 */
  summary: OutlineSummary | null;
  /** 四类实体计数：null = 尚未加载；**缺键** = 该类请求失败 → 只有它给占位 */
  entityTotals: Partial<Record<EntityType, number>> | null;
}

/**
 * 底部状态行条目（栅格之外的一行；页面用 `·` 连接）。
 * 计数全部来自既有请求（大纲树 + 四个实体 `total`）——不新增端点、不含「全书字数」。
 */
export function overviewStatusItems(input: OverviewStatusInput): string[] {
  const { language, summary, entityTotals } = input;
  const items = [language === "zh" ? "中文" : "English"];
  items.push(`卷 ${summary?.volumes ?? MISSING_COUNT}`);
  items.push(`章 ${summary?.chapters ?? MISSING_COUNT}`);
  items.push(`场 ${summary?.scenes ?? MISSING_COUNT}`);
  for (const type of OVERVIEW_ENTITY_ORDER) {
    items.push(`${ENTITY_TYPE_LABELS[type]} ${entityTotals?.[type] ?? MISSING_COUNT}`);
  }
  items.push(
    `最近更新 ${summary?.updatedAt ? formatRelativeTime(summary.updatedAt) : MISSING_TIME}`,
  );
  return items;
}

// ============ 最近会话 ============

/** 最近会话卡显示的条数 */
export const OVERVIEW_SESSION_LIMIT = 3;

/** 会话行文本上限（行内再按 CSS 截断；这里只把换行压平并裁到可读长度） */
export const OVERVIEW_SESSION_LINE_CHARS = 80;

/** 最后一条消息压成单行：换行 / 连续空白 → 单空格，超长补省略号（省略号口径 = shared `truncate`） */
export function sessionLineText(raw: string): string {
  return truncate(raw.replace(/\s+/g, " ").trim(), OVERVIEW_SESSION_LINE_CHARS);
}

/** 会话行（`data-row`）：单行文本 + 相对时间 */
export interface OverviewSessionItem {
  id: string;
  text: string;
  updatedAt: string;
}

/** 取前 N 条会话的展示投影（`sessions` 已按最后活动倒序，这里不重排；空文本由调用点给「空会话」文案） */
export function recentSessionItems(
  sessions: readonly ChatSessionSummary[],
  limit = OVERVIEW_SESSION_LIMIT,
): OverviewSessionItem[] {
  return sessions.slice(0, limit).map((session) => ({
    id: session.id,
    text: sessionLineText(session.lastMessage),
    updatedAt: session.updatedAt,
  }));
}

// ============ 书级三字段（故事卡） ============

/** 故事三字段（配置侧 camelCase；请求体侧 snake_case 由 `storyPatch` 转换） */
export interface StoryFields {
  logline: string;
  premise: string;
  storyConcept: string;
}

/**
 * 三字段 → `PUT /project/config` 请求体：**只带值变了的键**（空对象 = 无变更，调用点据此不发请求）。
 * 请求体键是 snake_case（`story_concept`），配置对象 / 响应里是 camelCase（`storyConcept`）。
 * 字段留空 + 保存 = 清空（空串是显式写，不是「不动」）。
 */
export function storyPatch(baseline: StoryFields, draft: StoryFields): UpdateProjectConfigBody {
  const patch: UpdateProjectConfigBody = {};
  if (draft.logline !== baseline.logline) patch.logline = draft.logline;
  if (draft.premise !== baseline.premise) patch.premise = draft.premise;
  if (draft.storyConcept !== baseline.storyConcept) patch.story_concept = draft.storyConcept;
  return patch;
}

/** 草稿是否有未保存改动（与保存同一份判定：patch 非空即 dirty） */
export function storyDraftDirty(baseline: StoryFields, draft: StoryFields): boolean {
  return Object.keys(storyPatch(baseline, draft)).length > 0;
}

/** 只读态「展开」判据的每行字数估值（纯函数量不到真实折行，按字符数折算行数） */
export const STORY_LINE_CHARS = 40;

/** 故事前提只读态的行数上限（2–4 行摘要，超出给「展开」） */
export const PREMISE_CLAMP_LINES = 4;

/** 故事构思只读态只显示首行 */
export const STORY_CONCEPT_CLAMP_LINES = 1;

/** 只读摘要是否需要「展开」：显式换行超限，或按估值折行后超限 */
export function storyNeedsExpand(text: string, maxLines: number): boolean {
  if (text === "") return false;
  if (text.split("\n").length > maxLines) return true;
  return Math.ceil(text.length / STORY_LINE_CHARS) > maxLines;
}

// ============ 继续写作 / 阅读进度 ============

/** 章信息（标题 + 展示编号 + 字数）：`label` 为 `第N章`，解析不到编号时为空串 */
export interface OverviewChapterInfo {
  id: string;
  title: string;
  label: string;
  /** 正文字数（`metadata.textLength`；树未带统计 = 0，调用点据此不显示） */
  textLength: number;
}

/** 在可见树中按 id 找章（软删节点及其子树跳过；严格三层里章只挂在卷下或 root 下） */
function findChapterNode(nodes: readonly OutlineNode[], id: string): OutlineChapter | null {
  for (const node of nodes) {
    if (node.deleted === true) continue;
    if (node.type === "chapter") {
      if (node.id === id) return node;
      continue;
    }
    if (node.type === "volume") {
      const found = findChapterNode(node.children ?? [], id);
      if (found !== null) return found;
    }
  }
  return null;
}

/** 章展示编号（`第N章`）：编号单源 = shared `numberVisibleOutline` */
function chapterLabelOf(outline: OutlineTree, chapterId: string): string {
  return (
    numberVisibleOutline(outline).chapters.find((chapter) => chapter.chapterId === chapterId)
      ?.chapterLabel ?? ""
  );
}

/**
 * 「继续写作」的目标章：目标解析单源 = `lib/writing.ts` 的 `resolveWritingTarget`
 * （最近打开 → 服务端回退），这里只补展示用的标题 / 章号 / 字数。
 * 解析不到章（空书 / 树未加载）→ null（页头按钮据此 disabled）。
 */
export function continueWritingInfo(
  outline: OutlineTree | null,
  lastOpenedId: string | null,
): OverviewChapterInfo | null {
  const targetId = resolveWritingTarget(outline, lastOpenedId);
  if (outline === null || targetId === null) return null;
  const chapter = findChapterNode(outline.children, targetId);
  if (chapter === null) return null;
  return {
    id: chapter.id,
    title: chapter.title,
    label: chapterLabelOf(outline, chapter.id),
    textLength: chapter.metadata?.textLength ?? 0,
  };
}

/**
 * 阅读进度（`config.currentPosition`）的目标：章号拿不到时回退展示原 id
 * （树未加载 / 该章已软删时不能假装有一章）。
 */
export function readingProgressInfo(
  outline: OutlineTree | null,
  currentPositionId: string | null,
): { id: string; label: string } | null {
  if (currentPositionId === null || currentPositionId === "") return null;
  const label = outline === null ? "" : chapterLabelOf(outline, currentPositionId);
  return { id: currentPositionId, label: label === "" ? currentPositionId : label };
}
