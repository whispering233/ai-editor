import type { ConfigFileName } from "@whispering233/ai-editor-shared/schemas";

export interface FileState {
  status: "idle" | "loading" | "ready" | "error";
  exists: boolean;
  saved: string;
  draft: string;
  error: string | null;
}

export const initialFileState: FileState = {
  status: "idle",
  exists: false,
  saved: "",
  draft: "",
  error: null,
};

export function fileLoading(state: FileState): FileState {
  return state.status === "idle" || state.status === "error"
    ? { ...state, status: "loading", error: null }
    : state;
}

export function fileLoaded(state: FileState, res: { exists: boolean; content: string }): FileState {
  const keepDraft = state.status === "ready";
  return {
    status: "ready",
    exists: res.exists,
    saved: res.content,
    draft: keepDraft ? state.draft : res.content,
    error: null,
  };
}

export function fileReloaded(res: { exists: boolean; content: string }): FileState {
  return { status: "ready", exists: res.exists, saved: res.content, draft: res.content, error: null };
}

export function fileFailed(state: FileState, message: string): FileState {
  return { ...state, status: "error", error: message };
}

export function fileEdited(state: FileState, draft: string): FileState {
  return { ...state, draft };
}

export function fileSaved(state: FileState): FileState {
  return { ...state, exists: true, saved: state.draft, error: null };
}

export function fileSaveFailed(state: FileState, message: string): FileState {
  return { ...state, error: message };
}

export function fileDirty(state: FileState): boolean {
  return state.status === "ready" && state.draft !== state.saved;
}

export type FileStateMap = Partial<Record<ConfigFileName, FileState>>;

export function stateOf(map: FileStateMap, name: ConfigFileName): FileState {
  return map[name] ?? initialFileState;
}