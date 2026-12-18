# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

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
