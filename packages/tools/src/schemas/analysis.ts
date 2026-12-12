import { Type, type Static } from "@earendil-works/pi-ai";
import { entityTypeSchema } from "./entity.js";
import { relationTypeSchema } from "./relation.js";

export const analyzeConsistencyArgsSchema = Type.Object(
  {
    entity_id: Type.String(),
  },
  { additionalProperties: false },
);

export type AnalyzeConsistencyArgs = Static<typeof analyzeConsistencyArgsSchema>;

export const detectConflictsArgsSchema = Type.Object(
  {
    types: Type.Optional(Type.Array(entityTypeSchema)),
    relation_filter: Type.Optional(Type.Array(relationTypeSchema)),
  },
  { additionalProperties: false },
);

export type DetectConflictsArgs = Static<typeof detectConflictsArgsSchema>;

export const tracePlotPathsArgsSchema = Type.Object(
  {
    from_node_id: Type.String(),
    to_node_id: Type.String(),
  },
  { additionalProperties: false },
);

export type TracePlotPathsArgs = Static<typeof tracePlotPathsArgsSchema>;

export const findOrphanElementsArgsSchema = Type.Object({}, { additionalProperties: false });

export type FindOrphanElementsArgs = Static<typeof findOrphanElementsArgsSchema>;

export const suggestConnectionsArgsSchema = Type.Object(
  {
    entity_id: Type.String(),
  },
  { additionalProperties: false },
);

export type SuggestConnectionsArgs = Static<typeof suggestConnectionsArgsSchema>;

export const analyzeHookHealthArgsSchema = Type.Object({}, { additionalProperties: false });

export type AnalyzeHookHealthArgs = Static<typeof analyzeHookHealthArgsSchema>;

export const traceHookLifecycleArgsSchema = Type.Object(
  {
    hook_id: Type.String(),
  },
  { additionalProperties: false },
);

export type TraceHookLifecycleArgs = Static<typeof traceHookLifecycleArgsSchema>;

export const suggestHookPayoffArgsSchema = Type.Object(
  {
    hook_id: Type.String(),
  },
  { additionalProperties: false },
);

export type SuggestHookPayoffArgs = Static<typeof suggestHookPayoffArgsSchema>;

export const findHookOpportunitiesArgsSchema = Type.Object(
  {
    outline_node_id: Type.String(),
  },
  { additionalProperties: false },
);

export type FindHookOpportunitiesArgs = Static<typeof findHookOpportunitiesArgsSchema>;

export const detectHookConflictsArgsSchema = Type.Object({}, { additionalProperties: false });

export type DetectHookConflictsArgs = Static<typeof detectHookConflictsArgsSchema>;
