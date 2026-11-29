// 可见章集合（文本分析的章范围唯一口径，见 docs/design/80-text-analysis.md §2）
//
// 口径：`outline.json` 里**未软删**的章节点。卷 / 场景没有正文；软删卷连同其子树一并跳过
//（软删只打在被删节点上，子树节点自身的 `deleted` 可能仍是 undefined）。
// 纯函数：不读文件、不碰数据库。

import type { OutlineFileTree, OutlineFileNode } from "@whispering233/ai-editor-shared";

/** 收集未软删章节点的 id（先序；顺序不参与统计，只用于与 DB 行取交） */
export function visibleChapterIds(tree: OutlineFileTree): string[] {
  const ids: string[] = [];
  const visit = (node: OutlineFileNode): void => {
    if (node.deleted === true) return;
    if (node.type === "chapter") ids.push(node.id);
    if (node.type === "scene") return; // 叶子无 children
    for (const child of node.children ?? []) visit(child);
  };
  for (const child of tree.children) visit(child);
  return ids;
}
