// 工作区类型守卫（kind）：小说语义端点 / 字段与练习端点互斥（docs/design/architecture.md「工作区类型（kind）与能力收窄」）。
// **唯一实现**，三处消费：整组中间件 `requireKind(kind)`（组清单与挂载顺序的**唯一来源** = `src/mounts.ts` 的 `ROUTE_MOUNTS`，守卫恒在 `app.route` 之前注册）；
// handler 内 `assertWorkspaceKind`（整组挂不了时用：`PUT /project/config` 与三条 export-novel）；反向守卫 `requireKind("practice")` 随练习路由挂。
// 无当前工作区时**放行**——`NO_PROJECT_OPEN` 409 由各 handler 的 `requireCurrentProject` 给出，守卫不改写既有错误语义（`KIND_MISMATCH` 400 见 docs/api/error-code.md）。
import type { MiddlewareHandler } from "hono";
import type { WorkspaceKind } from "@whispering233/ai-editor-shared";
import { resolveWorkspaceKind } from "@whispering233/ai-editor-shared";
import { HttpError } from "./error.js";
import { getCurrentProject, type ProjectContext } from "../project-context.js";

/** `KIND_MISMATCH` 的固定文案（key = **被要求**的工作区类型）；中间件与 handler 断言共用的单一定义，
 * 与 `docs/api/error-code.md` 逐字一致（文案描述的是「要求」，不随实际 kind 变化）。 */
export const KIND_MISMATCH_MESSAGES: Record<WorkspaceKind, string> = {
  novel: "该端点仅适用于小说工作区",
  practice: "该端点仅适用于练习工作区",
};

/** 断言当前项目的工作区类型；不匹配则抛 400 `KIND_MISMATCH`（handler 内使用，经 errorHandler 转响应）。
 * kind 经 shared `resolveWorkspaceKind` 兜底（旧 project.json 缺该键 → novel）。 */
export function assertWorkspaceKind(project: ProjectContext, required: WorkspaceKind): void {
  if (resolveWorkspaceKind(project.config.kind) === required) return;
  throw new HttpError(400, "KIND_MISMATCH", KIND_MISMATCH_MESSAGES[required]);
}

/** 路由组守卫中间件：当前工作区 kind ≠ `required` → 400 `KIND_MISMATCH`。
 * 无当前工作区（待命态）→ 放行（`docs/api/error-code.md`：`NO_PROJECT_OPEN` 409 语义不变）。 */
export function requireKind(required: WorkspaceKind): MiddlewareHandler {
  return async (_c, next) => {
    const project = getCurrentProject();
    if (project !== null) {
      assertWorkspaceKind(project, required);
    }
    await next();
  };
}
