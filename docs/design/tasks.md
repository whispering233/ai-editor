# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T04 调试页「会话上下文」卡（client）

- **目标**：调试页出现该卡：选择器（两组）+ 摘要行 + 三段字符占比条 + 三个默认收起的折叠组 + 行内全文；无项目 / 无会话 / 失败三态正确
- **改动范围**：`packages/client/src/lib/api.ts`、`lib/context-report.ts`（新）、`components/debug/*`、`pages/Debug.tsx`、对应测试；不改服务端
- **依赖**：无（T01–T03 已完成）
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；新增 `renderToString` 用例覆盖：收起态、占比条分段、展开全文、`available=false` 一行、409 走空态、失败走 `ErrorBanner`
  2. `pnpm typecheck` / `pnpm lint` 绿；`design-discipline` 与 `antd-tokens` 用例不变红
  3. 浏览器实测（单个 ui-verifier 子代理）：选会话 → 展开工具全文 → 复制 → 切推演会话；无项目时是空态不是错误条
- **回滚**：`git revert <sha>`；纯客户端
- **参考**：`docs/ui/DESIGN.md` `context-inspector`、`docs/api/160-api-context.md`

### T05 收尾（CHANGELOG 与残留清理）

- **目标**：用户可见变更进 `CHANGELOG.md` 的 `### Added`；源码与 backlog 里没有「第二批」这类过程措辞
- **改动范围**：`CHANGELOG.md`、`docs/design/tasks.md`（清卡）；不改代码
- **依赖**：T04
- **验收**：
  1. `rg "第二批" packages docs/design/backlog.md` 无命中
  2. `pnpm -r build` / `pnpm typecheck` / `pnpm lint` / `pnpm -r test` 全绿（既有 Windows 红除外，见 `backlog.md`「开发环境」）
- **回滚**：`git revert <sha>`
- **参考**：`docs/design/backlog.md`「工具声明不可配」

下一批候选从 `docs/design/backlog.md` 取；排期时按 `AGENTS.md`「任务卡片规则」补全六字段（目标 / 改动范围 / 依赖 / 验收 / 回滚 / 参考）并分配编号（从 `T01` 起，已删编号不复用）。
