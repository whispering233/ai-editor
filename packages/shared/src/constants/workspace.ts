export type WorkspaceKind = "novel" | "practice";

export const DEFAULT_WORKSPACE_KIND: WorkspaceKind = "novel";

export const WORKSPACE_DIRS: Record<WorkspaceKind, string> = {
  novel: "books",
  practice: "practice",
};

export const WORKSPACE_KINDS = Object.keys(WORKSPACE_DIRS) as WorkspaceKind[];

export const WORKSPACE_KIND_LABELS: Record<WorkspaceKind, string> = {
  novel: "小说",
  practice: "文风练习",
};

export function resolveWorkspaceKind(value: unknown): WorkspaceKind {
  return WORKSPACE_KINDS.find((kind) => kind === value) ?? DEFAULT_WORKSPACE_KIND;
}
