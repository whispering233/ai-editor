# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

### T04 拆分两处 4 层嵌套三元
- **目标**：`delta-create-form.tsx`「目标」分支链与 `auto-backup-panel.tsx`「历史备份」分支链不再有 ≥4 层嵌套三元，改为模块级具名 helper / 纯返回 JSX 的 render 函数，行为/DOM/aria/事件/样式/文案零变化。
- **改动范围**：`packages/client/src/components/delta/delta-create-form.tsx`、`packages/client/src/components/settings/auto-backup-panel.tsx`；不改其它文件（含测试）。
- **依赖**：无
- **验收**：
  1. 两文件内不再存在 ≥4 层嵌套 ConditionalExpression（AST 扫描）；拆分采用模块级具名组件或 `renderX(...)` 纯 JSX 函数，禁止在父组件体内定义子组件再以 `<Inner/>` 渲染（避免 `autoFocus` 输入重挂载）；`frequencyValue` 的 2 层三元不纳入。
  2. `pnpm --filter @whispering233/ai-editor-client test` 全绿（含 `comment-ledger` / `design-discipline`）；`pnpm typecheck`、`pnpm lint`、`pnpm -r build` 全绿。
  3. `git diff --name-only` 仅限上述 2 个文件；无新增注释，无行为/文案/DOM 差异。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN-rules.md`、`docs/design/build.md`「质量门」

### T05 Dashboard 子块抽取
- **目标**：`Dashboard` 主组件体（当前 953 行）在同文件内抽 ≥2 个模块级具名子组件/渲染函数，主函数体减少 ≥150 行；行为/DOM/样式/文案/顺序零变化。
- **改动范围**：`packages/client/src/pages/Dashboard.tsx`；不改其它文件（含测试）。
- **依赖**：无
- **验收**：
  1. 同文件新增 ≥2 个模块级具名子组件/渲染函数（禁止父组件内定义组件身份导致重挂载），`Dashboard` 函数体行数比改动前减少 ≥150 行；`handleExportBook` 的 5 路三元与函数签名逐字保持（`page-wiring-guards.test.ts` 正则断言）。
  2. 以下源码扫描断言不改且全绿：`dashboard-overview.test.ts`、`dashboard-partitions.test.ts`、`page-wiring-guards.test.ts`（含 `loadOutline({ withMetadata: true })` 3 次、`partitionWorkspaces(` 1 次、`renderCreateBookForm(` 3 次、`<Typography.Title level={5}>` 2 次、字符串距离上限与 `<li key={book.path}>…<div` 等）；`pnpm --filter @whispering233/ai-editor-client test`、`pnpm typecheck`、`pnpm lint`、`pnpm -r build` 全绿。
  3. `git diff --name-only` 仅 `Dashboard.tsx`；无新增注释；`pnpm -r build` 后整页重载核对书架/概览页 DOM 与像素无差异。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN-pages.md`「项目概览页 / 根首页」、`docs/design/build.md`「质量门」

### T06 Outline 子块抽取
- **目标**：`OutlineRail` 主函数体（当前 904 行）在同文件内抽 ≥2 个模块级具名子组件/渲染函数，主函数体减少 ≥150 行；行为/DOM/样式/文案/顺序零变化。
- **改动范围**：`packages/client/src/pages/Outline.tsx`；不改其它文件（含测试）。
- **依赖**：无
- **验收**：
  1. 同文件新增 ≥2 个模块级具名子组件/渲染函数；`OutlineRail` 函数体行数比改动前减少 ≥150 行；保留 `renderNodes(visibleNodes, 0)`、`const isCollapsed = !filterActive && collapsed.has(node.id);`、`hasChildren && filterActive` 逐字断言，`function handleDragStart` / `function handleRootDragOver` 保持签名与 2 空格缩进，`numberOutline(` 全文 1 次、含 `draggable:` 行 1 行且含 `!filterActive`、全文无 `localStorage` 且 filter 相关行不出现 `location|navigate|hash`。
  2. `pnpm --filter @whispering233/ai-editor-client test`（含 `outline.test.tsx`、`page-wiring-guards.test.ts`、`comment-ledger`、`design-discipline`）、`pnpm typecheck`、`pnpm lint`、`pnpm -r build` 全绿。
  3. `git diff --name-only` 仅 `Outline.tsx`；无新增注释；`pnpm -r build` 后整页重载核对大纲页（含空态/有节点）DOM 与像素无差异。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN-layout-components.md`「outline-page」、`docs/design/build.md`「质量门」
