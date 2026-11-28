// 工作区目录派生：`<创作根>/<kind 目录>` 的唯一计算处
//
// 目录名不手抄字面量（唯一定义 = shared `WORKSPACE_DIRS`）；`kind` 收 `unknown` 以便直接把
// project.json 里的原始值传进来——兜底语义（缺键 / 非法值 → `DEFAULT_WORKSPACE_KIND`）
// 由 shared `resolveWorkspaceKind` 单点决定，调用方不各写一遍。
import { join } from "node:path";
import { resolveWorkspaceKind, WORKSPACE_DIRS } from "@whispering233/ai-editor-shared";

/**
 * 工作区根目录（创作根/<kind 目录>）。
 * 参数顺序是 `(root, kind)`——与 `routes/project.ts` 的 `listWorkspaceDir(kind, root)` 相反。
 */
export function workspaceDirOf(root: string, kind: unknown): string {
  return join(root, WORKSPACE_DIRS[resolveWorkspaceKind(kind)]);
}
