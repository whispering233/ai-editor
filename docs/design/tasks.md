# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T09 重新生成（客户端）
- **目标**：最后一条 assistant 消息（含正文为空的中止轮）出现「重新生成」，点击后视图丢弃该条并原地重跑，新回答照常流式回填；HTTP 失败回滚到发送前快照。
- **改动范围**：`packages/client/src/stores/chat.ts`、`packages/client/src/components/chat/ChatPanel.tsx`、`packages/client/src/stores/chat.test.ts`、`packages/client/src/components/chat/chat-panel.test.tsx`。
- **依赖**：T08
- **验收**：
  1. store 用例：请求体含 `branch: "regenerate"` 且不含用户文本；`messages` 截断到该 assistant 之前（user 气泡保留）；收到 `error` 帧后恢复快照。
  2. SSR：最后一条 assistant 正文为空时动作条仍渲染（只有「重新生成」）；非最后一条 / 流式中不出现可点的重新生成。
  3. 浏览器实测（`ui-verifier`）：点重新生成 → 旧回答消失、新回答流入；无模型时至少验按钮出现条件与失败回滚。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` `chat-message-actions`、`docs/design/30-agent-loop.md` §5。

### T10 编辑重发（客户端）
- **目标**：最后一条 user 消息出现「编辑」，就地编辑确认后从该条起截断并用新文本重跑；取消不改动；HTTP 失败回滚。
- **改动范围**：`packages/client/src/stores/chat.ts`、`packages/client/src/components/chat/ChatPanel.tsx`、`packages/client/src/stores/chat.test.ts`、`packages/client/src/components/chat/chat-panel.test.tsx`。
- **依赖**：T09（共用截断 / 快照 helper）
- **验收**：
  1. store 用例：请求体含 `branch: "edit"` 与新文本；`messages` 截断到该 user 之前再乐观追加；`error` 帧恢复快照。
  2. SSR：只有最后一条 user 消息有「编辑」；流式中没有；进入编辑态时气泡渲染为可编辑区（`Bubble.editable` 受控）。
  3. 浏览器实测（`ui-verifier`）：点编辑 → 改文字 → 确定 → 旧回答消失、新回答流入；点取消 → 消息列表与选中不变。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` `chat-message-actions`、`docs/design/30-agent-loop.md` §5。
