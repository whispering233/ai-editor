import type { AuthorEntry, AuthorId, PracticeWork } from "./types.js";
import { JIANGNAN } from "./jiangnan.js";

export const PRACTICE_OTHER_WORK_LABEL = "其他";

export const AUTHOR_CATALOG = {
  jiangnan: JIANGNAN,
} satisfies Record<string, AuthorEntry>;

export const AUTHOR_IDS = Object.keys(AUTHOR_CATALOG) as AuthorId[];

export function resolveAuthor(value: unknown): AuthorEntry | null {
  if (typeof value !== "string" || !Object.hasOwn(AUTHOR_CATALOG, value)) return null;
  return (AUTHOR_CATALOG as Record<string, AuthorEntry>)[value] ?? null;
}

export function resolveWork(authorId: string, workId: string): PracticeWork | null {
  const author = resolveAuthor(authorId);
  if (author === null) return null;
  return author.works.find((work) => work.id === workId) ?? null;
}