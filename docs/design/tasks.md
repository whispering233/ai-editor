# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T04 上下文全文面（文本块 + JSON 美化 + 排序与占比）

- **目标**：会话上下文的全文块改用 `TextBlock`（行号 / 换行 / 复制）；工具全文与轮次里的调用参数自动缩进美化并可展开全部，解析失败或截断时原样展示；工具行按字数降序、每行显示「占本层 N%」。
- **改动范围**：`packages/client/src/components/debug/context-report-view.tsx`、`context-report-view.test.tsx`、`packages/client/src/lib/context-report.ts`(+test)；**不改**服务端、不改 `packages/shared` 契约
- **依赖**：无（`text-block` 已随 T01 落地）
- **验收**：
  1. `pnpm -C packages/client exec vitest run src/components/debug src/lib/context-report.test.ts` 全绿，含用例：工具 JSON 美化成功 / `JSON.parse` 失败原样 / `truncated = true` 原样；工具行按字数降序且同值按名称码元序；「占本层 N%」在层总量为 0 时不产生 `NaN`
  2. `git grep -n "<pre" -- packages/client/src/components/debug` 零命中
  3. 浏览器核对（整页重载后）：选一条聊天会话 → 展开某工具全文 → JSON 有缩进、"展开全部"可用、"复制"得到屏幕上看到的文本；字数仍等于报告里该工具那一行的数字
- **回滚**：`git revert <sha>`（无数据迁移）
- **参考**：`docs/ui/DESIGN.md` `context-inspector`、`docs/api/160-api-context.md`「全文端点」段