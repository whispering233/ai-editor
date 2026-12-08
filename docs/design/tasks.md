# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 批注类型的数据层（kind + 迁移 018）
- **目标**：`kind` 进 shared 常量与 `annotation_records`；旧行 = `general`，坏值读出时回落 `general` 不 500；`SCHEMA_VERSION` 18 与全部版本断言同步。
- **改动范围**：`packages/shared/src/constants/annotation.ts`、新增 `packages/db/src/migrations/018_annotation_kind.ts` 与测试、`packages/db/src/migrations/index.ts`、`packages/db/src/schema.ts`、`packages/db/src/tables.ts`、`packages/db/src/queries/annotation.ts` 与测试、`packages/db/src/migrations/017_annotations.test.ts`、`packages/db/src/schema.test.ts`、`packages/db/src/queries/migration.test.ts`、`packages/db/src/migrations/{002_event_timeline,003_timepoint,007_character_ability_panel,009_decompose,010_decompose_concurrency,012_practice,013_author_practice,014_writing_stats,015_document_snapshots,016_deduction}.test.ts`、`docs/db/10-db-novel.md`。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-db test` 全绿；018 测试覆盖 v17→v18（`kind` 是**末列**、旧行回填 `general`、重跑幂等）以及 fresh 与 migrated 结构逐项相等。
  2. `pnpm -r build` + `pnpm typecheck` 全绿；`insertAnnotation` 省略 `kind` → `general`；`rowToAnnotation` 遇未知 `kind` → `general`（有用例）。
  3. `docs/db/10-db-novel.md` 有 `kind` 行且注明「无 CHECK」；仓内与 `SCHEMA_VERSION` / 完整链 `applied` 相关的断言全部为 18（自定义迁移夹具 `version: 17` 不动）。
- **回滚**：`git revert <sha>`；**已迁移的库不能回退到 v17**（旧程序 `SchemaVersionError`），需用迁移前快照 `data.db.v17.*.bak`。
- **参考**：`docs/design/95-annotations.md` §2.1、`docs/db/10-db-novel.md`「annotation_records」。

### T02 提交工具与提示词（kind 必填）
- **目标**：`submit_annotations` 的每条必填 `kind`（4 类），注入段给出中文类型目录；`general` 被 schema 拒。
- **改动范围**：`packages/tools/src/schemas/annotation.ts`、`packages/tools/src/annotation/submit.ts`、`packages/tools/src/annotation/submit.test.ts`、`packages/tools/src/index.test.ts`、`packages/server/src/chat-context.ts`、`packages/server/src/chat-context.test.ts`。
- **依赖**：T01
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-tools test` 全绿；所有「应通过」夹具带 `kind`，新增 `kind: "general"` 被拒用例。
  2. `pnpm --filter @whispering233/ai-editor-server exec vitest run src/chat-context.test.ts` 全绿；`annotationReviewText` 含 4 类中文目录与「`general` 不可选」。
  3. `tools/src/index.test.ts` 的描述数字断言仍绿（描述用「四类」，不引入额外数字）。
- **回滚**：`git revert <sha>`。
- **参考**：`docs/design/95-annotations.md` §3.2–§3.3、`docs/api/tool-calling.md`。

### T03 API 与客户端类型（GET 返回 kind）
- **目标**：`GET /annotation` 的 item 带 `kind`；客户端 `AnnotationItem` 同形，旧行 `general` 原样返回。
- **改动范围**：`packages/shared/src/types/api.ts`、`packages/server/src/routes/annotation.ts`、`packages/server/src/routes/annotation.test.ts`、`packages/client/src/lib/api.ts`。
- **依赖**：T01
- **验收**：
  1. `pnpm -r build` + `pnpm typecheck` 全绿；`pnpm --filter @whispering233/ai-editor-server exec vitest run src/routes/annotation.test.ts` 全绿，响应 item 含 `kind`。
  2. `okParsed(annotationListResSchema)` 不因缺 `kind` 500；`general` 原样返回（有用例）。
- **回滚**：`git revert <sha>`。
- **参考**：`docs/api/190-api-annotations.md`。

### T04 抽屉类型 chip + 本地筛选
- **目标**：抽屉行显示类型 chip；列表上方按 4 类筛选（计数、组件态、不持久化），`general` 只在「全部」；选中行被筛选挡住时自动回「全部」；筛选空态用专用文案。
- **改动范围**：`packages/client/src/lib/annotation-review.ts`、`packages/client/src/lib/annotation-review.test.ts`、`packages/client/src/components/manuscript/annotation-drawer.tsx`、`packages/client/src/components/manuscript/annotation-drawer.test.ts`。
- **依赖**：T03
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；筛选纯函数真值表（全部 / 4 类 / `general` 只在全部 / 空结果）；drawer 测试工厂补 `kind`，断言 chip 文案、筛选行 5 项 + 计数、筛选空态、选中行在筛选外时回「全部」。
  2. 浏览器像素核对：测试库插 5 条（4 类 + `general`）→ 打开抽屉 → 切类型，行数与计数变化、`general` 只在全部出现（subagent 执行，限 1 本书 / 1 章；核对后清理这 5 行）。
  3. 计数 = 该类型全部状态的行数；「全部」= 总行数（与筛选后可见行数一致）。
- **回滚**：`git revert <sha>`。
- **参考**：`docs/design/95-annotations.md` §5、`docs/ui/DESIGN.md` `writing-page` 批注段。
