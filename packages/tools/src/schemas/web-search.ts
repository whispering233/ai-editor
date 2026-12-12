import { Type, type Static } from "@earendil-works/pi-ai";

export const MAX_SEARCH_QUERY_CHARS = 128;

export const DEFAULT_SEARCH_RESULT_COUNT = 5;

export const MAX_SEARCH_RESULT_COUNT = 10;

export const MAX_SEARCH_SUMMARY_CHARS = 2000;

export const webSearchArgsSchema = Type.Object(
  {
    query: Type.String({ minLength: 1, maxLength: MAX_SEARCH_QUERY_CHARS }),
    count: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_SEARCH_RESULT_COUNT })),
  },
  { additionalProperties: false },
);

export type WebSearchArgs = Static<typeof webSearchArgsSchema>;

export interface WebSearchHit {
  title: string;
  url: string;
  summary?: string;
  snippet?: string;
  truncated?: boolean;
  date?: string;
  authority?: string;
}

export interface WebSearchRequest {
  query: string;
  count: number;
}

export interface WebSearchPort {
  search(input: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchHit[]>;
}
