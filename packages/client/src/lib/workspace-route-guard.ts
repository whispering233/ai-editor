import type { WorkspaceKind } from "@whispering233/ai-editor-shared";
import type { Route } from "../hooks/use-route";

export const PRACTICE_SEGMENTS: readonly string[] = [
  "author",
  "works",
  "style",
  "practice",
  "free",
  "copy",
];

export const PRACTICE_ALLOWED_SEGMENTS: readonly string[] = [
  ...PRACTICE_SEGMENTS,
  "preferences",
  "debug",
];

export const PRACTICE_REDIRECT_PATH = "/practice";

export const NOVEL_REDIRECT_PATH = "/";

export function workspaceRedirectPath(kind: WorkspaceKind | null, route: Route): string | null {
  if (kind === null) return null;
  const first = route.segments[0];
  if (kind === "practice") {
    if (first === undefined || PRACTICE_ALLOWED_SEGMENTS.includes(first)) return null;
    return PRACTICE_REDIRECT_PATH;
  }
  return first !== undefined && PRACTICE_SEGMENTS.includes(first) ? NOVEL_REDIRECT_PATH : null;
}
