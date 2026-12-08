# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T05 书级三字段与提示注入
- **目标**：`GET /project/config` 返回 `storyConcept` / `premise` / `logline`（缺省空串）；PUT 按各上限校验、仅 `logline` / `premise` 值变化时 409 并释放运行时；系统提示按「logline → premise」固定顺序追加，空值不加字节；仅小说工作区可写。
- **改动范围**：`packages/shared/src/constants/project.ts`、`packages/shared/src/types/project.ts`、`packages/shared/src/types/api.ts`、`packages/shared/src/utils/mapping.ts` 与其测试；`packages/agent/src/runtime/resources.ts`、`packages/agent/src/runtime/project-runtime.ts` 与装配测试；`packages/server/src/routes/project.ts`、`packages/server/src/chat-runtime.ts`、`packages/server/src/routes/chat.ts`、`packages/server/src/routes/project.test.ts`。
- **依赖**：无
- **验收**：
  1. 服务端测试：三键缺省 → 空串；各自越界 → 400；练习工作区 → 400；有在途流且 `logline` 值变化 → 409，仅改 `storyConcept` → 200。
  2. 装配测试：两字段都有时顺序固定；都为空时 system prompt 与无字段时逐字节相同；同一内容两次装配逐字节相同。
  3. `pnpm --filter @whispering233/ai-editor-shared test`、`pnpm --filter @whispering233/ai-editor-agent test`、`pnpm --filter @whispering233/ai-editor-server test` 全绿（server 的 `src/cloud/webdav.integration.test.ts` 12 红为已登记 Windows 基线）。
- **回滚**：`git revert <sha>`；新增键读侧缺省，无迁移。
- **参考**：`docs/design/10-data-model.md` §17；`docs/design/20-context.md` §4；`docs/api/10-api-project.md`；`docs/db/40-db-files.md`。

### T06 项目概览页重做
- **目标**：`#/overview` 按单栅格 bento 呈现（故事卡 + 继续写作 + 最近会话 + 一行状态计数），页头常驻；故事卡编辑保存只发变更键；未保存时页内出口先确认。
- **改动范围**：`packages/client/src/pages/Dashboard.tsx`、新增 `packages/client/src/lib/overview.ts`、`packages/client/src/components/overview/*`、相关测试；复用 `lib/writing.ts` 的 `resolveWritingTarget`，不改该文件。
- **依赖**：T05
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 绿；新增纯函数用例覆盖「状态行条目 / 会话截断 / 只发生变更键的 payload」。
  2. 浏览器实测（小说工作区，1280 与 1440 宽）：三列无空格、页头滚动时不动；只改「一句话主线」→ 请求体只含该键；未保存时点「继续写作」先弹确认。
  3. 空书：故事卡可编辑、「继续写作」disabled、底部统计行全 0。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` §项目概览页；`docs/design/10-data-model.md` §17；`docs/research/13-overview-page.md`。
