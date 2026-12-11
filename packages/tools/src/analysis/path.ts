// 分析类工具：trace_plot_paths（剧情路径推演）——两类来源（树路径 / plot_edge k 跳）与空结果口径见 docs/api/tool-calling.md §分析类。
// 数据只经 db 查询层（`listRelations` 的 plot_edge）+ outline.json 读取，无原生 SQL。

import { findOutlineNode, getOutlinePathIds, listRelations, readOutlineFile } from "@whispering233/ai-editor-db";
import type { OutlineFileNode, OutlineFileTree } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { throwIfAborted } from "./utils.js";
import type { TracePlotPathsArgs } from "../schemas/index.js";

/** 路径节点（trace_plot_paths paths[].nodes 项；type/id/name 与 relation 路径同构） */
export interface PlotPathNode {
  type: string;
  id: string;
  name: string;
}

/** 一条剧情路径（trace_plot_paths paths[] 项） */
export interface PlotPath {
  nodes: PlotPathNode[];
  description: string;
  risk_factors: string[];
}

/** 节点信息（type/id/name=title；root 防御：name 用 "root" 占位） */
function nodeInfo(node: OutlineFileNode | undefined, id: string): PlotPathNode {
  if (node === undefined) return { type: "outline_node", id, name: id }; // 脏引用防御（树外 id）
  return { type: node.type, id: node.id, name: node.title };
}

/** 树路径推导：若 from 是 to 的祖先 → 顺向链（from → to）；若 to 是 from 的祖先 → 回溯链（from → to）。
 * 两节点在不同分支（无祖先后裔关系）→ null（无树路径，靠连线路径）。 root 非可寻址大纲节点 → null。 */
function treeSubPath(
  tree: OutlineFileTree,
  fromId: string,
  toId: string,
): { nodes: PlotPathNode[]; backward: boolean } | null {
  if (fromId === "root" || toId === "root") return null;
  let fromPath: string[];
  let toPath: string[];
  try {
    fromPath = getOutlinePathIds(tree, fromId);
    toPath = getOutlinePathIds(tree, toId);
  } catch {
    return null; // 节点不存在（getOutlinePathIds 抛错语义）
  }
  const fromIdx = toPath.indexOf(fromId); // from 在 to 的路径上（from 是 to 祖先）
  if (fromIdx !== -1) {
    return { nodes: toPath.slice(fromIdx).map((id) => nodeInfo(findOutlineNode(tree, id), id)), backward: false };
  }
  const toIdx = fromPath.indexOf(toId); // to 在 from 的路径上（to 是 from 祖先）
  if (toIdx !== -1) {
    return { nodes: fromPath.slice(toIdx).reverse().map((id) => nodeInfo(findOutlineNode(tree, id), id)), backward: true };
  }
  return null; // 不同分支
}

/** 风险因素收集（树路径与连线路径共用）：判据（路径长度阈值 / 缺 `data.goal` 或 `data.reversal` / 途经软删节点）见 docs/api/tool-calling.md §分析类。 */
function collectRiskFactors(tree: OutlineFileTree, nodes: readonly PlotPathNode[]): string[] {
  const risks: string[] = [];
  if (nodes.length >= 4) {
    risks.push(`路径过长（${nodes.length} 个节点），中段易拖沓，建议拆分为多幕推进`);
  }
  for (const n of nodes) {
    const node = findOutlineNode(tree, n.id);
    if (node === undefined) {
      risks.push(`路径经过不存在的节点 ${n.id}（数据不一致）`);
      continue;
    }
    if (node.type === "scene" && node.data?.goal === undefined) {
      risks.push(`场景「${node.title}」未定义目标（goal），推进缺乏动机`);
    }
    if (node.type === "chapter" && node.data?.reversal === undefined) {
      risks.push(`章「${node.title}」未定义反转（reversal），高潮乏力`);
    }
    if (node.deleted === true) {
      risks.push(`路径经过已软删节点「${node.title}」（数据不一致，建议先还原）`);
    }
  }
  return risks;
}

/** 剧情路径推演（trace_plot_paths(from_node_id, to_node_id)）。输出 paths（树路径优先，
 * 随后连线路径）；两节点不存在/已软删 → null（查询无结果）。 signal：连线路径遍历为长任务候选，循环中检查。 */
export function runTracePlotPaths(ctx: ToolContext, args: TracePlotPathsArgs, signal?: AbortSignal): { paths: PlotPath[] } | null {
  const tree = readOutlineFile(ctx.outlineDir);
  const from = findOutlineNode(tree, args.from_node_id);
  const to = findOutlineNode(tree, args.to_node_id);
  if (from === undefined || from.deleted === true || to === undefined || to.deleted === true) return null;
  throwIfAborted(signal);

  const paths: PlotPath[] = [];

 // 1. 树路径（唯一性：严格三层下同分支路径唯一）
  const treePath = treeSubPath(tree, args.from_node_id, args.to_node_id);
  if (treePath !== null) {
    paths.push({
      nodes: treePath.nodes,
      description: treePath.backward
        ? `沿大纲树回溯（${args.from_node_id} → ${args.to_node_id}）：共 ${treePath.nodes.length} 个节点`
        : `沿大纲树直接推进（${args.from_node_id} → ${args.to_node_id}）：共 ${treePath.nodes.length} 个节点`,
      risk_factors: collectRiskFactors(tree, treePath.nodes),
    });
  }

 // 2. plot_edge 连线路径（画布连线；有向 BFS 沿 source→target，depth=3 上限）
  const edgeResult = listRelations(
    ctx.db,
    { relationType: "plot_edge", sourceId: args.from_node_id },
    3,
    ctx.outlineDir,
  );
  for (const p of edgeResult.paths ?? []) {
    throwIfAborted(signal);
    const last = p.nodes[p.nodes.length - 1];
    if (last === undefined || last.id !== args.to_node_id) continue; // 只取终点 = to 的路径
    paths.push({
      nodes: p.nodes.map((n) => ({ type: n.type, id: n.id, name: n.name })),
      description: `沿剧情连线（plot_edge）推进：共 ${p.nodes.length - 1} 跳`,
      risk_factors: collectRiskFactors(tree, p.nodes),
    });
  }

  return { paths };
}
