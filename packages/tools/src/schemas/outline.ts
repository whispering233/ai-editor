import { Type, type Static } from "typebox";
import { OUTLINE_STATUS } from "@whispering233/ai-editor-shared";
import { strictObject, stringEnum } from "./helpers.js";

export const outlineNodeTypeSchema = stringEnum(["volume", "chapter", "scene"] as const);

export const getOutlineArgsSchema = strictObject({
  depth: Type.Optional(Type.Union([Type.Literal(1), Type.Literal(2), Type.Literal(3)])),
  volume_id: Type.Optional(Type.String()),
});

export type GetOutlineArgs = Static<typeof getOutlineArgsSchema>;

export const getOutlinePathArgsSchema = strictObject({
  node_id: Type.String(),
});

export type GetOutlinePathArgs = Static<typeof getOutlinePathArgsSchema>;

export const searchOutlineArgsSchema = strictObject({
  query: Type.Optional(Type.String()),
  status: Type.Optional(stringEnum(OUTLINE_STATUS)),
  tags: Type.Optional(Type.Array(Type.String())),
  volume_id: Type.Optional(Type.String()),
  offset: Type.Optional(Type.Integer({ minimum: 0 })),
});

export type SearchOutlineArgs = Static<typeof searchOutlineArgsSchema>;
