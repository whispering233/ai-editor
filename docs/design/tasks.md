# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T07 历史消息与 messageCount 走活动分支
- **目标**：有旁支的会话里，`GET /chat/sessions/:id/messages` 只返回活动分支的消息，会话列表的 `messageCount` / `lastMessage` 与之一致；线性会话结果不变。
- **改动范围**：`packages/agent/src/runtime/sessions.ts`、`packages/agent/src/runtime/sessions.test.ts`、`packages/server/src/routes/chat.ts`（messages 端点）、`packages/server/src/routes/chat.test.ts`；不改客户端。
- **依赖**：无
- **验收**：
  1. 新增用例：用 pi `SessionManager` 写一个**带旁支**的会话文件（同一 user 消息两个回答分支、文件末条在 B 分支）→ `/messages` 只返回 B 分支；`messageCount` 与返回条数一致；既有线性会话用例全绿。
  2. `pnpm --filter @whispering233/ai-editor-server exec vitest run src/routes/chat.test.ts`、`pnpm --filter @whispering233/ai-editor-agent test`、`pnpm typecheck` 全绿。
- **回滚**：`git revert <sha>`；无数据迁移（会话文件格式不变）。
- **参考**：`docs/api/80-api-chat.md`「GET /chat/sessions/:id/messages」、`docs/design/30-agent-loop.md` §4。

### T08 服务端会话分支（edit / regenerate）
- **目标**：`POST /chat` 带 `branch` 时，活动分支最后一条 user 消息成为回退点：`edit` 用新文本、`regenerate` 用其原文重跑；旧分支留档，模型请求只看到新分支。
- **改动范围**：`packages/shared/src/types/api.ts`（`chatSendReqSchema` + `ERROR_CODES`）、`packages/shared/src/types/api.test.ts`、`packages/server/src/routes/chat.ts`、`packages/server/src/routes/chat.test.ts`。
- **依赖**：T07
- **验收**：
  1. faux runtime 用例：`edit` 后第二次请求的 `TranscriptContext` 只含新 user 文本（旧问题 / 旧回答不出现），会话文件里旧 assistant 条目仍在且条目数增加；`regenerate` 只出现一份同样的 user 文本；「叶子已是目标」（assistant 未落盘）的中止轮不产生重复 user；缺 `session_id` → 400 `VALIDATION_ERROR`，空会话 → 400 `BRANCH_TARGET_MISSING`，`branch` + `context` → 400 `VALIDATION_ERROR`，在途 → 409 `CHAT_BUSY`。
  2. `ERROR_CODES` 含 `BRANCH_TARGET_MISSING`（shared 测试断言）；`pnpm --filter @whispering233/ai-editor-server exec vitest run src/routes/chat.test.ts` 与 `pnpm typecheck` 全绿。
- **回滚**：`git revert <sha>`；无数据库迁移。
- **参考**：`docs/api/80-api-chat.md`「POST /api/v1/chat」、`docs/design/30-agent-loop.md` §5、`docs/api/error-code.md`。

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
