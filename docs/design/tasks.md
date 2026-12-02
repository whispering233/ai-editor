# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 软删子树过滤与可见章集合收口到 shared
- **目标**：递归剔除软删子树只剩一处实现（shared），`server` 的 `filterDeletedTree`、`tools` 的 `stripDeletedNodes`、`server/analysis` 的 `visibleChapterIds` 三处副本删除；对外行为零变
- **改动范围**：新增 `packages/shared/src/utils/outline-visibility.ts` + 单测、`shared/src/utils/index.ts`（barrel）、`server/src/routes/outline.ts`、`server/src/routes/analysis.ts`、删 `server/src/analysis/chapters.ts` 与 `chapters.test.ts`、`tools/src/query/outline.ts`、`AGENTS.md`
- **依赖**：无
- **验收**：
  1. `pnpm -r build` + `pnpm typecheck` + `pnpm lint` 绿
  2. server 的 `outline` / `analysis` 测试与 tools 全量测试绿（软删口径不动）
  3. `grep -rn 'deleted === true' packages/*/src --include=*.ts | grep -v test` 的递归过滤只剩 shared 一处
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`backlog.md`「判定重复族」①②；`AGENTS.md`「章节排序/可见性单源」
