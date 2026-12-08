# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T06 项目概览页重做
- **目标**：`#/overview` 按单栅格 bento 呈现（故事卡 + 继续写作 + 最近会话 + 一行状态计数），页头常驻；故事卡编辑保存只发变更键；未保存时页内出口先确认。
- **改动范围**：`packages/client/src/pages/Dashboard.tsx`、新增 `packages/client/src/lib/overview.ts`、`packages/client/src/components/overview/*`、相关测试；复用 `lib/writing.ts` 的 `resolveWritingTarget`，不改该文件。
- **依赖**：无（T05 已合入）
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 绿；新增纯函数用例覆盖「状态行条目 / 会话截断 / 只发生变更键的 payload」。
  2. 浏览器实测（小说工作区，1280 与 1440 宽）：三列无空格、页头滚动时不动；只改「一句话主线」→ 请求体只含该键；未保存时点「继续写作」先弹确认。
  3. 空书：故事卡可编辑、「继续写作」disabled、底部统计行全 0。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` §项目概览页；`docs/design/10-data-model.md` §17；`docs/research/13-overview-page.md`。
