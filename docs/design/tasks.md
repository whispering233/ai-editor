# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T05 knip 一次性扫描 + 清死码
- **目标**：knip 首扫清单里「报警 + 人工确认 + build/typecheck/测试通过」三者同时成立的死导出清零；配置与脚本落地但不进 CI
- **改动范围**：根 `package.json`、`knip.json`、`packages/{shared,client,server,tools,agent}/src/**`、`docs/design/backlog.md`（删已完成的 knip 条目）；**保留** `shared/src/utils/mapping.ts` 的 4 个活映射（`mapRowToEntity` / `mapRowToDelta` / `mapOutlineFileToTree` / `mapProjectFileToConfig`）及其断言，只删 test-only 的 6 个导出：`snakeToCamelKey` / `camelToSnakeKey` / `mapEntityToRow` / `mapRowToRelation` / `mapTreeToOutlineFile` / `mapConfigToProjectFile`
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint && pnpm -r test` 全绿
  2. knip 剩余告警每条有白名单或「判定保留」记录（不留无解释的剩余）；`shared/utils/index.ts` 是 `export *` 桶，按首扫真实清单定删除项
  3. `git status` 干净，无 `.bak` / 临时脚本
- **回滚**：`git revert <sha>`（纯删码，无数据迁移）
- **参考**：`DESIGN.md` §Rejected 的 `knip` 行、`backlog.md`「引入 knip」条目
