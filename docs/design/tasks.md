# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T05 文档终态与 CHANGELOG
- **目标**：文档不再把契约指向源码注释，版本变更如实记录零注释结果
- **改动范围**：`CHANGELOG.md`、`docs/research/21-code-metrics.md`（实测回填）、其余 `docs/` 与 `README.md` 的残余指针
- **依赖**：T04
- **验收**：
  1. 全仓 `docs/`、`AGENTS.md`、`README.md` grep「源码注释 / 常量注释 / 注释里」类表述为 0
  2. `CHANGELOG.md` 的 `[Unreleased]` 条目改为「注释归零」，数字与 `git diff --numstat` 实测一致
  3. `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 全绿且 `git status` 干净
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7–§8
