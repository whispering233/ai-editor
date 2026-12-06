# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T13 导出框第 4 项（EPUB）
- **目标**：小说工作区导出框出现「电子书（EPUB）」，练习工作区仍只有项目包；选中导出走新端点、文件名与 toast 正确。
- **改动范围**：`packages/client/src/lib/api.ts`、`packages/client/src/components/shelf/export-book-dialog.tsx`、`packages/client/src/components/shelf/export-book-dialog.test.tsx`、`packages/client/src/pages/Dashboard.tsx`、`packages/client/src/pages/dashboard-shelf.test.ts`。
- **依赖**：T12
- **验收**：
  1. `export-book-dialog.test.tsx` 与 `dashboard-shelf.test.ts` 更新后全绿（novel 四项 / practice 一项、toast 四种、`exportNovelEpubZip` 接线）；`pnpm typecheck`、`pnpm lint`、client 全量测试全绿。
  2. 浏览器实测（`ui-verifier`）：小说书导出框 4 项 + EPUB caption；点导出触发 `GET /project/export-novel-epub` 且响应 `application/epub+zip`、body 以 `PK` 开头；练习书导出框只有 1 项。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` `export-book-dialog`、`docs/design/100-epub-export.md` §7–§8。
