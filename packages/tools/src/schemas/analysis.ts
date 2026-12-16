import { Type, type Static } from "typebox";
import { strictObject } from "./helpers.js";
import { entityTypeSchema } from "./entity.js";
import { relationTypeSchema } from "./relation.js";

export const analyzeConsistencyArgsSchema = strictObject({
  entity_id: Type.String(),
});

export type AnalyzeConsistencyArgs = Static<typeof analyzeConsistencyArgsSchema>;

export const detectConflictsArgsSchema = strictObject({
  types: Type.Optional(Type.Array(entityTypeSchema)),
  relation_filter: Type.Optional(Type.Array(relationTypeSchema)),
});

export type DetectConflictsArgs = Static<typeof detectConflictsArgsSchema>;

export const tracePlotPathsArgsSchema = strictObject({
  from_node_id: Type.String(),
  to_node_id: Type.String(),
});

export type TracePlotPathsArgs = Static<typeof tracePlotPathsArgsSchema>;

export const findOrphanElementsArgsSchema = strictObject({});

export type FindOrphanElementsArgs = Static<typeof findOrphanElementsArgsSchema>;

export const suggestConnectionsArgsSchema = strictObject({
  entity_id: Type.String(),
});

export type SuggestConnectionsArgs = Static<typeof suggestConnectionsArgsSchema>;

export const analyzeHookHealthArgsSchema = strictObject({});

export type AnalyzeHookHealthArgs = Static<typeof analyzeHookHealthArgsSchema>;

export const traceHookLifecycleArgsSchema = strictObject({
  hook_id: Type.String(),
});

export type TraceHookLifecycleArgs = Static<typeof traceHookLifecycleArgsSchema>;

export const suggestHookPayoffArgsSchema = strictObject({
  hook_id: Type.String(),
});

export type SuggestHookPayoffArgs = Static<typeof suggestHookPayoffArgsSchema>;

export const findHookOpportunitiesArgsSchema = strictObject({
  outline_node_id: Type.String(),
});

export type FindHookOpportunitiesArgs = Static<typeof findHookOpportunitiesArgsSchema>;

export const detectHookConflictsArgsSchema = strictObject({});

export type DetectHookConflictsArgs = Static<typeof detectHookConflictsArgsSchema>;
