# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 聊天分支数据面与切换
- **目标**：编辑重发 / 重新生成产生的旧提问与旧回答可通过 API 只读查看，并可从任一分支继续；非法目标返回 400，在途返回 409。
- **改动范围**：`packages/agent/src/runtime/sessions.ts`（+test）、`packages/server/src/routes/chat.ts`（+test）、`packages/shared/src/types/api.ts`（+test）；不改会话文件格式、数据库与客户端。
- **依赖**：无。
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-agent test` 与 `pnpm --filter @whispering233/ai-editor-server test` 全绿；新增 fixture 覆盖 edit / regenerate 产生 sibling user 的 `branchPoints`（`messageId`、`leafId`、首尾预览、顺序旧→新）与无旁支会话 `[]`。
  2. `GET /messages?leaf=<旧分支末端>` 返回该分支消息且不改变活动 leaf；`GET /branches` 只回 `{ leafId, activeLeafId, branchPoints }`；`branch_from` 成功后会话文件新增一条 user 消息且旧分支条目仍在（文件不被重写）。
  3. 未知 leaf / 首条 system 条目 / 悬空 toolCall → 400 `BRANCH_TARGET_MISSING`；`branch_from` 与 `branch` 或与 `context.deduction` / `context.completion` 同给 → 400 `VALIDATION_ERROR`；在途 → 409 `CHAT_BUSY`。
- **回滚**：`git revert <sha>`；无数据迁移（会话文件只追加）。
- **参考**：`docs/design/30-agent-loop.md` §6、`docs/api/80-api-chat.md`（POST /chat、GET messages、GET branches）、`docs/api/error-code.md`。

### T02 聊天分支 UI
- **目标**：用户能在消息上看到旁支、预览旧分支并从它继续；活动分支只在新消息落盘时切换。
- **改动范围**：`packages/client/src/components/chat/**`、`packages/client/src/stores/chat.ts`、`packages/client/src/lib/api.ts`（+tests）；不改服务端与会话文件。
- **依赖**：T01。
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；断言覆盖：无旁支不渲染、有旁支渲染「旁支 N」、弹层预览、预览态 composer 禁用、继续发送带 `branch_from`、`agent_end` / `stopStreaming` 后刷新一次、`streaming` 禁用。
  2. 浏览器（先 `pnpm -r build`，整页重载）：用同一提问连续编辑两次的会话，旧提问旁显示「旁支 1」→ 预览旧回答 → 从旧分支继续 → 输入并发送 → 新回答落在该分支，重载后仍在；停止生成后按钮恢复；`local-*` 气泡在 edit / regenerate 后能命中 `branchPoints`，`branch_from` 不走误对齐。
  3. 预览 / 回到活动分支复用 store 的 `loadSeq` 守卫，不引入第二套请求状态；预览不改变会话列表 `messageCount` / `lastMessage`。
- **回滚**：`git revert <sha>`；纯前端状态，无数据迁移。
- **参考**：`docs/ui/DESIGN.md` `chat-message-actions`、`docs/design/30-agent-loop.md` §6、`docs/api/80-api-chat.md`。

### T03 docx 条目组装
- **目标**：shared 能产出可被 Word 打开的最小 OOXML 条目集（含投稿稿排版），下游 server 可直接 zip。
- **改动范围**：`packages/shared/src/utils/docx-export.ts`（新增）、`packages/shared/src/utils/xml.ts`（新增，EPUB 迁移）、`packages/shared/src/utils/epub-export.ts`（改为引用 XML 工具）、`packages/shared/src/index.ts`、相关 tests（含 `epub-export.test.ts` import 迁移）；不改 server 与 client。
- **依赖**：无。
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-shared test` 全绿；新增用例覆盖 A4 / 字体 / 行距 / 首行缩进、Heading 1/2、卷标题与首章同页 / 后续章分页、空章 / 空卷 / 直挂 root 章、页脚 PAGE、XML 转义与非法控制字符、Content Types / rels 字面值、无书名页 / TOC。
  2. 条目集顺序固定且 `[Content_Types].xml` 第一项；`pnpm -r build` 通过（shared 产物可被下游读取）。
- **回滚**：`git revert <sha>`；纯函数与测试，无数据迁移。
- **参考**：`docs/design/110-docx-export.md` §2–§6、`docs/design/100-epub-export.md`。

### T04 docx 导出端点
- **目标**：`GET /api/v1/project/export-novel-docx` 返回可下载的 `.docx`，只读且无可见章 400。
- **改动范围**：`packages/server/src/routes/project.ts`（+test）；不改 shared（T03 已给）、数据库与导出框。
- **依赖**：T03。
- **验收**：
  1. 先 `pnpm -r build`，再 `pnpm --filter @whispering233/ai-editor-server test` 全绿；新增用例断言 Content-Type、`Content-Disposition` 文件名、解压条目集、409 / 400 / `KIND_MISMATCH`。
  2. 导出前后 `project.json` / `outline.json` / `data.db` 内容与 mtime 不变（只读，不做 `wal_checkpoint`）；无可见章返回 400 而非空包。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/api/10-api-project.md` docx 节、`docs/design/110-docx-export.md` §7–§8。

### T05 docx 导出入口
- **目标**：导出框可导出 Word，文件名与 MIME 正确；练习工作区不多出选项。
- **改动范围**：`packages/client/src/components/shelf/export-book-dialog.tsx`（+test）、`packages/client/src/pages/Dashboard.tsx`（+`dashboard-shelf.test.ts`）、`packages/client/src/lib/api.ts`；不改服务端与 shared。
- **依赖**：T02、T04（T02 与 T05 都改 `lib/api.ts`，必须串行）。
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；更新既有「四项 / 四种产物」断言为五项，并新增 docx 选项 / URL / toast / 练习收窄断言。
  2. 浏览器（先 `pnpm -r build`，整页重载）：小说导出框 5 项，选 Word 下载 `.docx`，响应 MIME 为 `application/vnd.openxmlformats-officedocument.wordprocessingml.document`，文件魔数 `PK`；练习工作区仅 1 项。
  3. `lib/api.ts` 不复用 `ARCHIVE_CONTENT_TYPE`（zip / octet-stream），docx 走独立 MIME 白名单。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` `export-book-dialog`、`docs/api/10-api-project.md` docx 节、`docs/design/110-docx-export.md` §7–§8。
