import { upsertDocument, type Db } from "@whispering233/ai-editor-db";

export function seedChapterText(db: Db, input: { chapterId: string; text: string; now: string }): void {
  upsertDocument(db, {
    ownerKind: "chapter",
    ownerId: input.chapterId,
    content: JSON.stringify([{ type: "paragraph", content: [{ type: "text", text: input.text }] }]),
    contentText: input.text,
    now: input.now,
  });
}
