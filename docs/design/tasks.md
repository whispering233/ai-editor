# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T05 聊天消息动作条
- **目标**：有正文的 assistant 消息可一键复制原始 markdown（toast「已复制」）；工具行折叠头带中文状态可访问名（进行中 / 失败 / 成功）；剪贴板写入全仓只保留一份实现。
- **改动范围**：`packages/client/src/components/chat/ChatPanel.tsx`、新增 `packages/client/src/lib/clipboard.ts`、`packages/client/src/components/debug/context-inspector.tsx` 与 `prompt-override-card.tsx`（两处内联 `navigator.clipboard` 收编）、`packages/client/src/stores/ui.ts`（toast key 注释已在文档提交同步，代码改动仅限必要处）、chat 的 SSR / 源码用例；不改 SSE 契约与会话文件。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test chat prompt-override` 全绿；SSR 断言「有正文 → 渲染复制按钮且 `aria-label` 正确」「工具行 `aria-label` 含中文状态词」。
  2. 源码守卫（放 `chat-panel-wiring.test.ts`）断言三处剪贴板写入都走 `copyText`（不得再有裸 `navigator.clipboard.writeText`）。
  3. 浏览器：点复制 → 剪贴板为原始 markdown，toast 出现；无正文的 assistant 消息不渲染动作条。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` §Components `chat-message-stream` / `tool-row`（`chat-message-actions`）。

### T06 首访外观三件
- **目标**：首访无主题偏好时跟随系统深浅色；`document.title` 随书 / 页 / 章变化且 outline 到达后更新；系统开启「减少动态效果」时关掉骨架脉冲与过渡。
- **改动范围**：`packages/client/index.html`、`packages/client/src/hooks/use-theme.ts`、`packages/client/src/components/AppShell.tsx`、`packages/client/src/index.css`、新增 `packages/client/src/lib/theme.ts` 与 `packages/client/src/lib/document-title.ts`、对应纯函数与 SSR 用例。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；真值表：`stored=null + prefersDark → dark`、`stored=light + prefersDark → light`、`stored=dark + prefersLight → dark`；标题派生（无项目 / 书 / 章 / 未知首段）；`PAGE_LABELS` 覆盖 `KNOWN_ROUTE_SEGMENTS` 每个首段，且与左栏导航项 label 同值。
  2. `pnpm lint` 全绿；node 环境（无 `window`）调用两个纯函数不抛错。
  3. 浏览器三景：清 localStorage + 系统深色 → 首帧不闪白；打开某章 → 标签标题为「书名 · 章名」；DevTools 模拟 reduced-motion → 骨架不脉冲。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` §Colors「首访主题」/ §Do / §导航与外壳「窗口 / 标签标题」、`docs/design/50-desktop.md` §4.3「窗口标题」。
