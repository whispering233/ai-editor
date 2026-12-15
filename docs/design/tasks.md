# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

本轮口径见 `docs/research/21-code-metrics.md` §11：只做无损/低风险收口，不承诺 3%；跨层重复行为测试删除按 §11 决策 2 单列为审批卡，必须保留每模块代表性断言与覆盖矩阵。

## 当前

### T20 客户端其余同形小池收敛
- **目标**：outline/canvas 筛选面板、时间轴行内改名、标签池与关系筛选等小池收编，交互与排序语义不变，净减 > 0。
- **改动范围**：`packages/client/src/components/outline/outline-filter-control.tsx`、`components/outline-canvas/CanvasFilterControl.tsx`、`components/timeline/TimelineEvent.tsx`、`components/timeline/TimelineGroup.tsx`、`pages/ReferenceDetail.tsx`、`pages/ReferenceList.tsx`、`pages/EntityDetail.tsx`、`components/entity/setting-rail.tsx`、`components/entity/relations-view.tsx`。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过（含 outline-filter/relation-submit 等 wiring 守卫）。
  3. 保留 `localeCompare` 展示排序语义与筛选联动；如改 DOM/交互则整页重载浏览器核像素并记录。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11、`docs/ui/DESIGN.md`（工作台页头/时间轴/大纲画布）。

### T21 跨包重复 import 合并（收口前）
- **目标**：合并 `packages/*/src` 中同一模块的多条重复 `import` 语句，不改变任何逻辑/类型/行为，净减 > 0。
- **改动范围**：`packages/*/src/**/*.{ts,tsx}`（仅同一模块重复 import 语句合并）；不改 `docs/`、测试断言与 `dist`。
- **依赖**：T20
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm lint && pnpm -r --workspace-concurrency=1 test` 通过（Windows 既有平台红按 `docs/design/build.md` 逐条记录、不新增红）。
  3. diff 仅含 import 行合并（无逻辑/格式/注释变更）；提交说明列出涉及文件数。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11。
