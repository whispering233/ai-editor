# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

本轮口径 = **零对外契约变更的治理批**（不含用户体验修复与结构重构）。执行顺序按下方排列串行（`packages/client/src` 内多张卡改动范围有交集）。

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