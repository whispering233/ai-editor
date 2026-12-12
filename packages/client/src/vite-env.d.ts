import type { ReleaseNoteEntry } from "@whispering233/ai-editor-shared";

export {};

declare global {
  const __RELEASE_NOTES__: ReleaseNoteEntry[];
}