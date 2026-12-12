import { Type, type Static } from "@earendil-works/pi-ai";

export const MAX_FETCH_URL_CHARS = 8192;

export const fetchContentArgsSchema = Type.Object(
  { url: Type.String({ minLength: 1, maxLength: MAX_FETCH_URL_CHARS }) },
  { additionalProperties: false },
);

export type FetchContentArgs = Static<typeof fetchContentArgsSchema>;

export interface FetchedPage {
  title: string;
  url: string;
  content: string;
}

export interface FetchPagePort {
  fetchPage(input: { url: string }, signal?: AbortSignal): Promise<FetchedPage>;
}
