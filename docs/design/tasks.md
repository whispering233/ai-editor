# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T05 docx 导出入口
- **目标**：导出框可导出 Word，文件名与 MIME 正确；练习工作区不多出选项。
- **改动范围**：`packages/client/src/components/shelf/export-book-dialog.tsx`（+test）、`packages/client/src/pages/Dashboard.tsx`（+`dashboard-shelf.test.ts`）、`packages/client/src/lib/api.ts`；不改服务端与 shared。
- **依赖**：无。
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；更新既有「四项 / 四种产物」断言为五项，并新增 docx 选项 / URL / toast / 练习收窄断言。
  2. 浏览器（先 `pnpm -r build`，整页重载）：小说导出框 5 项，选 Word 下载 `.docx`，响应 MIME 为 `application/vnd.openxmlformats-officedocument.wordprocessingml.document`，文件魔数 `PK`；练习工作区仅 1 项。
  3. `lib/api.ts` 不复用 `ARCHIVE_CONTENT_TYPE`（zip / octet-stream），docx 走独立 MIME 白名单。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` `export-book-dialog`、`docs/api/10-api-project.md` docx 节、`docs/design/110-docx-export.md` §7–§8。
