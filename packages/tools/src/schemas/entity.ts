import { Type, type Static } from "@earendil-works/pi-ai";
import { ENTITY_TYPES } from "@whispering233/ai-editor-shared";
import { stringEnum } from "./helpers.js";

export const entityTypeSchema = stringEnum(ENTITY_TYPES);

export const getEntityArgsSchema = Type.Object(
  {
    type: entityTypeSchema,
    id: Type.String(),
  },
  { additionalProperties: false },
);

export type GetEntityArgs = Static<typeof getEntityArgsSchema>;

export const searchEntitiesArgsSchema = Type.Object(
  {
    type: entityTypeSchema,
    query: Type.Optional(Type.String()),
    filters: Type.Optional(
      Type.Object(
        {
          tags: Type.Optional(Type.Array(Type.String())),
          status: Type.Optional(Type.String()),
        },
        { additionalProperties: false },
      ),
    ),
    offset: Type.Optional(Type.Integer({ minimum: 0 })),
  },
  { additionalProperties: false },
);

export type SearchEntitiesArgs = Static<typeof searchEntitiesArgsSchema>;

export const getEntitySummaryArgsSchema = Type.Object(
  {
    type: entityTypeSchema,
  },
  { additionalProperties: false },
);

export type GetEntitySummaryArgs = Static<typeof getEntitySummaryArgsSchema>;
