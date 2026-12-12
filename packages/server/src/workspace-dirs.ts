import { join } from "node:path";
import { resolveWorkspaceKind, WORKSPACE_DIRS } from "@whispering233/ai-editor-shared";

export function workspaceDirOf(root: string, kind: unknown): string {
  return join(root, WORKSPACE_DIRS[resolveWorkspaceKind(kind)]);
}
