import type { AUTHOR_CATALOG } from "./catalog.js";

export interface PracticeWork {
  id: string;
  name: string;
  intro: string;
}

export interface AuthorEntry {
  id: string;
  name: string;
  intro: string;
  works: readonly PracticeWork[];
  styleNotes: string;
}

export type AuthorId = keyof typeof AUTHOR_CATALOG;