export interface VisibleTreeNode {
  deleted?: boolean;
  children?: readonly VisibleTreeNode[];
}

export function stripDeletedNodes<T extends VisibleTreeNode>(nodes: readonly T[]): T[] {
  const out: T[] = [];
  for (const node of nodes) {
    if (node.deleted === true) continue;
    const children = node.children;
    out.push(
      children === undefined ? node : ({ ...node, children: stripDeletedNodes(children) } as T),
    );
  }
  return out;
}

export function filterDeletedTree<T extends { children: readonly VisibleTreeNode[] }>(
  tree: T,
): T {
  return { ...tree, children: stripDeletedNodes(tree.children) } as T;
}

export function isVisibleNode<T extends { deleted?: boolean }>(
  node: T | null | undefined,
): node is T {
  return node !== null && node !== undefined && node.deleted !== true;
}
