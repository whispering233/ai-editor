import { type ReleaseNoteEntry, isCurrentVersion } from "@whispering233/ai-editor-shared";

export const RELEASE_NOTES: ReleaseNoteEntry[] =
  typeof __RELEASE_NOTES__ === "undefined" ? [] : __RELEASE_NOTES__;

export function initiallyExpandedVersion(notes: ReleaseNoteEntry[], appVersion: string | null): string | null {
  const current = appVersion === null ? undefined : notes.find((entry) => isCurrentVersion(entry, appVersion));
  return current?.version ?? notes[0]?.version ?? null;
}