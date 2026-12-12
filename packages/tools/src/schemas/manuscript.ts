import { Type, type Static } from "@earendil-works/pi-ai";

export const getChapterTextArgsSchema = Type.Object(
  {
    node_id: Type.String(),
    offset: Type.Optional(Type.Integer({ minimum: 0 })),
    max_chars: Type.Optional(Type.Integer({ minimum: 1 })),
  },
  { additionalProperties: false },
);

export type GetChapterTextArgs = Static<typeof getChapterTextArgsSchema>;

export const searchManuscriptArgsSchema = Type.Object(
  {
    query: Type.String(),
    offset: Type.Optional(Type.Integer({ minimum: 0 })),
  },
  { additionalProperties: false },
);

export type SearchManuscriptArgs = Static<typeof searchManuscriptArgsSchema>;
