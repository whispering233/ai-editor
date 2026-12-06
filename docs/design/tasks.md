# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T14 章文本端点（阅读页数据面）
- **目标**：`GET /api/v1/manuscript/:chapterNodeId/text` 返回 `{ chapterNodeId, text, charCount }`，语义与 `GET /manuscript/:id` 一致（软删 404 / 非章 400 / 仅小说）；空章是 200 + `text === ""`，不是 404。
- **改动范围**：`packages/shared/src/types/api.ts`（`manuscriptTextResSchema`）、`packages/server/src/routes/manuscript.ts`、`packages/server/src/routes/manuscript.test.ts`。
- **依赖**：无
- **验收**：
  1. 新增用例：有正文 → `text` 与 `content_text` 一致、`charCount === text.length`；从未写过 → 200 + 空串 + 0；软删章 / 不存在 → 404 `OUTLINE_NODE_NOT_FOUND`；场景节点 → 400 `VALIDATION_ERROR`；练习工作区 → 400 `KIND_MISMATCH`；无项目 → 409；导出前后 `data.db` 内容不变（只读）。
  2. `pnpm --filter @whispering233/ai-editor-server exec vitest run src/routes/manuscript.test.ts` 与 `pnpm typecheck` 全绿。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/api/110-api-manuscript.md`「GET /api/v1/manuscript/:chapterNodeId/text」。

### T15 阅读页（路由 / 目录 / 正文）
- **目标**：小说工作区一级导航出现「阅读」（写作之后），`#/reading[/:chapterId]` 显示目录 rail + 单章正文；上一/下一章与「写这一章」可用；空章、404、无可见章三种状态文案正确；练习工作区被守卫挡回。
- **改动范围**：`packages/client/src/pages/Reading.tsx`（新）、`packages/client/src/lib/reading.ts`（新，段落/展示纯函数）、`packages/client/src/lib/api.ts`（`getManuscriptText`）、`packages/client/src/hooks/use-route.ts`、`packages/client/src/lib/document-title.ts`、`packages/client/src/main.tsx`、`packages/client/src/components/nav/nav-items.tsx`、`packages/client/src/components/nav/nav-items.test.ts`、`packages/client/src/lib/document-title.test.ts`、`packages/client/src/lib/reading.test.ts`（新）。
- **依赖**：T14
- **验收**：
  1. 路由/标题用例：`KNOWN_ROUTE_SEGMENTS` 含 `reading`、`PAGE_LABELS` 含「阅读」、导航项数组与十四项断言更新；`pnpm typecheck` / `pnpm lint` / client 全量测试全绿。
  2. SSR / 纯函数断言：段落切分（`\r\n` 归一、纯空白行丢弃）、上一/下一章（首/末章为 null）、空章文案 vs 404 错误条（不混用）、无可见章空态。
  3. 浏览器实测：导航进阅读页、目录换章、上一/下一章、写这一章跳写作页、窄屏两级互斥；`#/reading` 桌面 replace 到首章（后退不打转）。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` `reading-page`、`docs/api/110-api-manuscript.md`。

### T16 阅读列排版（复用写作面偏好）
- **目标**：阅读列按写作面偏好渲染字体 / 字号 / 行高 / 纸张 / 纹理；补 `.reading-surface` 规则后变量真正生效（不是白底默认字体）；不新增偏好 key。
- **改动范围**：`packages/client/src/components/blocknote/blocknote.css`（`.reading-surface` 规则）、`packages/client/src/pages/Reading.tsx`（挂 `style` / `data-writing-paper`）、`packages/client/src/pages/reading.test.tsx`（新，SSR 断言 class/属性）、`packages/client/src/components/blocknote/styles-ledger.test.ts`（若断言 CSS 变量消费者清单，同步）。
- **依赖**：T15
- **验收**：
  1. 单测：阅读列挂 `toWritingCssVars` 结果 + `data-writing-paper`；`.reading-surface` 规则消费 `--writing-font` / `--writing-font-size` / `--writing-line-height` / `--paper-bg`（源码级断言，风格同 `styles-ledger`）；`pnpm typecheck`/`lint`/client 测试全绿。
  2. 浏览器像素核对：改写作面字号 / 纸张后进阅读页，阅读列字号与背景随之变化（整页重载 + 计算样式断言）；深色主题下纸张与文字可读。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` `reading-page`（排版复用段）、`docs/design/config.md`（`ai-editor:writing`）。
