# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T03 提示词阅读面（排版 / 原文 + 与内置对比）

- **目标**：提示词只读态默认按 markdown 排版、可一键切「原文」（`TextBlock`）；覆盖项可展开行内 unified diff（行级 + 行内字符级高亮、未变段折叠、`-`/`+` 两档底色），原「查看内置原文」弹窗不再存在。
- **改动范围**：`packages/client/src/components/debug/prompt-override-card.tsx`、`prompt-override-card.test.tsx`、`prompt-override-card-wiring.test.ts`；新增 `packages/client/src/components/debug/prompt-diff.tsx` 与 `packages/client/src/lib/prompt-diff.ts`(+test)；`packages/client/package.json`（`diff`）；`packages/client/src/index.css`（`@theme inline` 两个 diff 色槽）；`docs/design/architecture.md`（客户端依赖块补 `diff`，并把已漂移的 `d3-cloud` / `prosemirror-state` / `prosemirror-view` 一并补齐）
- **依赖**：无（T02 已完成，同一文件的串行约束已解除）
- **验收**：
  1. `pnpm -C packages/client exec vitest run src/components/debug src/lib/prompt-diff.test.ts` 全绿，含用例：纯函数 diff（新增/删除/未变段折叠边界/字符级切分）；视图切换不触发任何写请求（`savePrompts` 调用次数 = 0）；切换提示词后对比块收起；`vi.mock("@ant-design/x-markdown")` 已加（照 `author-intro.test.tsx`）
  2. `pnpm -C packages/client build` 通过；`git grep -n "\"diff\"" -- packages/*/package.json` 只命中 client
  3. 浏览器核对（整页重载后）：排版态编号列表有悬挂缩进、覆盖态展开对比可看到 `-`/`+` 行与未变段折叠；浅色与深色两态下 diff 两档底色上的正文对比度 ≥ 4.5:1，实测值写进 `docs/ui/DESIGN.md`
- **回滚**：`git revert <sha>`（无数据迁移；`diff` 仅前端依赖）
- **参考**：`docs/ui/DESIGN.md` `prompt-override` / `text-block`、`docs/design/20-context.md` §1.1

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