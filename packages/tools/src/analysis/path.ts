import { findOutlineNode, getOutlinePathIds, listRelations, readOutlineFile } from "@whispering233/ai-editor-db";
import type { OutlineFileNode, OutlineFileTree } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { throwIfAborted } from "./utils.js";
import type { TracePlotPathsArgs } from "../schemas/index.js";

export interface PlotPathNode {
  type: string;
  id: string;
  name: string;
}

export interface PlotPath {
  nodes: PlotPathNode[];
  description: string;
  risk_factors: string[];
}

function nodeInfo(node: OutlineFileNode | undefined, id: string): PlotPathNode {
  if (node === undefined) return { type: "outline_node", id, name: id };
  return { type: node.type, id: node.id, name: node.title };
}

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
    return null;
  }
  const fromIdx = toPath.indexOf(fromId);
  if (fromIdx !== -1) {
    return { nodes: toPath.slice(fromIdx).map((id) => nodeInfo(findOutlineNode(tree, id), id)), backward: false };
  }
  const toIdx = fromPath.indexOf(toId);
  if (toIdx !== -1) {
    return { nodes: fromPath.slice(toIdx).reverse().map((id) => nodeInfo(findOutlineNode(tree, id), id)), backward: true };
  }
  return null;
}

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

export function runTracePlotPaths(ctx: ToolContext, args: TracePlotPathsArgs, signal?: AbortSignal): { paths: PlotPath[] } | null {
  const tree = readOutlineFile(ctx.outlineDir);
  const from = findOutlineNode(tree, args.from_node_id);
  const to = findOutlineNode(tree, args.to_node_id);
  if (from === undefined || from.deleted === true || to === undefined || to.deleted === true) return null;
  throwIfAborted(signal);

  const paths: PlotPath[] = [];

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

  const edgeResult = listRelations(
    ctx.db,
    { relationType: "plot_edge", sourceId: args.from_node_id },
    3,
    ctx.outlineDir,
  );
  for (const p of edgeResult.paths ?? []) {
    throwIfAborted(signal);
    const last = p.nodes[p.nodes.length - 1];
    if (last === undefined || last.id !== args.to_node_id) continue;
    paths.push({
      nodes: p.nodes.map((n) => ({ type: n.type, id: n.id, name: n.name })),
      description: `沿剧情连线（plot_edge）推进：共 ${p.nodes.length - 1} 跳`,
      risk_factors: collectRiskFactors(tree, p.nodes),
    });
  }

  return { paths };
}
