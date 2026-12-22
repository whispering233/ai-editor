# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

### T01 抄写练习
- **目标**：练习工作区新增「抄写练习」：左栏第六项「抄写练习」`#/copy` 列表页（范文样本 + 进度/完成次数 + 今日/累计/完成次数统计条）与 `#/copy/:sampleId` 抄写页（淡色底稿、宽容逐字校验、完成态、重新抄写/从头开始）；范文样本详情页头可进入抄写页；进度与统计只存 `localStorage` 的 `ai-editor:copy:{projectId}`。
- **改动范围**：`packages/client/src/lib/copying*.ts`、`packages/client/src/components/copying/**`、`packages/client/src/pages/CopyList.tsx`、`packages/client/src/pages/CopySession.tsx`、`packages/client/src/pages/PracticeDetail.tsx`、`packages/client/src/pages/practice-detail-shared.tsx`（仅页头动作接线）、`packages/client/src/hooks/use-route.ts`、`packages/client/src/components/nav/nav-items.tsx`、`packages/client/src/lib/workspace-route-guard.ts`、`packages/client/src/lib/document-title.ts`、`packages/client/src/main.tsx` 及对应测试（新增 + 同步 `components/nav/nav-items.test.ts`、`lib/workspace-route-guard.test.ts`、`pages/dashboard-partitions.test.ts`、`lib/domain-models.test.ts`）；不改 `server` / `db` / `shared` / `tools` / `agent`，不改 `practice_samples` 表结构，不加端点与 AI 工具；`docs/design/tasks.md` 只由主会话改。
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint && pnpm -r test` 全绿，新增抄写口径单测与页面测试覆盖 `docs/design/60-practice.md` §10.2 全部口径。
  2. 浏览器 / 页面测试核对：左栏第六项「抄写练习」进 `#/copy` 列表（统计条、样本行进度与完成次数、未开始时显示「未开始」）；范文样本详情页头「抄写」进 `#/copy/:sampleId`；输入正确字实色覆盖、错字标红、退格可改、粘贴无效、空白/换行自动跳过；走完进入完成态且完成次数 +1（重进不重复计）；「重新抄写」/「从头开始」确认后重置 `pos` / `counted` / `finished` 而不重置完成次数与按天字数；数据形状符合 `docs/design/config.md` 的 `ai-editor:copy:{projectId}`。
  3. 契约逐条满足 `docs/design/60-practice.md` §10 与 `docs/ui/DESIGN-pages.md` 抄写两行（含样本详情未保存草稿时先确认再跳抄写、删除样本清理该样本本机记录、无服务端/表/AI 工具改动）。
- **回滚**：`git revert <sha>`；无数据迁移（仅客户端 `localStorage`）。
- **参考**：`docs/design/60-practice.md` §10、`docs/ui/DESIGN-pages.md` §作家文风练习区、`docs/ui/DESIGN-layout-components.md` §练习工作区左栏、`docs/design/config.md`（`ai-editor:copy:{projectId}`）。
