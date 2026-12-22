# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

### T01 抄写当前字仅下划线标记
- **目标**：抄写练习页当前待打字与未抄底稿保持相同字色（`text-muted-foreground/40`）、不加底色，只用主色下划线（输入光标）标记；四态仍可辨。
- **改动范围**：`packages/client/src/components/copying/copy-transcript.tsx`（仅 `COPY_CHAR_STATUS_CLASS.current` 字面量）、`packages/client/src/pages/copy-pages.test.tsx`（当前字断言与测试标题）；`docs/design/tasks.md` 只由主会话改。不改其它组件/逻辑/依赖/文档。
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint && pnpm --filter @whispering233/ai-editor-client test` 全绿。
  2. 页面测试断言：当前字 class 含 `text-muted-foreground/40`、`underline`、`decoration-primary`、`decoration-2`、`underline-offset-4`，不含 `text-primary`、`bg-accent`、`opacity-40`；未抄 `opacity-40`、已抄 `text-foreground`、错字 `text-error-text` 断言不变；测试标题与行为一致。
  3. CDP / 浏览器核对（深色与浅色两主题、整页重载）：当前字 computed 字色与未抄视觉一致（muted-foreground 40% alpha）、背景透明、opacity 1、`text-decoration-line: underline`、`text-decoration-thickness: 2px`、`text-underline-offset: 4px`、下划线色为主色；已抄对保持实色；记录深浅两态 computed 值。
- **回滚**：`git revert <sha>`；仅客户端样式字面量。
- **参考**：`docs/ui/DESIGN-pages.md` §作家文风练习区（抄写页行）、`docs/design/60-practice.md` §10.3。
