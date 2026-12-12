export interface SettingTreeEdge {
  childId: string;
  parentId: string;
  relationId?: string;
}

export interface SettingTreeInput {
  id: string;
  name: string;
  category?: unknown;
  summary?: Record<string, unknown>;
  parentId?: string;
  createdAt?: string;
  sortOrder?: number;
}

export interface SettingTreeNode {
  id: string;
  name: string;
  category?: string;
  summary?: Record<string, unknown>;
  parentId?: string;
  createdAt?: string;
  sortOrder?: number;
  children: SettingTreeNode[];
}

export interface BuiltSettingTree {
  roots: SettingTreeNode[];
  hasOrphanEdges: boolean;
}

export function buildSettingTree(
  settings: SettingTreeInput[],
  edges: SettingTreeEdge[],
): BuiltSettingTree {
  const byId = new Map<string, SettingTreeInput>();
  for (const s of settings) byId.set(s.id, s);

  const parentOf = new Map<string, string>();
  const childOf = new Map<string, string[]>();
  for (const e of edges) {
    parentOf.set(e.childId, e.parentId);
    const list = childOf.get(e.parentId) ?? [];
    list.push(e.childId);
    childOf.set(e.parentId, list);
  }

  function assemble(id: string): SettingTreeNode | null {
    const raw = byId.get(id);
    if (raw === undefined) return null;
    const node: SettingTreeNode = {
      id: raw.id,
      name: raw.name,
      ...(typeof raw.category === "string" && raw.category !== ""
        ? { category: raw.category }
        : {}),
      ...(raw.summary !== undefined ? { summary: raw.summary } : {}),
      ...(raw.parentId !== undefined ? { parentId: raw.parentId } : {}),
      ...(raw.createdAt !== undefined ? { createdAt: raw.createdAt } : {}),
      ...(raw.sortOrder !== undefined ? { sortOrder: raw.sortOrder } : {}),
      children: [],
    };
    const kids = childOf.get(id) ?? [];
    for (const kid of kids) {
      const child = assemble(kid);
      if (child !== null) node.children.push(child);
    }
    return node;
  }

  const roots: SettingTreeNode[] = [];
  let hasOrphanEdges = false;
  for (const s of settings) {
    const parentId = parentOf.get(s.id);
    if (parentId === undefined) {
      roots.push(assemble(s.id)!);
    } else if (!byId.has(parentId)) {
      hasOrphanEdges = true;
      roots.push(assemble(s.id)!);
    }
  }
  return { roots, hasOrphanEdges };
}

export function expandableSettingNodeIds(roots: readonly SettingTreeNode[]): string[] {
  const out: string[] = [];
  function walk(node: SettingTreeNode): void {
    if (node.children.length > 0) {
      out.push(node.id);
      for (const c of node.children) walk(c);
    }
  }
  for (const r of roots) walk(r);
  return out;
}

export function findSettingNode(
  roots: readonly SettingTreeNode[],
  id: string,
): SettingTreeNode | null {
  for (const r of roots) {
    if (r.id === id) return r;
    const found = findSettingNode(r.children, id);
    if (found) return found;
  }
  return null;
}

export function isSettingDescendant(
  roots: readonly SettingTreeNode[],
  ancestorId: string,
  targetId: string,
): boolean {
  const ancestor = findSettingNode(roots, ancestorId);
  if (ancestor === null) return false;
  const search = (node: SettingTreeNode): boolean => {
    if (node.id === targetId) return true;
    return node.children.some((c) => search(c));
  };
  return search(ancestor);
}

export function canMoveSettingTo(
  dragNode: SettingTreeNode,
  targetParentId: string | null,
  roots: readonly SettingTreeNode[],
): boolean {
  if (targetParentId === null) return true;
  if (targetParentId === dragNode.id) return false;
  return !isSettingDescendant(roots, dragNode.id, targetParentId);
}

export function nodeTags(node: SettingTreeNode): string[] {
  const tags = node.summary?.tags;
  return Array.isArray(tags)
    ? (tags as unknown[]).filter((t): t is string => typeof t === "string" && t !== "")
    : [];
}

export function matchesSettingSearch(node: SettingTreeNode, q: string): boolean {
  const query = q.trim().toLowerCase();
  if (query === "") return true;
  return node.name.toLowerCase().includes(query);
}

export function matchesSettingTag(node: SettingTreeNode, tag: string): boolean {
  if (tag === "") return true;
  return nodeTags(node).includes(tag);
}

export function filterSettingTree(
  roots: readonly SettingTreeNode[],
  q: string,
  tag: string,
): SettingTreeNode[] {
  const filterNode = (node: SettingTreeNode): SettingTreeNode | null => {
    const children = node.children.map(filterNode).filter((c): c is SettingTreeNode => c !== null);
    const selfHit = matchesSettingSearch(node, q) && matchesSettingTag(node, tag);
    if (selfHit || children.length > 0) {
      return { ...node, children };
    }
    return null;
  };
  return roots.map(filterNode).filter((n): n is SettingTreeNode => n !== null);
}

export type SettingSortMode = "name" | "created" | "manual";

function compareName(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function sortSettingChildren(
  nodes: readonly SettingTreeNode[],
  mode: SettingSortMode,
): SettingTreeNode[] {
  const list = [...nodes];
  list.sort((a, b) => {
    if (mode === "created") {
      if (a.createdAt !== undefined && b.createdAt !== undefined && a.createdAt !== b.createdAt) {
        return a.createdAt < b.createdAt ? 1 : -1;
      }
      if (a.createdAt === undefined && b.createdAt !== undefined) return 1;
      if (a.createdAt !== undefined && b.createdAt === undefined) return -1;
    } else if (mode === "manual") {
      const ao = a.sortOrder ?? Number.POSITIVE_INFINITY;
      const bo = b.sortOrder ?? Number.POSITIVE_INFINITY;
      if (ao !== bo) return ao - bo;
    }
    const nameCmp = compareName(a.name, b.name);
    if (nameCmp !== 0) return nameCmp;
    return a.id < b.id ? -1 : 1;
  });
  return list;
}
