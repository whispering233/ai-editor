import {
  AUTHOR_CATALOG,
  AUTHOR_IDS,
  formatRelativeTime,
  resolveAuthor,
  WORKSPACE_KIND_LABELS,
  type AuthorEntry,
  type ProjectListBook,
  type WorkspaceKind,
} from "@whispering233/ai-editor-shared";

export const WORKSPACE_ENTRY_PATH: Record<WorkspaceKind, string> = {
  novel: "/overview",
  practice: "/practice",
};

export const WORKSPACE_SECTION_TITLE: Record<WorkspaceKind, string> = WORKSPACE_KIND_LABELS;

export function partitionWorkspaces(
  books: readonly ProjectListBook[] | null,
): Record<WorkspaceKind, ProjectListBook[]> {
  const partitions: Record<WorkspaceKind, ProjectListBook[]> = { novel: [], practice: [] };
  for (const book of books ?? []) partitions[book.kind].push(book);
  return partitions;
}

export interface PracticeAuthorCard {
  author: AuthorEntry;
  workspace: ProjectListBook | null;
}

export function practiceAuthorCards(
  books: readonly ProjectListBook[] | null,
): PracticeAuthorCard[] {
  const started: PracticeAuthorCard[] = [];
  const seen = new Set<string>();
  for (const workspace of books ?? []) {
    if (workspace.kind !== "practice") continue;
    const author = resolveAuthor(workspace.authorId);
    if (author === null || seen.has(author.id)) continue;
    seen.add(author.id);
    started.push({ author, workspace });
  }
  const unstarted: PracticeAuthorCard[] = AUTHOR_IDS.filter((id) => !seen.has(id)).map((id) => ({
    author: AUTHOR_CATALOG[id],
    workspace: null,
  }));
  return [...started, ...unstarted];
}

export function practiceCardStatus(card: PracticeAuthorCard, sampleCount: number | null): string {
  if (card.workspace === null) return "未开始";
  const parts = sampleCount === null ? [] : [`${sampleCount} 篇范文`];
  parts.push(`最近更新 ${formatRelativeTime(card.workspace.updatedAt)}`);
  return parts.join(" · ");
}

export const AUTHOR_MISSING_HINT = "这个工作区没有关联到预置作家，素材不可用";
