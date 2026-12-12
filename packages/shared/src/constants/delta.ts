export const SET_ONLY_FIELDS: Record<string, readonly string[]> = {
  hook: ["status"],
};

export const IMMUTABLE_FIELDS: Record<string, readonly string[]> = {
  character: ["role", "description", "priority"],
};

export const REMOVED_CHARACTER_FIELDS: readonly string[] = ["status", "abilities"];
