import type { MiddlewareHandler } from "hono";
import type { WorkspaceKind } from "@whispering233/ai-editor-shared";
import { resolveWorkspaceKind } from "@whispering233/ai-editor-shared";
import { HttpError } from "./error.js";
import { getCurrentProject, type ProjectContext } from "../project-context.js";

export const KIND_MISMATCH_MESSAGES: Record<WorkspaceKind, string> = {
  novel: "该端点仅适用于小说工作区",
  practice: "该端点仅适用于练习工作区",
};

export function assertWorkspaceKind(project: ProjectContext, required: WorkspaceKind): void {
  if (resolveWorkspaceKind(project.config.kind) === required) return;
  throw new HttpError(400, "KIND_MISMATCH", KIND_MISMATCH_MESSAGES[required]);
}

export function requireKind(required: WorkspaceKind): MiddlewareHandler {
  return async (_c, next) => {
    const project = getCurrentProject();
    if (project !== null) {
      assertWorkspaceKind(project, required);
    }
    await next();
  };
}
