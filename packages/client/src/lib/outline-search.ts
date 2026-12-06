// 大纲树搜索（**定位型**，2026-12）：只找位置，不改变树的可见性与折叠。
//
// 三个消费者共用这一份匹配内核：
// - 大纲树 rail（卷 / 章 / 场，`pages/Outline.tsx`）
// - 写作页卷章栏（只要卷 / 章，`components/writing/chapter-rail.tsx`，由页面派生命中）
// - 大纲画布（只要章，`pages/OutlineCanvas.tsx`）
//
// 与「筛选」（`filterOutlineNodes`）的分工：筛选**隐藏**未命中（树是导航器，要变短）；
// 搜索**不隐藏**任何行，只给命中列表 + 跳转（改可见性会让「我在哪」消失）。
// 匹配面 = 标题 + 摘要（**不搜正文**：正文检索归 AI 的 `search_manuscript`）。
import type { OutlineNode, OutlineNodeType } from "@whispering233/ai-editor-shared";

/** 可搜索的节点类型（root 是虚拟根，不是树节点） */
export type OutlineSearchableType = Exclude<OutlineNodeType, "root">;

/** 搜索命中（按阅读序返回；`path` 含自身，用于跳转时展开祖先） */
export interface OutlineSearchHit {
  id: string;
  type: OutlineSearchableType;
  title: string;
  /** 命中字段：标题优先（同一节点只记一次） */
  field: "title" | "summary";
  /** 从根到该节点的 id 路径（含自身） */
  path: string[];
}

/** 命中列表一次最多渲染的条数（UI 约定；纯函数返回全部命中，调用方据此截断并显示 `k / N`） */
export const OUTLINE_SEARCH_LIMIT = 8;

export interface OutlineSearchOptions {
  /** 只看这些类型（缺省 = 卷 / 章 / 场全部） */
  types?: readonly OutlineSearchableType[];
}

/** 递归视图：scene 没有 children 字段，遍历时统一收窄 */
type SearchableNode = OutlineNode & { children?: SearchableNode[] };

/** 命中字段（标题优先；摘要为空串时不算命中） */
function hitField(node: OutlineNode, query: string): "title" | "summary" | null {
  if (node.title.toLowerCase().includes(query)) return "title";
  if (node.summary !== undefined && node.summary.toLowerCase().includes(query)) return "summary";
  return null;
}

function collect(
  nodes: readonly SearchableNode[],
  query: string,
  parentPath: readonly string[],
  types: readonly OutlineSearchableType[] | undefined,
  out: OutlineSearchHit[],
): void {
  for (const node of nodes) {
    if (node.deleted === true) continue;
    const path = [...parentPath, node.id];
    if (types === undefined || types.includes(node.type)) {
      const field = hitField(node, query);
      if (field !== null) {
        out.push({ id: node.id, type: node.type, title: node.title, field, path });
      }
    }
    if (node.type !== "scene" && node.children !== undefined) {
      collect(node.children, query, path, types, out);
    }
  }
}

/**
 * 搜索大纲树：匹配 title + summary（大小写不敏感），跳过软删节点，
 * 按阅读序（DFS = 树序）返回**全部**命中。
 * 空查询 / 纯空白 → 空数组（不显示命中列表）。
 */
export function matchOutlineNodes(
  nodes: readonly OutlineNode[],
  query: string,
  options: OutlineSearchOptions = {},
): OutlineSearchHit[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [];
  const out: OutlineSearchHit[] = [];
  collect(nodes as readonly SearchableNode[], q, [], options.types, out);
  return out;
}
