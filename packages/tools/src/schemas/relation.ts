import { Type, type Static } from "@earendil-works/pi-ai";
import { RELATION_TYPES } from "@whispering233/ai-editor-shared";
import { stringEnum } from "./helpers.js";

export const relationTypeSchema = stringEnum(RELATION_TYPES);

export const queryRelationshipsArgsSchema = Type.Object(
  {
    source_type: Type.Optional(Type.String()),
    source_id: Type.Optional(Type.String()),
    target_type: Type.Optional(Type.String()),
    target_id: Type.Optional(Type.String()),
    relation_type: Type.Optional(relationTypeSchema),
    depth: Type.Union([Type.Literal(1), Type.Literal(2), Type.Literal(3)]),
  },
  { additionalProperties: false },
);

export type QueryRelationshipsArgs = Static<typeof queryRelationshipsArgsSchema>;
