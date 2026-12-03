# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T05 收尾（CHANGELOG 与残留清理）

- **目标**：用户可见变更进 `CHANGELOG.md` 的 `### Added`；源码与 backlog 里没有「第二批」这类过程措辞
- **改动范围**：`CHANGELOG.md`、`docs/design/tasks.md`（清卡）；不改代码
- **依赖**：无（T01–T04 已完成）
- **验收**：
  1. `rg "第二批" packages docs/design/backlog.md` 无命中
  2. `pnpm -r build` / `pnpm typecheck` / `pnpm lint` / `pnpm -r test` 全绿（既有 Windows 红除外，见 `backlog.md`「开发环境」）
- **回滚**：`git revert <sha>`
- **参考**：`docs/design/backlog.md`「工具声明不可配」

下一批候选从 `docs/design/backlog.md` 取；排期时按 `AGENTS.md`「任务卡片规则」补全六字段（目标 / 改动范围 / 依赖 / 验收 / 回滚 / 参考）并分配编号（从 `T01` 起，已删编号不复用）。
