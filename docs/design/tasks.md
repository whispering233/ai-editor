# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T05 只读检索端点
- **目标**：`GET /api/v1/search` 按 `docs/api/170-api-search.md` 返回「章正文命中 + 实体名称命中」两组；只读、无副作用、可重放。
- **改动范围**：`packages/shared/src/constants/search.ts`（新）、`packages/shared/src/constants/index.ts`、`packages/shared/src/types/api.ts`、`packages/server/src/search.ts`（新，实体合并分档纯函数）、`packages/server/src/routes/search.ts`（新）、`packages/server/src/mounts.ts`、`packages/server/src/search.test.ts`（新）、`packages/server/src/routes/search.test.ts`（新）；不改客户端。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-server exec vitest run src/search.test.ts src/routes/search.test.ts` 全绿；`pnpm typecheck` 全绿。
  2. 路由用例覆盖：空 `q` / 纯空白 / 超长 `q` / `limit=0` / `limit=21` → 400；无项目 → 409；练习工作区 → 400 `KIND_MISMATCH`；正文命中含 `chapterId/chapterNumber/snippet` 且软删章不出现；实体跨类型命中、软删不出现、大小写混合时仍按「精确 > 前缀 > 包含」排序、`limit` 截断且 `total/truncated` 正确。
  3. 常量关系断言：`SEARCH_LIMIT_MAX <= MAX_MANUSCRIPT_SEARCH_HITS`（server 测试内 import 两侧）。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/api/170-api-search.md`、`docs/api/api-public.md`、`AGENTS.md`「搜索」条。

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
