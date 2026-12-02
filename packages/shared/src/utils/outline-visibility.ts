// 大纲可见性纯函数：**软删节点与其整棵子树不可见**（唯一实现）。
//
// 为什么必须单源：软删只打在被删节点上，子树节点自身的 `deleted` 可能仍是 `undefined`——
// 任何一处漏掉「整棵子树跳过」，回收站里的对象就会重新出现在列表 / AI 查询 / 文本统计里。
// 手改 `outline.json` 造成的不一致也由这里的防御性过滤兜住（查询层不因脏数据暴露回收站对象）。
//
// 消费方：server 的大纲查询（API 输出）、tools 的查询层。推演边界的「可见章编号」另有
// `deduction.ts` 的 `orderVisibleChapters`（同一软删口径 + 章序），不是本模块的替代。

/** 结构视图：可被递归过滤的节点（其余字段原样透传） */
export interface VisibleTreeNode {
  deleted?: boolean;
  children?: readonly VisibleTreeNode[];
}

/**
 * 递归剔除软删节点，返回**新数组**：
 * - 被删节点整棵丢弃（其 children 不再遍历）；
 * - 未删且无 children 的节点原样返回（不复制）；
 * - 未删且有 children 的节点浅拷贝 + 过滤后的 children（不改原树）。
 */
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

/** 树形态便捷包装：根自身字段原样，只过滤根 `children` */
export function filterDeletedTree<T extends { children: readonly VisibleTreeNode[] }>(
  tree: T,
): T {
  return { ...tree, children: stripDeletedNodes(tree.children) } as T;
}

/**
 * 节点可见性：**存在且未软删**（`undefined` / `null` / `deleted: true` 均不可见）。
 *
 * **不包含类型校验**：`node.type !== "chapter"` 这类判断在调用点还兼管判别联合的类型收窄，
 * 收进谓词会丢收窄（后续访问 `children` / `title` 会退化成宽联合），故只折旧纯可见性部分。
 */
export function isVisibleNode<T extends { deleted?: boolean }>(
  node: T | null | undefined,
): node is T {
  return node !== null && node !== undefined && node.deleted !== true;
}
