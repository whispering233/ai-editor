# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成后清卡，不保留任何实现记录（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T04 悬浮面板独立开关
- **目标**：`#/stats` 新增「悬浮面板」卡，`Switch` 持久化控制面板；关闭后面板与右下角入口都不渲染、不再自动弹；重新打开恢复入口、回到「不立即弹出」并重置自动弹许可；默认开。
- **改动范围**：`packages/client/src/lib/stats-hud.ts`（新 key `ai-editor:stats-hud` `{ enabled }` 的解析 / 读写，缺省 true）、`packages/client/src/lib/stats-hud.test.ts`、`packages/client/src/stores/writing-session.ts`（`hudEnabled`（初值读 `ai-editor:stats-hud`）/ `setHudEnabled` / `recordDelta` 自动弹守卫；**不入 `EMPTY_SESSION`**、换书不重置；文件头「只存内存」契约注释同步）、`packages/client/src/stores/writing-session.test.ts`、`packages/client/src/components/stats/stats-hud.tsx`（关闭时整块不渲染、数据请求不启用）、`packages/client/src/components/stats/stats-hud.test.tsx`、`packages/client/src/pages/WritingStats.tsx`（开关卡**放在数据分支之外**，加载 / 错误态也渲染）、新建 `packages/client/src/components/stats/stats-hud-card.tsx`（若拆分）、`packages/client/src/pages/writing-stats.test.tsx`；`docs/ui/DESIGN.md`、`docs/design/config.md`、`AGENTS.md`、`CHANGELOG.md`。
- **依赖**：无。
- **验收**：
  1. 单测：缺省 / 坏 JSON / 非布尔 → 开；写后可读；`setHudEnabled(false)` 关闭面板且 `recordDelta` 不自动开；`setHudEnabled(true)` 恢复入口并重置 `dismissed` / `hasAutoOpened`，不立即弹出；换书不重置开关。
  2. `pnpm --filter @whispering233/ai-editor-client test`、`pnpm typecheck`、`pnpm lint` 全绿。
  3. `pnpm -r build` 后 ui-verifier 实测 3 条：统计页关闭 → 写作页右下角入口消失、面板不再自动弹；刷新后仍关；重新打开 → 入口恢复、下次保存自动弹一次。
- **回滚**：`git revert <sha>`；新增 key 被忽略，无数据迁移。
- **参考**：`docs/ui/DESIGN.md` §码字统计页「悬浮面板」/ §当日码字悬浮面板「入口」「出现 / 关闭」、`docs/design/config.md` §1。

未排期项与有意不做的能力项见 `backlog.md`；最近一批变更（含契约与代码级硬约束）见 `CHANGELOG.md`（含 Unreleased）与 `AGENTS.md`。
