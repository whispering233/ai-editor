# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

本轮口径 = **零对外契约变更的治理批**（不含用户体验修复与结构重构）。执行顺序按下方排列串行（`packages/client/src` 内多张卡改动范围有交集）。

### T08 路由挂载与 kind 探针同源

- **目标**：挂载表与守卫探针表不再手抄，`hook` / `proposal` / `deduction` 三组补齐
- **改动范围**：新建 `packages/server/src/mounts.ts`、`packages/server/src/index.ts`、`packages/server/src/routes/kind-guard.test.ts`（`smoke.test.ts` 若也镜像则同改）
- **依赖**：无
- **验收**：
  1. `mounts.ts` **只**声明 `{ path, routes, kind }`（探针数据留在测试里，生产模块不带夹具）
  2. 测试断言「每个 `kind` 组都有对应探针」→ 12/12（含 `practice` 的反向守卫）
  3. `pnpm --filter @whispering233/ai-editor-server test` 绿
- **回滚**：`git revert <sha>`
- **参考**：`docs/design/backlog.md` §服务端工程「路由挂载 + kind 守卫清单被手抄 3 份」

### T09 `requireJson` 单源

- **目标**：两份 JSON 列 500 兜底合成一份，文案统一
- **改动范围**：`packages/server/src/json-body.ts`、`routes/deduction.ts`、`routes/deduction-drafts.ts`
- **依赖**：无
- **验收**：
  1. 两文件各删本地实现、改 import（不引入 route→route 依赖）
  2. 500 文案统一为 `` `${label} 损坏（非 JSON 对象）: ${id}` ``（含空格）
  3. `pnpm --filter @whispering233/ai-editor-server test` 绿
- **回滚**：`git revert <sha>`；唯一可见变化 = 内部 500 文案多一个空格
- **参考**：`packages/server/src/json-body.ts` 文件头（请求解析唯一入口）

### T10 `workspace.ts` 抽取

- **目标**：书架 / 工作区目录能力有归属模块，`cloud.ts` 不再从 `project.ts` 借
- **改动范围**：新建 `packages/server/src/workspace.ts`、`routes/project.ts`、`routes/cloud.ts`
- **依赖**：无
- **验收**：
  1. `grep -n 'from "./project.js"' packages/server/src/routes/cloud.ts` = 0
  2. `project.ts` 行数下降且 `GET /project/list` 行为不变（含坏 `project.json` 的现有语义）
  3. `pnpm --filter @whispering233/ai-editor-server test` 全绿（含 `project-delete` / `cloud`）
- **回滚**：`git revert <sha>`
- **参考**：`docs/design/backlog.md` §服务端工程「书架 / 工作区目录能力没有归属模块」