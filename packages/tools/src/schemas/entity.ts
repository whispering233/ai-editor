import { Type, type Static } from "typebox";
import { ENTITY_TYPES } from "@whispering233/ai-editor-shared";
import { strictObject, stringEnum } from "./helpers.js";

export const entityTypeSchema = stringEnum(ENTITY_TYPES);

export const getEntityArgsSchema = strictObject({
  type: entityTypeSchema,
  id: Type.String(),
});

export type GetEntityArgs = Static<typeof getEntityArgsSchema>;

export const searchEntitiesArgsSchema = strictObject({
  type: entityTypeSchema,
  query: Type.Optional(Type.String()),
  filters: Type.Optional(
    strictObject({
      tags: Type.Optional(Type.Array(Type.String())),
      status: Type.Optional(Type.String()),
    }),
  ),
  offset: Type.Optional(Type.Integer({ minimum: 0 })),
});

export type SearchEntitiesArgs = Static<typeof searchEntitiesArgsSchema>;

export const getEntitySummaryArgsSchema = strictObject({
  type: entityTypeSchema,
});

export type GetEntitySummaryArgs = Static<typeof getEntitySummaryArgsSchema>;
