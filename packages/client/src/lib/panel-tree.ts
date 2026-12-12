import type { AbilityPanelNode } from "@whispering233/ai-editor-shared";
import { coerceAbilityValue, isAbilityBranch, parseAbilityPanel } from "@whispering233/ai-editor-shared";

export type PanelIndexPath = readonly number[];

export function panelPathKey(path: PanelIndexPath): string {
  return path.join(".");
}

export function panelNodeAt(
  nodes: readonly AbilityPanelNode[],
  path: PanelIndexPath,
): AbilityPanelNode | null {
  let current: readonly AbilityPanelNode[] = nodes;
  let node: AbilityPanelNode | null = null;
  for (const index of path) {
    const next = current[index];
    if (next === undefined) return null;
    node = next;
    current = next.children ?? [];
  }
  return node;
}

function childrenAt(
  nodes: AbilityPanelNode[],
  parentPath: PanelIndexPath,
): AbilityPanelNode[] | null {
  if (parentPath.length === 0) return nodes;
  const parent = panelNodeAt(nodes, parentPath);
  if (parent === null) return null;
  if (Array.isArray(parent.children) && parent.children.length > 0) return parent.children;
  if (parent.value !== undefined) return null;
  delete parent.value;
  parent.children = [];
  return parent.children;
}

export function insertPanelNode(
  nodes: readonly AbilityPanelNode[],
  parentPath: PanelIndexPath,
  index: number,
  name: string,
): AbilityPanelNode[] | null {
  const trimmed = name.trim();
  if (trimmed === "") return null;
  const tree = parseAbilityPanel(nodes);
  const siblings = childrenAt(tree, parentPath);
  if (siblings === null) return null;
  const at = Math.max(0, Math.min(index, siblings.length));
  siblings.splice(at, 0, { name: trimmed });
  return parseAbilityPanel(tree);
}

export function renamePanelNode(
  nodes: readonly AbilityPanelNode[],
  path: PanelIndexPath,
  name: string,
): AbilityPanelNode[] | null {
  const trimmed = name.trim();
  if (trimmed === "") return null;
  const tree = parseAbilityPanel(nodes);
  const node = panelNodeAt(tree, path);
  if (node === null) return null;
  node.name = trimmed;
  return parseAbilityPanel(tree);
}

export function removePanelNode(
  nodes: readonly AbilityPanelNode[],
  path: PanelIndexPath,
): AbilityPanelNode[] | null {
  if (path.length === 0) return null;
  const tree = parseAbilityPanel(nodes);
  const parentPath = path.slice(0, -1);
  const siblings = childrenAt(tree, parentPath);
  if (siblings === null) return null;
  const index = path[path.length - 1]!;
  if (siblings[index] === undefined) return null;
  siblings.splice(index, 1);
  return parseAbilityPanel(tree);
}

export function setPanelLeafValue(
  nodes: readonly AbilityPanelNode[],
  path: PanelIndexPath,
  raw: string,
): AbilityPanelNode[] | null {
  const tree = parseAbilityPanel(nodes);
  const node = panelNodeAt(tree, path);
  if (node === null) return null;
  if (Array.isArray(node.children) && node.children.length > 0) return null;

  const next = coerceAbilityValue(raw);
  if (node.value === next) return nodes as AbilityPanelNode[];
  if (next === undefined) delete node.value;
  else node.value = next;
  return parseAbilityPanel(tree);
}

export function movePanelNode(
  nodes: readonly AbilityPanelNode[],
  from: PanelIndexPath,
  to: { parent: PanelIndexPath; index: number },
): AbilityPanelNode[] | null {
  if (from.length === 0) return null;
  if (to.parent.length >= from.length && from.every((seg, i) => to.parent[i] === seg)) return null;
  const tree = parseAbilityPanel(nodes);
  const node = panelNodeAt(tree, from);
  if (node === null) return null;
  const fromParent = from.slice(0, -1);
  const fromIndex = from[from.length - 1]!;

  const target = childrenAt(tree, to.parent);
  if (target === null) return null;

  const source = childrenAt(tree, fromParent);
  if (source === null) return null;
  const [moved] = source.splice(fromIndex, 1);
  if (moved === undefined) return null;

  const at = Math.max(0, Math.min(to.index, target.length));
  target.splice(at, 0, moved);
  return parseAbilityPanel(tree);
}

