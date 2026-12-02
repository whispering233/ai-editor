# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 「找到节点后判空/软删」谓词收口
- **目标**：13 处手写的 `x === undefined || x.deleted === true`（含 `?.deleted === true`）换成 shared 单一谓词，行为不变
- **改动范围**：`packages/shared/src/utils/outline-visibility.ts`（加 `isVisibleNode`）+ 单测；`server/src/{chat-context,routes/{delta,manuscript,names,project,proposal,relation,trash,deduction,deduction-drafts}}.ts`、`tools/src/{analysis/hook,proposal/types,query/outline}.ts`；`AGENTS.md`
- **依赖**：无
- **验收**：
  1. `grep -rn '=== undefined || .*deleted === true' packages/{server,tools}/src --include=*.ts | grep -v test` 为 0
  2. 带类型判定的扫描（`|| x.type !== "…"`）**不强行改**：现有判别联合收窄靠 `type` 判别，改成谓词会丢类型收窄——在卡外登记为「有意保留」
  3. `pnpm -r build` + typecheck + lint 绿；server/tools 全量测试绿（环境类红不计）
- **回滚**：`git revert <sha>`；无迁移
- **参考**：`backlog.md`「判定重复族」①；`AGENTS.md`「软删过滤单源」
