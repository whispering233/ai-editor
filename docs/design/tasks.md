# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 只读文本块组件（行号 / 换行 / 复制）

- **目标**：存在唯一的只读长文本块组件，渲染时带行号槽、换行开关与复制入口；未被任何页面消费前不改变现有页面行为。
- **改动范围**：`packages/client/src/components/ui/text-block.tsx`（新增）、`packages/client/src/components/ui/text-block.test.tsx`（新增）；**不改**任何页面、不改 `package.json`、不改 `index.css`
- **依赖**：无
- **验收**：
  1. `pnpm -C packages/client exec vitest run src/components/ui/text-block.test.tsx` 全绿，用例覆盖：按逻辑行编号（软折续行不重复编号）、换行开关切换 `whitespace-pre` / `whitespace-pre-wrap`、`onCopy` 收到未加行号的原文、不传 `onCopy` 时无复制按钮
  2. `git grep -n "text-block" -- packages/client/src ':!*text-block*'` 无命中（组件尚未接线，本轮不改页面）
  3. `pnpm typecheck` 与 `pnpm -C packages/client lint` 通过
- **回滚**：`git revert <sha>`（纯新增文件，无数据迁移）
- **参考**：`docs/ui/DESIGN.md` §Components「排版与容器」`text-block`

### T02 恢复内置默认（可达性 + 批量）与零计数文案

- **目标**：开关说明不再出现任何份数；「恢复默认」在未覆盖的提示词上也可见（禁用 + 说明）；有覆盖时可一键「全部恢复内置」且弹框逐项列出将被清空的键；状态行同时显示「内置 N 字 · 当前 N 字」。
- **改动范围**：`packages/client/src/components/debug/prompt-override-card.tsx`、`prompt-override-card.test.tsx`、`prompt-override-card-wiring.test.ts`；`packages/client/src/lib/api.ts`、`packages/server/src/routes/settings.ts`、`packages/server/src/prompts-config.ts`、`packages/shared/src/types/api.ts` 中「三份」注释/文案改为零计数措辞；**不改** API 契约、不改 `prompts.json` 结构
- **依赖**：无
- **验收**：
  1. `pnpm -C packages/client exec vitest run src/components/debug` 全绿，含新增用例：未覆盖时「恢复默认」存在且 `disabled`；`dirty`（含只改 `enabled` 未保存）时两个恢复按钮都 `disabled`；「全部恢复内置」发出 `{ enabled, prompts: {} }` 且 `enabled` 取当前落盘值；仅 1 份覆盖时按钮仍渲染、0 份时不渲染
  2. `git grep -n "三份" -- packages/client/src packages/server/src packages/shared/src` 零命中（`packages/agent/**` 的历史 provenance 注释不动）
  3. `pnpm typecheck` 通过；`grep -n "关闭后全部使用内置文本" packages/client/src/components/debug/prompt-override-card.tsx` 命中
- **回滚**：`git revert <sha>`（无数据迁移）
- **参考**：`docs/ui/DESIGN.md` `prompt-override`、`docs/design/20-context.md` §1.1

### T03 提示词阅读面（排版 / 原文 + 与内置对比）

- **目标**：提示词只读态默认按 markdown 排版、可一键切「原文」（`TextBlock`）；覆盖项可展开行内 unified diff（行级 + 行内字符级高亮、未变段折叠、`-`/`+` 两档底色），原「查看内置原文」弹窗不再存在。
- **改动范围**：`packages/client/src/components/debug/prompt-override-card.tsx`、`prompt-override-card.test.tsx`、`prompt-override-card-wiring.test.ts`；新增 `packages/client/src/components/debug/prompt-diff.tsx` 与 `packages/client/src/lib/prompt-diff.ts`(+test)；`packages/client/package.json`（`diff`）；`packages/client/src/index.css`（`@theme inline` 两个 diff 色槽）；`docs/design/architecture.md`（客户端依赖块补 `diff`，并把已漂移的 `d3-cloud` / `prosemirror-state` / `prosemirror-view` 一并补齐）
- **依赖**：T01（文本块）、T02（同一文件，必须串行）
- **验收**：
  1. `pnpm -C packages/client exec vitest run src/components/debug src/lib/prompt-diff.test.ts` 全绿，含用例：纯函数 diff（新增/删除/未变段折叠边界/字符级切分）；视图切换不触发任何写请求（`savePrompts` 调用次数 = 0）；切换提示词后对比块收起；`vi.mock("@ant-design/x-markdown")` 已加（照 `author-intro.test.tsx`）
  2. `pnpm -C packages/client build` 通过；`git grep -n "\"diff\"" -- packages/*/package.json` 只命中 client
  3. 浏览器核对（整页重载后）：排版态编号列表有悬挂缩进、覆盖态展开对比可看到 `-`/`+` 行与未变段折叠；浅色与深色两态下 diff 两档底色上的正文对比度 ≥ 4.5:1，实测值写进 `docs/ui/DESIGN.md`
- **回滚**：`git revert <sha>`（无数据迁移；`diff` 仅前端依赖）
- **参考**：`docs/ui/DESIGN.md` `prompt-override` / `text-block`、`docs/design/20-context.md` §1.1

### T04 上下文全文面（文本块 + JSON 美化 + 排序与占比）

- **目标**：会话上下文的全文块改用 `TextBlock`（行号 / 换行 / 复制）；工具全文与轮次里的调用参数自动缩进美化并可展开全部，解析失败或截断时原样展示；工具行按字数降序、每行显示「占本层 N%」。
- **改动范围**：`packages/client/src/components/debug/context-report-view.tsx`、`context-report-view.test.tsx`、`packages/client/src/lib/context-report.ts`(+test)；**不改**服务端、不改 `packages/shared` 契约
- **依赖**：T01（文本块）
- **验收**：
  1. `pnpm -C packages/client exec vitest run src/components/debug src/lib/context-report.test.ts` 全绿，含用例：工具 JSON 美化成功 / `JSON.parse` 失败原样 / `truncated = true` 原样；工具行按字数降序且同值按名称码元序；「占本层 N%」在层总量为 0 时不产生 `NaN`
  2. `git grep -n "<pre" -- packages/client/src/components/debug` 零命中
  3. 浏览器核对（整页重载后）：选一条聊天会话 → 展开某工具全文 → JSON 有缩进、"展开全部"可用、"复制"得到屏幕上看到的文本；字数仍等于报告里该工具那一行的数字
- **回滚**：`git revert <sha>`（无数据迁移）
- **参考**：`docs/ui/DESIGN.md` `context-inspector`、`docs/api/160-api-context.md`「全文端点」段