export function panelWarningMap(nodes: readonly AbilityPanelNode[]): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (siblings: readonly AbilityPanelNode[], parentPath: readonly number[]): void => {
    const counts = new Map<string, number>();
    for (const node of siblings) counts.set(node.name, (counts.get(node.name) ?? 0) + 1);
    siblings.forEach((node, index) => {
      const path = [...parentPath, index];
      const parts: string[] = [];
      if (node.name.includes(".")) parts.push("名字含「.」：变更记录无法定位该节点");
      if ((counts.get(node.name) ?? 0) > 1) parts.push("同层重名：变更记录只命中先序第一个");
      if (parts.length > 0) out.set(panelPathKey(path), parts.join("；"));
      if (Array.isArray(node.children)) walk(node.children, path);
    });
  };
  walk(nodes, []);
  return out;
}

export function isPanelPathAtOrUnder(
  path: PanelIndexPath,
  ancestor: PanelIndexPath,
): boolean {
  if (path.length < ancestor.length) return false;
  return ancestor.every((seg, i) => path[i] === seg);
}

export function isLegalPanelDrop(
  from: PanelIndexPath,
  to: PanelIndexPath,
  placement: "before" | "on" | "after",
): boolean {
  if (from.length === 0) return false;
  if (isPanelPathAtOrUnder(to, from) && isPanelPathAtOrUnder(from, to)) return false;
  const parentPath = placement === "on" ? to : to.slice(0, -1);
  return !isPanelPathAtOrUnder(parentPath, from);
}

export type PanelRowDropPlan =
  | { kind: "move"; parent: PanelIndexPath; index: number }
  | { kind: "reject-value-leaf" };

export function planPanelRowDrop(
  nodes: readonly AbilityPanelNode[],
  from: PanelIndexPath,
  to: PanelIndexPath,
  placement: "before" | "on" | "after",
): PanelRowDropPlan | null {
  if (!isLegalPanelDrop(from, to, placement)) return null;
  if (placement === "on") {
    const host = panelNodeAt(nodes, to);
    if (host === null) return null;
    if (!isAbilityBranch(host) && host.value !== undefined) return { kind: "reject-value-leaf" };
    return { kind: "move", parent: to, index: host.children?.length ?? 0 };
  }
  return { kind: "move", parent: to.slice(0, -1), index: siblingDropIndex(from, to, placement) };
}

export function siblingDropIndex(
  from: PanelIndexPath,
  target: PanelIndexPath,
  placement: "before" | "after",
): number {
  const targetIndex = target[target.length - 1] ?? 0;
  const raw = placement === "before" ? targetIndex : targetIndex + 1;
  const fromParent = from.slice(0, -1);
  const targetParent = target.slice(0, -1);
  const sameParent =
    fromParent.length === targetParent.length && fromParent.every((seg, i) => seg === targetParent[i]);
  if (sameParent && (from[from.length - 1] ?? 0) < raw) return raw - 1;
  return raw;
}

export interface PanelTemplate {
  id: string;
  label: string;
  panel: readonly AbilityPanelNode[];
}

export const PANEL_TEMPLATES: readonly PanelTemplate[] = [
  { id: "blank", label: "空白面板", panel: [] },
  {
    id: "numeric",
    label: "数值面板（等级 + 熟练度）",
    panel: [{ name: "基础属性", children: [{ name: "等级" }, { name: "熟练度" }] }],
  },
  {
    id: "skill-tree",
    label: "技能树（分系 + 技能）",
    panel: [
      { name: "火系", children: [{ name: "火焰掌控" }, { name: "灼烧强化" }] },
      { name: "基础", children: [{ name: "体质" }, { name: "悟性" }] },
    ],
  },
];
