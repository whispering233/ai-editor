import type { WorkspaceKind } from "./workspace.js";

export const TOOL_PERMISSION = {
  AUTO: "auto",
  PROPOSAL: "proposal",
} as const;

export type ToolPermission = (typeof TOOL_PERMISSION)[keyof typeof TOOL_PERMISSION];

export const TOOL_SCOPES = ["novel", "practice", "common"] as const;

export type ToolScope = (typeof TOOL_SCOPES)[number];

export const WORKSPACE_TOOL_SCOPES: Record<WorkspaceKind, readonly ToolScope[]> = {
  novel: ["novel", "common"],
  practice: ["practice", "common"],
};

export function isToolScopeRegistered(kind: WorkspaceKind, scope: ToolScope): boolean {
  const allowed: readonly ToolScope[] | undefined = WORKSPACE_TOOL_SCOPES[kind];
  if (allowed === undefined) {
    throw new Error(`未知工作区类型: ${String(kind)}`);
  }
  return allowed.includes(scope);
}

export const QUERY_TOOLS = [
  "get_entity",
  "search_entities",
  "search_references",
  "query_relationships",
  "get_outline",
  "get_outline_path",
  "search_outline",
  "get_deduction_marks",
  "get_chapter_text",
  "search_manuscript",
  "compute_state",
  "get_delta_history",
  "get_entity_summary",
] as const;

export const ANALYSIS_TOOLS = [
  "analyze_consistency",
  "detect_conflicts",
  "trace_plot_paths",
  "find_orphan_elements",
  "suggest_connections",
] as const;

export const HOOK_ANALYSIS_TOOLS = [
  "analyze_hook_health",
  "trace_hook_lifecycle",
  "suggest_hook_payoff",
  "find_hook_opportunities",
  "detect_hook_conflicts",
] as const;

export const PROPOSAL_TOOLS = [
  "propose_create_entity",
  "propose_update_entity",
  "propose_delete_entity",
  "propose_add_relation",
  "propose_remove_relation",
  "propose_add_delta",
  "propose_outline_node",
  "propose_move_node",
  "propose_delete_node",
  "propose_update_outline_node",
  "propose_create_hook",
  "propose_update_hook",
  "propose_advance_hook",
  "propose_resolve_hook",
  "propose_abandon_hook",
  "propose_reorder_timepoints",
  "propose_create_reference",
] as const;

export const EXECUTOR_TOOLS = [
  "create_entity",
  "update_entity",
  "delete_entity",
  "add_relation",
  "remove_relation",
  "add_delta",
  "create_outline_node",
  "move_node",
  "delete_node",
  "advance_hook",
  "resolve_hook",
  "abandon_hook",
  "reorder_timepoints",
] as const;

export const AUTO_TOOLS = [...QUERY_TOOLS, ...ANALYSIS_TOOLS, ...HOOK_ANALYSIS_TOOLS] as const;

export const COMMON_TOOLS = [
  "web_search",
  "fetch_content",
] as const;

export const PRACTICE_TOOLS = [
  "get_practice_sample",
  "get_practice_draft",
  "get_free_draft",
  "get_style_notes",
  "submit_style_feedback",
  "submit_free_feedback",
  "submit_practice_topic",
] as const;

export const DEDUCTION_TOOLS = ["submit_deduction_round"] as const;

export const ANNOTATION_TOOLS = ["submit_annotations"] as const;

export const TOOL_NAMES = [
  ...AUTO_TOOLS,
  ...COMMON_TOOLS,
  ...PRACTICE_TOOLS,
  ...DEDUCTION_TOOLS,
  ...ANNOTATION_TOOLS,
  ...PROPOSAL_TOOLS,
  ...EXECUTOR_TOOLS,
] as const;

export type ToolName = (typeof TOOL_NAMES)[number];

export const TOOL_DETAILS_TO_CLIENT = [
  "submit_style_feedback",
  "submit_free_feedback",
  "submit_practice_topic",
  "submit_deduction_round",
  "submit_annotations",
] as const satisfies readonly ToolName[];

export const TOOL_FAMILIES = [
  "query",
  "analysis",
  "proposal",
  "executor",
  "common",
  "practice",
  "deduction",
  "annotation",
  "other",
] as const;

export type ToolFamily = (typeof TOOL_FAMILIES)[number];

export const TOOL_FAMILY_LABELS: Record<ToolFamily, string> = {
  query: "查询",
  analysis: "分析",
  proposal: "提案",
  executor: "执行（确认后）",
  common: "通用（联网）",
  practice: "练习",
  deduction: "剧情推演",
  annotation: "段落批注",
  other: "其它",
};

export function toolFamilyOf(name: string): ToolFamily {
  const is = (list: readonly string[]): boolean => list.includes(name);
  if (is(QUERY_TOOLS)) return "query";
  if (is(ANALYSIS_TOOLS) || is(HOOK_ANALYSIS_TOOLS)) return "analysis";
  if (is(PROPOSAL_TOOLS)) return "proposal";
  if (is(EXECUTOR_TOOLS)) return "executor";
  if (is(COMMON_TOOLS)) return "common";
  if (is(PRACTICE_TOOLS)) return "practice";
  if (is(DEDUCTION_TOOLS)) return "deduction";
  if (is(ANNOTATION_TOOLS)) return "annotation";
  return "other";
}
