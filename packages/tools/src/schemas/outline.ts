import { Type, type Static } from "@earendil-works/pi-ai";
import { OUTLINE_STATUS } from "@whispering233/ai-editor-shared";
import { stringEnum } from "./helpers.js";

export const outlineNodeTypeSchema = stringEnum(["volume", "chapter", "scene"] as const);

export const getOutlineArgsSchema = Type.Object(
  {
    depth: Type.Optional(Type.Union([Type.Literal(1), Type.Literal(2), Type.Literal(3)])),
    volume_id: Type.Optional(Type.String()),
  },
  { additionalProperties: false },
);

export type GetOutlineArgs = Static<typeof getOutlineArgsSchema>;

export const getOutlinePathArgsSchema = Type.Object(
  {
    node_id: Type.String(),
  },
  { additionalProperties: false },
);

export type GetOutlinePathArgs = Static<typeof getOutlinePathArgsSchema>;

export const searchOutlineArgsSchema = Type.Object(
  {
    query: Type.Optional(Type.String()),
    status: Type.Optional(stringEnum(OUTLINE_STATUS)),
    tags: Type.Optional(Type.Array(Type.String())),
    volume_id: Type.Optional(Type.String()),
    offset: Type.Optional(Type.Integer({ minimum: 0 })),
  },
  { additionalProperties: false },
);

export type SearchOutlineArgs = Static<typeof searchOutlineArgsSchema>;
