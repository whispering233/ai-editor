# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T05 中栏内部保底与 rail 瞬态让位
- **目标**：默认态正文列不小于 `WRITING_CONTENT_MIN_WIDTH`；rail 拖拽上限随中栏宽收敛；放不下时 rail 瞬态让位、宽度恢复后自动回来且不写偏好。
- **改动范围**：`hooks/use-writing-rail.ts`、`lib/writing-rail.ts`（或同层纯函数）、`pages/Writing.tsx`、`hooks/use-element-width.ts`（与 T04 共用）、`AGENTS.md`（§数值单源登记新常量）；不改表结构。
- **依赖**：无
- **验收**：
  1. 1024 + 会话宽 960：打开写作页 rail 默认让位、正文列 ≥ 最小宽；拉宽视口后 rail 自动恢复。
  2. 让位期间点左钮 = 手动展开（取消自动态）；`ai-editor:writing-rail` 未被让位改写（前后 JSON 相等）。
  3. 纯函数单测覆盖 `rail 偏好宽 + 最小宽` 与 `+ 回差` 两档边界。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md`「宽度与收起」、`docs/design/97-find-replace.md` §1
