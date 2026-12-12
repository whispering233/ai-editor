import type { ProjectListBook } from "@whispering233/ai-editor-shared";

export function isCurrentBook(
  book: Pick<ProjectListBook, "id">,
  config: { id: string } | null,
): boolean {
  return config !== null && book.id === config.id;
}
