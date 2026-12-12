import { Type, type Static } from "@earendil-works/pi-ai";
import { MAX_CHAPTER_RESULT_SUMMARY_CHARS, MAX_ENTITY_LIST_LIMIT, MAX_NODE_SUMMARY_CHARS } from "@whispering233/ai-editor-shared";
import { entityTypeSchema } from "./entity.js";
import { relationTypeSchema } from "./relation.js";
import { outlineNodeTypeSchema } from "./outline.js";
import { deltaChangeSchema } from "./delta.js";
import { freeFormObject } from "./helpers.js";

const dataRecordSchema = freeFormObject();

export const proposeCreateEntityArgsSchema = Type.Object(
  {
    type: entityTypeSchema,
    name: Type.String({ minLength: 1 }),
    data: Type.Optional(dataRecordSchema),
  },
  { additionalProperties: false },
);

export type ProposeCreateEntityArgs = Static<typeof proposeCreateEntityArgsSchema>;

export const proposeUpdateEntityArgsSchema = Type.Object(
  {
    entity_id: Type.String(),
    patches: freeFormObject({ minProperties: 1 }),
  },
  { additionalProperties: false },
);

export type ProposeUpdateEntityArgs = Static<typeof proposeUpdateEntityArgsSchema>;

export const proposeDeleteEntityArgsSchema = Type.Object(
  {
    entity_id: Type.String(),
  },
  { additionalProperties: false },
);

export type ProposeDeleteEntityArgs = Static<typeof proposeDeleteEntityArgsSchema>;

export const proposeAddRelationArgsSchema = Type.Object(
  {
    source: Type.String(),
    target: Type.String(),
    type: relationTypeSchema,
    metadata: Type.Optional(
      freeFormObject({ description: "可选关系说明，可传 { label, description }（短标签 / 说明）" }),
    ),
  },
  { additionalProperties: false },
);

export type ProposeAddRelationArgs = Static<typeof proposeAddRelationArgsSchema>;

export const proposeRemoveRelationArgsSchema = Type.Object(
  {
    relation_id: Type.String(),
  },
  { additionalProperties: false },
);

export type ProposeRemoveRelationArgs = Static<typeof proposeRemoveRelationArgsSchema>;

export const proposeAddDeltaArgsSchema = Type.Object(
  {
    node_id: Type.String(),
    target: Type.String(),
    changes: Type.Array(deltaChangeSchema, { minItems: 1 }),
  },
  { additionalProperties: false },
);

export type ProposeAddDeltaArgs = Static<typeof proposeAddDeltaArgsSchema>;

export const proposeOutlineNodeArgsSchema = Type.Object(
  {
    type: outlineNodeTypeSchema,
    title: Type.String({ minLength: 1 }),
    parent_id: Type.Optional(Type.String()),
  },
  { additionalProperties: false },
);

export type ProposeOutlineNodeArgs = Static<typeof proposeOutlineNodeArgsSchema>;

export const proposeMoveNodeArgsSchema = Type.Object(
  {
    node_id: Type.String(),
    parent_id: Type.String(),
    order: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type ProposeMoveNodeArgs = Static<typeof proposeMoveNodeArgsSchema>;

export const proposeDeleteNodeArgsSchema = Type.Object(
  {
    node_id: Type.String(),
  },
  { additionalProperties: false },
);

export type ProposeDeleteNodeArgs = Static<typeof proposeDeleteNodeArgsSchema>;

export const proposeUpdateOutlineNodeArgsSchema = Type.Object(
  {
    node_id: Type.String(),
    patches: Type.Object(
      {
        title: Type.Optional(Type.String({ minLength: 1 })),
        summary: Type.Optional(Type.String({ maxLength: MAX_NODE_SUMMARY_CHARS })),
        result_summary: Type.Optional(Type.String({ maxLength: MAX_CHAPTER_RESULT_SUMMARY_CHARS })),
      },
      { additionalProperties: false, minProperties: 1 },
    ),
  },
  { additionalProperties: false },
);

export type ProposeUpdateOutlineNodeArgs = Static<typeof proposeUpdateOutlineNodeArgsSchema>;

export const proposeCreateHookArgsSchema = Type.Object(
  {
    name: Type.String({ minLength: 1 }),
    data: Type.Optional(dataRecordSchema),
    plant_at_node_id: Type.Optional(Type.String()),
  },
  { additionalProperties: false },
);

export type ProposeCreateHookArgs = Static<typeof proposeCreateHookArgsSchema>;

export const proposeUpdateHookArgsSchema = Type.Object(
  {
    hook_id: Type.String(),
    patches: freeFormObject({ minProperties: 1 }),
  },
  { additionalProperties: false },
);

export type ProposeUpdateHookArgs = Static<typeof proposeUpdateHookArgsSchema>;

export const proposeAdvanceHookArgsSchema = Type.Object(
  {
    hook_id: Type.String(),
    node_id: Type.String(),
    description: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export type ProposeAdvanceHookArgs = Static<typeof proposeAdvanceHookArgsSchema>;

export const proposeResolveHookArgsSchema = Type.Object(
  {
    hook_id: Type.String(),
    node_id: Type.String(),
    description: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export type ProposeResolveHookArgs = Static<typeof proposeResolveHookArgsSchema>;

export const proposeAbandonHookArgsSchema = Type.Object(
  {
    hook_id: Type.String(),
    description: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export type ProposeAbandonHookArgs = Static<typeof proposeAbandonHookArgsSchema>;

export const proposeReorderTimepointsArgsSchema = Type.Object(
  {
    timepoint_ids: Type.Array(Type.String(), { minItems: 1, maxItems: MAX_ENTITY_LIST_LIMIT }),
  },
  { additionalProperties: false },
);

export type ProposeReorderTimepointsArgs = Static<typeof proposeReorderTimepointsArgsSchema>;

export const proposeCreateReferenceArgsSchema = Type.Object(
  {
    name: Type.String({ minLength: 1 }),
    type: Type.Optional(Type.String()),
    content: Type.Optional(Type.String()),
    url: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    tags: Type.Optional(Type.Array(Type.String())),
  },
  { additionalProperties: false },
);

export type ProposeCreateReferenceArgs = Static<typeof proposeCreateReferenceArgsSchema>;
