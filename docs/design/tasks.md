# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成后清卡，不保留任何实现记录（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 自定义每日码字目标
- **目标**：`#/stats` 的「今日目标」卡只保留一个数字输入框，可把日目标改成任意正整数；刷新后保持，写作页卷章栏的今日目标元信息行自动跟随；空值 / 0 / 负数 / 超界值不落盘，失焦回到上一个合法值。
- **改动范围**：`packages/client/src/lib/writing-goal.ts`（删 `WRITING_GOAL_PRESETS`，加 `DEFAULT_WRITING_GOAL` / `WRITING_GOAL_MIN` / `WRITING_GOAL_MAX` / `WRITING_GOAL_STEP` / `clampWritingGoal` / `isValidWritingGoal`，收紧 `parseWritingGoalPreference`）、`packages/client/src/hooks/use-writing-goal.ts`（`setGoal` 用 `isValidWritingGoal` 守卫，非法值不写）、`packages/client/src/components/stats/goal-card.tsx`（`Segmented` → `InputNumber`；**不设 `min`/`max`**，范围在 `onChange` 判定，避免 antd 失焦静默夹值落盘）、`packages/client/src/lib/writing-goal.test.ts`、`packages/client/src/lib/writing-progress.test.ts`（移除 `WRITING_GOAL_PRESETS` 依赖）、`packages/client/src/components/stats/goal-card.test.tsx`；`docs/ui/DESIGN.md`、`docs/api/130-api-writing-stats.md`、`docs/design/config.md`、`AGENTS.md`、`CHANGELOG.md`；不改服务端 / 数据库。
- **依赖**：无。
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test`、`pnpm typecheck`、`pnpm lint` 全绿；新增「750 保留 / 0 与负数回落缺省 / 小数取整 / 超界夹逼读侧 / 空值不写」用例，以及 `isValidWritingGoal` 合法 / 非法与 `setGoal` 非法值不写的纯函数守卫，`writing-progress.test.ts` 不再引用已删常量。
  2. `pnpm -r build` 后由 ui-verifier 在 `#/stats` 实测 3 条：输入 750 后卡片文案与写作页元信息行同步；刷新后仍是 750；空值 / 0 / 200000 不落盘且失焦回填。
- **回滚**：`git revert <sha>`；偏好 key 形状未变，旧值（200 / 500 / 1000）仍合法。
- **参考**：`docs/ui/DESIGN.md` §码字统计页「今日目标」、`docs/api/130-api-writing-stats.md`「每日目标与连续天数」、`docs/design/config.md` §1。

### T02 统计页今日目标 10×10 网格
- **目标**：`#/stats` 的「今日目标」卡用 10×10 = 100 格展示今日完成度；已填格数 = `goalGridFilled`（floor、封顶 100），已填格 `heat-3`、空格 `bg-accent`；宽屏两栏、窄屏堆叠；超额仍满格，文字行显示 `goalPercent` 与 `+N 字`。
- **改动范围**：`packages/client/src/lib/writing-goal.ts`（`GOAL_GRID_SIZE` / `GOAL_GRID_CELLS` / `goalPercent` / `goalGridFilled`）、`packages/client/src/lib/writing-stats.ts`（新增 `GOAL_CARD_TWO_COLUMN_MIN_WIDTH`，不复用页面级 `STATS_TWO_COLUMN_MIN_WIDTH`）、`packages/client/src/lib/writing-goal.test.ts`、`packages/client/src/lib/writing-stats.test.ts`（源码守卫：`goal-card.tsx` 含 `@container` 与同值类字面量，且 `@container` 开标签不含 `@min-[`）、新建 `packages/client/src/components/stats/goal-grid.tsx`、新建 `packages/client/src/components/stats/goal-grid.test.tsx`、`packages/client/src/components/stats/goal-card.tsx`（横条 → 网格；主体挂 `@container`，两栏类挂子元素；同步头注释；两栏）、`packages/client/src/components/stats/goal-card.test.tsx`；`docs/ui/DESIGN.md`、`docs/api/130-api-writing-stats.md`、`AGENTS.md`、`CHANGELOG.md`；不改服务端 / 数据库。
- **依赖**：T01。
- **验收**：
  1. 单测覆盖 0% / 50% / 100% / 120% 超额 / 目标非法；SSR 断言 100 格、已填格数、`role="img"` + `aria-label`、无 `ant-progress`、横条 `width:100%` 已消失、`@container` 与 `GOAL_CARD_TWO_COLUMN_MIN_WIDTH` 类字面量同值，且带 `@container` 的开标签不含 `@min-[`（结构断言，防同元素错挂）。
  2. `pnpm --filter @whispering233/ai-editor-client test`、`pnpm typecheck`、`pnpm lint` 全绿。
  3. `pnpm -r build` 后 ui-verifier 在 1440 与 320 宽各核 2 条：两栏 / 堆叠；0 / 50% / 100% / 超额四态格数与颜色；窄端随卡片压缩、无横向滚动。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` §Colors「码字热力色」/ §码字统计页「今日目标」/「布局」、`docs/api/130-api-writing-stats.md`「客户端派生」/「进度网格」。

### T03 悬浮面板今日目标网格与数据刷新
- **目标**：悬浮面板顶部显示「今日目标」10×10 网格 + `今日 N / M 字 · P%`，下方保留「本次」四项；只在可见且目标开启时读 `GET /writing-stats`，打开面板 + 章节保存后按节流窗口刷新；失败 / 未加载 / 目标关闭时整块不渲染；统计页改目标或关目标后，常驻面板的文字与格数同步变化。
- **改动范围**：`packages/client/src/components/stats/stats-hud.tsx`（标题、两节、网格、数据接线、位置收敛依赖；拆 `StatsHudView` 以便 SSR）、`packages/client/src/hooks/use-writing-progress.ts`（支持 `projectId` 变化重拉；`enabled` 含 `visible && 目标开启 && 非专注 && 小说工作区`；同步文件头注释：三个消费点 / 无定时器）、`packages/client/src/hooks/use-writing-goal.ts`（模块级订阅：写回通知同 tab 其他实例，写前读最新值避免互相覆盖）、`packages/client/src/stores/writing-session.ts`（`saveVersion` / `recordSave`）、`packages/client/src/pages/Writing.tsx`（`onSaved` 调 `recordSave`）、`packages/client/src/components/stats/stats-hud.test.tsx`、`packages/client/src/stores/writing-session.test.ts`；`docs/ui/DESIGN.md`、`docs/api/130-api-writing-stats.md`、`AGENTS.md`、`CHANGELOG.md`；不改服务端端点 / 数据库。
- **依赖**：T02。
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
