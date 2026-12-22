# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

### T01 抄写当前字光标指示修正
- **目标**：抄写练习页当前待打字改为「淡色底稿字 + `bg-accent` 淡底 + 主色下划线（输入光标）」——不再用实字色 `text-primary`，四态（未抄 / 当前 / 已抄对 / 错字）一眼可辨。
- **改动范围**：`packages/client/src/components/copying/copy-transcript.tsx`（仅 `COPY_CHAR_STATUS_CLASS.current` 字面量）、`packages/client/src/pages/copy-pages.test.tsx`（同步断言与测试标题）；`docs/design/tasks.md` 只由主会话改。不改其它组件/逻辑/依赖/文档。
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint && pnpm --filter @whispering233/ai-editor-client test` 全绿。
  2. 页面测试断言：当前字 class 含 `text-muted-foreground`、`bg-accent`、`underline`、`decoration-primary`、`decoration-2`、`underline-offset-4` 且不含 `text-primary`；未抄 `opacity-40`、已抄 `text-foreground`、错字 `text-error-text` 断言不变；测试标题与行为一致。
  3. CDP / 浏览器核对（深色与浅色两主题、整页重载）：当前字 computed `text-decoration-line: underline`、`text-decoration-thickness: 2px`、`text-underline-offset: 4px`、下划线色为主色、字色为 muted-foreground（非实字色）、opacity 1、底 `bg-accent`；已抄对保持实色；记录深浅两态 computed 色值。
- **回滚**：`git revert <sha>`；仅客户端样式字面量。
- **参考**：`docs/ui/DESIGN-pages.md` §作家文风练习区（抄写页行）、`docs/design/60-practice.md` §10.3。
