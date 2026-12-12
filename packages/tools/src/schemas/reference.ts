import { Type, type Static } from "@earendil-works/pi-ai";

export const searchReferencesArgsSchema = Type.Object(
  {
    query: Type.String(),
    type: Type.Optional(Type.String()),
    tags: Type.Optional(Type.Array(Type.String())),
    body: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export type SearchReferencesArgs = Static<typeof searchReferencesArgsSchema>;
