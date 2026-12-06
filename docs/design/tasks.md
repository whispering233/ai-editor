# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T11 EPUB 条目组装（shared 纯函数）
- **目标**：给定书名 / 编号 / 大纲 / 章节正文，产出完整 EPUB 3 条目序列（含 `mimetype` 首项与 `store` 标记），不依赖 fflate、可在 shared 单测。
- **改动范围**：`packages/shared/src/utils/epub-export.ts`（新）、`packages/shared/src/utils/epub-export.test.ts`（新）、`packages/shared/src/utils/index.ts`。
- **依赖**：无
- **验收**：
  1. 单测覆盖 `docs/design/100-epub-export.md` §8 的 shared 条目：`epubModifiedStamp` 秒级 / 正则、XML 转义 + 非法控制字符剔除、`\r\n` 归一、全空白行不产 `<p>`、空章 / 空卷 / 直挂章、manifest 与 spine 对齐、TOC 嵌套、`mimetype` 首项且 `store: true`、不写 `dc:creator`、`dc:language` / `xml:lang` 跟项目语言。
  2. `pnpm --filter @whispering233/ai-editor-shared test` 与 `pnpm typecheck` 全绿。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/100-epub-export.md` §2–§6、§8。

### T12 EPUB 导出端点
- **目标**：`GET /api/v1/project/export-novel-epub` 返回可被阅读器接受的 EPUB 3（`mimetype` 为第一项且 stored），小说专属、无可见章 400、只读。
- **改动范围**：`packages/server/src/routes/project.ts`、`packages/server/src/routes/export-novel-epub.test.ts`（新）、`packages/server/src/middleware/kind.ts`（头注释「三处」→「四处」）。
- **依赖**：T11
- **验收**：
  1. 解压断言条目集与顺序、`mimetype` 内容且 local header 压缩方法 = 0、章文件序号连续；无项目 409 / 练习工作区 400 `KIND_MISMATCH` / 无可见章 400 `VALIDATION_ERROR`；导出前后项目文件内容不变。
  2. `pnpm --filter @whispering233/ai-editor-server exec vitest run src/routes/export-novel-epub.test.ts` 与 `pnpm typecheck` 全绿。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/api/10-api-project.md`「GET /api/v1/project/export-novel-epub」、设计 §2 / §7 / §8。

### T13 导出框第 4 项（EPUB）
- **目标**：小说工作区导出框出现「电子书（EPUB）」，练习工作区仍只有项目包；选中导出走新端点、文件名与 toast 正确。
- **改动范围**：`packages/client/src/lib/api.ts`、`packages/client/src/components/shelf/export-book-dialog.tsx`、`packages/client/src/components/shelf/export-book-dialog.test.tsx`、`packages/client/src/pages/Dashboard.tsx`、`packages/client/src/pages/dashboard-shelf.test.ts`。
- **依赖**：T12
- **验收**：
  1. `export-book-dialog.test.tsx` 与 `dashboard-shelf.test.ts` 更新后全绿（novel 四项 / practice 一项、toast 四种、`exportNovelEpubZip` 接线）；`pnpm typecheck`、`pnpm lint`、client 全量测试全绿。
  2. 浏览器实测（`ui-verifier`）：小说书导出框 4 项 + EPUB caption；点导出触发 `GET /project/export-novel-epub` 且响应 `application/epub+zip`、body 以 `PK` 开头；练习书导出框只有 1 项。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` `export-book-dialog`、`docs/design/100-epub-export.md` §7–§8。
