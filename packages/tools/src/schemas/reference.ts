import { Type, type Static } from "typebox";
import { strictObject } from "./helpers.js";

export const searchReferencesArgsSchema = strictObject({
  query: Type.String(),
  type: Type.Optional(Type.String()),
  tags: Type.Optional(Type.Array(Type.String())),
  body: Type.Optional(Type.Boolean()),
});

export type SearchReferencesArgs = Static<typeof searchReferencesArgsSchema>;
