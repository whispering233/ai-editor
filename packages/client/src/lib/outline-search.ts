import type { OutlineNode, OutlineNodeType } from "@whispering233/ai-editor-shared";

export type OutlineSearchableType = Exclude<OutlineNodeType, "root">;

export interface OutlineSearchHit {
  id: string;
  type: OutlineSearchableType;
  title: string;
  field: "title" | "summary";
  path: string[];
}

export const OUTLINE_SEARCH_LIMIT = 8;

export interface OutlineSearchOptions {
  types?: readonly OutlineSearchableType[];
}

type SearchableNode = OutlineNode & { children?: SearchableNode[] };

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
