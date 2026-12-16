import { Type, type Static } from "typebox";
import { strictObject } from "./helpers.js";

export const getChapterTextArgsSchema = strictObject({
  node_id: Type.String(),
  offset: Type.Optional(Type.Integer({ minimum: 0 })),
  max_chars: Type.Optional(Type.Integer({ minimum: 1 })),
});

export type GetChapterTextArgs = Static<typeof getChapterTextArgsSchema>;

export const searchManuscriptArgsSchema = strictObject({
  query: Type.String(),
  offset: Type.Optional(Type.Integer({ minimum: 0 })),
});

export type SearchManuscriptArgs = Static<typeof searchManuscriptArgsSchema>;
