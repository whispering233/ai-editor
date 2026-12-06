# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T06 命令面板
- **目标**：小说工作区里 `Cmd/Ctrl+K` 打开跨域面板——结构命中即时、正文 / 实体防抖补、↑↓ 选择 + Enter 跳转、跳转先过离开守卫；练习工作区不注册。
- **改动范围**：`packages/client/src/components/search/command-palette.tsx`（新）、`packages/client/src/lib/command-palette.ts`（新）、`packages/client/src/lib/shortcuts.ts`、`packages/client/src/lib/api.ts`、`packages/client/src/components/AppShell.tsx`、`packages/client/src/lib/command-palette.test.ts`（新）、`packages/client/src/components/search/command-palette.test.tsx`（新）。
- **依赖**：T05
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；纯函数用例覆盖：`Ctrl/Cmd+K` 命中、Alt 组合不命中、可编辑区不命中；三组合并 / 每组 8 条截断 / 空查询不出结果。
  2. presenter SSR 断言：三组标题、空态引导、单组错误态、「共 N 条」披露。
  3. 浏览器实测：`Cmd/Ctrl+K` 打开；输入章名即时出结构命中；输入正文词出片段；↑↓ + Enter 跳到章；脏表单时跳转先弹确认（取消后仍在面板）；编辑器内按 `Cmd/Ctrl+K` 不打开面板；练习工作区按快捷键无反应。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` `command-palette`、`docs/api/170-api-search.md`、`AGENTS.md`「搜索」条。
