export type SaveState = "idle" | "pending" | "saving" | "saved";

export interface SaveStateInput {
  saving: boolean;
  dirty: boolean;
  savedAt: Date | null;
}

export function resolveSaveState({ saving, dirty, savedAt }: SaveStateInput): SaveState {
  if (saving) return "saving";
  if (dirty) return "pending";
  return savedAt !== null ? "saved" : "idle";
}
