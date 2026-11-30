# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成后清卡，不保留任何实现记录（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T03 悬浮面板今日目标网格与数据刷新
- **目标**：悬浮面板顶部显示「今日目标」10×10 网格 + `今日 N / M 字 · P%`，下方保留「本次」四项；只在可见且目标开启时读 `GET /writing-stats`，打开面板 + 章节保存后按节流窗口刷新；失败 / 未加载 / 目标关闭时整块不渲染；统计页改目标或关目标后，常驻面板的文字与格数同步变化。
- **改动范围**：`packages/client/src/components/stats/stats-hud.tsx`（标题、两节、网格、数据接线、位置收敛依赖；拆 `StatsHudView` 以便 SSR）、`packages/client/src/hooks/use-writing-progress.ts`（支持 `projectId` 变化重拉；`enabled` 含 `visible && 目标开启 && 非专注 && 小说工作区`；同步文件头注释：三个消费点 / 无定时器）、`packages/client/src/hooks/use-writing-goal.ts`（模块级订阅：写回通知同 tab 其他实例，写前读最新值避免互相覆盖）、`packages/client/src/stores/writing-session.ts`（`saveVersion` / `recordSave`）、`packages/client/src/pages/Writing.tsx`（`onSaved` 调 `recordSave`）、`packages/client/src/components/stats/stats-hud.test.tsx`、`packages/client/src/stores/writing-session.test.ts`；`docs/ui/DESIGN.md`、`docs/api/130-api-writing-stats.md`、`AGENTS.md`、`CHANGELOG.md`；不改服务端端点 / 数据库。
- **依赖**：无。
- **验收**：
  1. 单测：`recordSave` 递增 / 换书归零；SSR 断言「码字统计」+「今日目标」「本次」两节 + 四项指标；目标数据为 null 时不渲染「今日目标」；网格存在时已填格数与文字同源。
  2. `pnpm --filter @whispering233/ai-editor-client test`、`pnpm typecheck`、`pnpm lint` 全绿。
  3. `pnpm -r build` 后 ui-verifier 实测 3 条：打开面板显示今日网格（不压字、描边走 hairline）与本次四项；写一章保存后网格 / 百分比更新；统计页改目标或关目标后常驻面板同步（关目标时整节消失、本次仍在）。
- **回滚**：`git revert <sha>`；会话状态是内存态，无数据迁移。
- **参考**：`docs/ui/DESIGN.md` §当日码字悬浮面板、`docs/api/130-api-writing-stats.md`「消费点」/「进度网格」、`AGENTS.md`「每日目标与连续天数」。

### T04 悬浮面板独立开关
- **目标**：`#/stats` 新增「悬浮面板」卡，`Switch` 持久化控制面板；关闭后面板与右下角入口都不渲染、不再自动弹；重新打开恢复入口、回到「不立即弹出」并重置自动弹许可；默认开。
- **改动范围**：`packages/client/src/lib/stats-hud.ts`（新 key `ai-editor:stats-hud` `{ enabled }` 的解析 / 读写，缺省 true）、`packages/client/src/lib/stats-hud.test.ts`、`packages/client/src/stores/writing-session.ts`（`hudEnabled`（初值读 `ai-editor:stats-hud`）/ `setHudEnabled` / `recordDelta` 自动弹守卫；**不入 `EMPTY_SESSION`**、换书不重置；文件头「只存内存」契约注释同步）、`packages/client/src/stores/writing-session.test.ts`、`packages/client/src/components/stats/stats-hud.tsx`（关闭时整块不渲染、数据请求不启用）、`packages/client/src/components/stats/stats-hud.test.tsx`、`packages/client/src/pages/WritingStats.tsx`（开关卡**放在数据分支之外**，加载 / 错误态也渲染）、新建 `packages/client/src/components/stats/stats-hud-card.tsx`（若拆分）、`packages/client/src/pages/writing-stats.test.tsx`；`docs/ui/DESIGN.md`、`docs/design/config.md`、`AGENTS.md`、`CHANGELOG.md`。
- **依赖**：T03。
- **验收**：
  1. 单测：缺省 / 坏 JSON / 非布尔 → 开；写后可读；`setHudEnabled(false)` 关闭面板且 `recordDelta` 不自动开；`setHudEnabled(true)` 恢复入口并重置 `dismissed` / `hasAutoOpened`，不立即弹出；换书不重置开关。
  2. `pnpm --filter @whispering233/ai-editor-client test`、`pnpm typecheck`、`pnpm lint` 全绿。
  3. `pnpm -r build` 后 ui-verifier 实测 3 条：统计页关闭 → 写作页右下角入口消失、面板不再自动弹；刷新后仍关；重新打开 → 入口恢复、下次保存自动弹一次。
- **回滚**：`git revert <sha>`；新增 key 被忽略，无数据迁移。
- **参考**：`docs/ui/DESIGN.md` §码字统计页「悬浮面板」/ §当日码字悬浮面板「入口」「出现 / 关闭」、`docs/design/config.md` §1。

未排期项与有意不做的能力项见 `backlog.md`；最近一批变更（含契约与代码级硬约束）见 `CHANGELOG.md`（含 Unreleased）与 `AGENTS.md`。
