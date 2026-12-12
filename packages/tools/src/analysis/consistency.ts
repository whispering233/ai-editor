import { getEntity, findOutlineNode, readOutlineFile } from "@whispering233/ai-editor-db";
import type { EntityRow } from "@whispering233/ai-editor-shared";
import type { Db } from "@whispering233/ai-editor-db";
import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "../context.js";
import { throwIfAborted } from "./utils.js";
import type { AnalyzeConsistencyArgs } from "../schemas/index.js";

export type IssueSeverity = "error" | "warning";

export interface ConsistencyIssue {
  severity: IssueSeverity;
  field: string;
  description: string;
}

const PERSONALITY_ANTONYMS: ReadonlyArray<readonly [string, string]> = [
  ["勇敢", "怯懦"],
  ["善良", "残忍"],
  ["慷慨", "吝啬"],
  ["诚实", "狡诈"],
  ["冷静", "冲动"],
] as const;

function checkNegativeAge(data: Record<string, unknown>): ConsistencyIssue[] {
  const age = data.age;
  if (typeof age === "number" && age < 0) {
    return [{ severity: "error", field: "age", description: `年龄为负数（${age}），与常理矛盾` }];
  }
  return [];
}

function checkPersonalityAntonyms(data: Record<string, unknown>): ConsistencyIssue[] {
  const personality = data.personality;
  if (!Array.isArray(personality)) return [];
  const issues: ConsistencyIssue[] = [];
  for (const [a, b] of PERSONALITY_ANTONYMS) {
    if (personality.includes(a) && personality.includes(b)) {
      issues.push({
        severity: "warning",
        field: "personality",
        description: `性格同时标注「${a}」与「${b}」（互为反义），档案内部矛盾`,
      });
    }
  }
  return issues;
}

function checkResolvedWithoutNode(data: Record<string, unknown>): ConsistencyIssue[] {
  if (data.status === "resolved" && data.expected_resolve_node_id === undefined) {
    return [
      {
        severity: "warning",
        field: "expected_resolve_node_id",
        description: "伏笔状态为 resolved（已兑现）但未标注 expected_resolve_node_id（兑现节点），无法回溯兑现位置",
      },
    ];
  }
  return [];
}

function checkResolveNodeReference(data: Record<string, unknown>, tree: OutlineFileTree): ConsistencyIssue[] {
  const nodeId = data.expected_resolve_node_id;
  if (typeof nodeId !== "string" || nodeId === "") return [];
  const node = findOutlineNode(tree, nodeId);
  if (node === undefined) {
    return [{ severity: "error", field: "expected_resolve_node_id", description: `兑现节点 ${nodeId} 不存在（已物理删除或 id 拼写错误）` }];
  }
  if (node.deleted === true) {
    return [{ severity: "error", field: "expected_resolve_node_id", description: `兑现节点「${node.title}」已被软删，引用悬空` }];
  }
  return [];
}

function checkParentReference(
  data: Record<string, unknown>,
  entityExists: (id: string) => boolean,
): ConsistencyIssue[] {
  const parentId = data.parent_id;
  if (typeof parentId !== "string" || parentId === "") return [];
  if (!entityExists(parentId)) {
    return [{ severity: "warning", field: "parent_id", description: `parent_id 指向的实体 ${parentId} 不存在或已软删，层级引用悬空` }];
  }
  return [];
}

export function analyzeEntityConsistencyFrom(
  row: EntityRow,
  tree: OutlineFileTree,
  entityExists: (id: string) => boolean,
): ConsistencyIssue[] {
  const data = row.data;
  switch (row.type) {
    case "character":
      return [...checkNegativeAge(data), ...checkPersonalityAntonyms(data)];
    case "hook":
      return [...checkResolvedWithoutNode(data), ...checkResolveNodeReference(data, tree)];
    case "setting":
      return [];
    case "location":
      return checkParentReference(data, entityExists);
    case "event":
      return [];
    case "timepoint":
      return [];
    case "reference":
      return [];
  }
}

export function analyzeEntityConsistency(row: EntityRow, tree: OutlineFileTree, db: Db): ConsistencyIssue[] {
  return analyzeEntityConsistencyFrom(row, tree, (id) => getEntity(db, id) !== null);
}

export function runAnalyzeConsistency(
  ctx: ToolContext,
  args: AnalyzeConsistencyArgs,
  signal?: AbortSignal,
): { issues: ConsistencyIssue[] } | null {
  throwIfAborted(signal);
  const row = getEntity(ctx.db, args.entity_id);
  if (row === null) return null;
  const tree = readOutlineFile(ctx.outlineDir);
  return { issues: analyzeEntityConsistency(row, tree, ctx.db) };
}
