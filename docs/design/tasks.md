# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T11 全量验收与收尾

- **目标**：批次回归、性能实测、CHANGELOG 与任务卡收口。
- **改动范围**：`CHANGELOG.md`、`docs/design/tasks.md`（清卡）、验收中发现的小修；不改产品能力。
- **依赖**：无
- **验收**：
  1. `pnpm typecheck && pnpm lint && pnpm -r test` 通过（server 仅剩已知 WebDAV 环境红，写明条数）。
  2. 120 会话列表 < 500ms、1000 章 / 500 实体体检 < 200ms，命令与数字记录。
  3. `#/health` 浏览器核对四区块 / 空态 / 失败态 / 引用跳转各一次。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/build.md` 的验证命令。
