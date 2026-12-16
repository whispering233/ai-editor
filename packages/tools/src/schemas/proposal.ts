import { Type, type Static } from "typebox";
import { MAX_CHAPTER_RESULT_SUMMARY_CHARS, MAX_ENTITY_LIST_LIMIT, MAX_NODE_SUMMARY_CHARS } from "@whispering233/ai-editor-shared";
import { entityTypeSchema } from "./entity.js";
import { relationTypeSchema } from "./relation.js";
import { outlineNodeTypeSchema } from "./outline.js";
import { deltaChangeSchema } from "./delta.js";
import { strictObject, freeFormObject } from "./helpers.js";

const dataRecordSchema = freeFormObject();

export const proposeCreateEntityArgsSchema = strictObject({
  type: entityTypeSchema,
  name: Type.String({ minLength: 1 }),
  data: Type.Optional(dataRecordSchema),
});

export type ProposeCreateEntityArgs = Static<typeof proposeCreateEntityArgsSchema>;

export const proposeUpdateEntityArgsSchema = strictObject({
  entity_id: Type.String(),
  patches: freeFormObject({ minProperties: 1 }),
});

export type ProposeUpdateEntityArgs = Static<typeof proposeUpdateEntityArgsSchema>;

export const proposeDeleteEntityArgsSchema = strictObject({
  entity_id: Type.String(),
});

export type ProposeDeleteEntityArgs = Static<typeof proposeDeleteEntityArgsSchema>;

export const proposeAddRelationArgsSchema = strictObject({
  source: Type.String(),
  target: Type.String(),
  type: relationTypeSchema,
  metadata: Type.Optional(
    freeFormObject({ description: "可选关系说明，可传 { label, description }（短标签 / 说明）" }),
  ),
});

export type ProposeAddRelationArgs = Static<typeof proposeAddRelationArgsSchema>;

export const proposeRemoveRelationArgsSchema = strictObject({
  relation_id: Type.String(),
});

export type ProposeRemoveRelationArgs = Static<typeof proposeRemoveRelationArgsSchema>;

export const proposeAddDeltaArgsSchema = strictObject({
  node_id: Type.String(),
  target: Type.String(),
  changes: Type.Array(deltaChangeSchema, { minItems: 1 }),
});

export type ProposeAddDeltaArgs = Static<typeof proposeAddDeltaArgsSchema>;

export const proposeOutlineNodeArgsSchema = strictObject({
  type: outlineNodeTypeSchema,
  title: Type.String({ minLength: 1 }),
  parent_id: Type.Optional(Type.String()),
});

export type ProposeOutlineNodeArgs = Static<typeof proposeOutlineNodeArgsSchema>;

export const proposeMoveNodeArgsSchema = strictObject({
  node_id: Type.String(),
  parent_id: Type.String(),
  order: Type.Integer({ minimum: 0 }),
});

export type ProposeMoveNodeArgs = Static<typeof proposeMoveNodeArgsSchema>;

export const proposeDeleteNodeArgsSchema = strictObject({
  node_id: Type.String(),
});

export type ProposeDeleteNodeArgs = Static<typeof proposeDeleteNodeArgsSchema>;

export const proposeUpdateOutlineNodeArgsSchema = strictObject({
  node_id: Type.String(),
  patches: strictObject(
    {
      title: Type.Optional(Type.String({ minLength: 1 })),
      summary: Type.Optional(Type.String({ maxLength: MAX_NODE_SUMMARY_CHARS })),
      result_summary: Type.Optional(Type.String({ maxLength: MAX_CHAPTER_RESULT_SUMMARY_CHARS })),
    },
    { minProperties: 1 }),
});

export type ProposeUpdateOutlineNodeArgs = Static<typeof proposeUpdateOutlineNodeArgsSchema>;

export const proposeCreateHookArgsSchema = strictObject({
  name: Type.String({ minLength: 1 }),
  data: Type.Optional(dataRecordSchema),
  plant_at_node_id: Type.Optional(Type.String()),
});

export type ProposeCreateHookArgs = Static<typeof proposeCreateHookArgsSchema>;

export const proposeUpdateHookArgsSchema = strictObject({
  hook_id: Type.String(),
  patches: freeFormObject({ minProperties: 1 }),
});

export type ProposeUpdateHookArgs = Static<typeof proposeUpdateHookArgsSchema>;

const hookResolutionFields = {
  hook_id: Type.String(),
  node_id: Type.String(),
  description: Type.String({ minLength: 1 }),
};

export const proposeAdvanceHookArgsSchema = strictObject(hookResolutionFields);

export type ProposeAdvanceHookArgs = Static<typeof proposeAdvanceHookArgsSchema>;

export const proposeResolveHookArgsSchema = strictObject(hookResolutionFields);

export type ProposeResolveHookArgs = Static<typeof proposeResolveHookArgsSchema>;

export const proposeAbandonHookArgsSchema = strictObject({
  hook_id: Type.String(),
  description: Type.String({ minLength: 1 }),
});

export type ProposeAbandonHookArgs = Static<typeof proposeAbandonHookArgsSchema>;

export const proposeReorderTimepointsArgsSchema = strictObject({
  timepoint_ids: Type.Array(Type.String(), { minItems: 1, maxItems: MAX_ENTITY_LIST_LIMIT }),
});

export type ProposeReorderTimepointsArgs = Static<typeof proposeReorderTimepointsArgsSchema>;

export const proposeCreateReferenceArgsSchema = strictObject({
  name: Type.String({ minLength: 1 }),
  type: Type.Optional(Type.String()),
  content: Type.Optional(Type.String()),
  url: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  tags: Type.Optional(Type.Array(Type.String())),
});

export type ProposeCreateReferenceArgs = Static<typeof proposeCreateReferenceArgsSchema>;
