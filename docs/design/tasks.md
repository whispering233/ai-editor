# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

### T02 合同文档历史叙述清理与文档守卫
- **目标**：按 `AGENTS.md` 合同文档只收录现行契约的口径，清理 `docs/design`、`docs/api`、`docs/db`、`docs/ui` 的历史实现/版本/批次/任务卡叙述，改写成现行规则或删除（调研实证日期仅留 `docs/research`）；新增零依赖 `docs-ledger.test.ts` 守卫，并把合同文档批次代号守卫从 `comment-ledger.test.ts` 迁入该测试；在 `docs/design/build.md`「度量」登记 500 行硬上限与守卫范围；同步 `AGENTS.md` 守卫登记且保持 200 行（净增 0 行）。
- **改动范围**：`docs/design/**`、`docs/api/**`、`docs/db/**`、`docs/ui/**`（含必要的 `docs/docs-map.md`）、`packages/client/src/docs-ledger.test.ts`（新增）、`packages/client/src/comment-ledger.test.ts`（迁出文档侧批次守卫）、`docs/design/build.md`、`AGENTS.md`；不改功能代码
- **依赖**：无
- **验收**：
  1. 合同文档（`docs/design` / `docs/api` / `docs/db` / `docs/ui`，排除临时 `docs/design/tasks.md`）无 `Q\d+`、`裁决 [A-Za-z]`、任务卡/批次代号、`v0.x` 版本号、正文日期（围栏代码块示例时间戳豁免需列入汇报）；无「此前 / 旧实现 / 原为 / 本批 / 历史遗留」类历史实现叙述；`docs/research` 实证日期保留
  2. `docs-ledger.test.ts` 全绿且自检负样本成立：扫描面 = 全部 `docs/**/*.md` 排除 `docs/design/tasks.md`（全部查 ≤500 行、Markdown 相对链接与标题锚点、命名锚点引用；合同文档另查 `Qn` / 日期 / 版本 / 批次 / 历史残留 / 歧义引用）；原 `comment-ledger.test.ts` 合同文档批次守卫不再重复实现
  3. `pnpm --filter @whispering233/ai-editor-client exec vitest run src/docs-ledger.test.ts src/comment-ledger.test.ts src/design-discipline.test.ts src/styles-ledger.test.ts src/lib/domain-models.test.ts`、`pnpm typecheck`、`pnpm lint` 全绿；`AGENTS.md` 仍为 200 行；全部文档 ≤500 行
- **回滚**：`git revert <sha>`；纯文档与测试，无迁移
- **参考**：`AGENTS.md`「文档即契约」「源码注释零容忍」、`docs/design/build.md`「本地开发」「度量」、`docs/docs-map.md`

### T03 源码可读性重排
- **目标**：把 `api.ts` 为减行数压成单行的导出封装、`FreeDetail.tsx` / `practice-detail-shared.tsx` 挤行的 props / interface / JSX、`relations-view.tsx` 的 248 字符签名与超长 JSX 行恢复为多行可读格式；不改签名、行为、文案、DOM、样式或依赖；源码扫描测试命中的单行字面（`free-pages.test.ts` / `page-wiring-guards.test.ts` 的 `toContain` 片段）保持原行形状。
- **改动范围**：`packages/client/src/lib/api.ts`、`packages/client/src/pages/FreeDetail.tsx`、`packages/client/src/pages/practice-detail-shared.tsx`、`packages/client/src/components/entity/relations-view.tsx`；不改其他文件
- **依赖**：无
- **验收**：
  1. `api.ts` 的导出声明名集合、URL/方法/请求体映射逐字不变，所有导出封装改为多行；`FreePieceSections` 12 props 调用行与 `relations-view.tsx` `FilterSelect` 签名分行；无新增/删除行为，`free-pages.test.ts` / `page-wiring-guards.test.ts` 的源码单行断言仍绿
  2. `pnpm -r build && pnpm typecheck && pnpm lint` 全绿
  3. `pnpm --filter @whispering233/ai-editor-client exec vitest run src/lib/api.test.ts src/pages/free-detail.test.tsx src/pages/practice-detail.test.tsx src/pages/free-pages.test.ts src/pages/page-wiring-guards.test.ts src/components/entity/relations-view.test.ts src/comment-ledger.test.ts src/design-discipline.test.ts` 全绿
- **回滚**：`git revert <sha>`；无迁移
- **参考**：`docs/design/build.md`「质量门」、`docs/ui/DESIGN.md`

### T04 测试可读性重排
- **目标**：把 `api.test.ts` 请求形态表、`chat.test.ts` 超长 `it.each` 与 `domain-models.test.ts` 超长表 case 分行排版为可读结构；不拆文件、不改测试标题/用例数/断言。
- **改动范围**：`packages/client/src/lib/api.test.ts`、`packages/client/src/stores/chat.test.ts`、`packages/client/src/lib/domain-models.test.ts`；不拆文件、不删/改用例
- **依赖**：无
- **验收**：
  1. 三个文件中无超过 300 字符的行（不可避免的长字符串逐条列出）；`git diff` 仅行重排与标点换行，用例标题/数量/断言不变
  2. `pnpm --filter @whispering233/ai-editor-client exec vitest run src/lib/api.test.ts src/stores/chat.test.ts src/lib/domain-models.test.ts` 全绿且测试数不减少
  3. `pnpm --filter @whispering233/ai-editor-client exec vitest run src/comment-ledger.test.ts src/design-discipline.test.ts`、`pnpm --filter @whispering233/ai-editor-client test`、`pnpm typecheck`、`pnpm lint` 全绿
- **回滚**：`git revert <sha>`；无迁移
- **参考**：`docs/design/build.md`「度量」

### T05 CHANGELOG 发布前收口
- **目标**：按 `CHANGELOG.md` 头部口径与「CHANGELOG 只记用户可见变更」决策，修正 `[Unreleased]`：补 `### Highlights`（2–5 条纯文本短句，无 markdown 强调语法），删除工程向的文档清理/可读性整理明细，仅保留用户可见变更（许可证 MPL-2.0 变更；无功能变化）。
- **改动范围**：`CHANGELOG.md`；不改版本号、不改代码
- **依赖**：无
- **验收**：
  1. `CHANGELOG.md` `## [Unreleased]` 下含 `### Highlights`（2–5 条纯文本、无 `**` / 反引号），不含任务卡编号、测试计数、文档清理或代码整理等内部过程明细；保留许可证由 MIT 变更为 MPL-2.0 的用户可见条目
  2. `pnpm --filter @whispering233/ai-editor-shared exec vitest run src/utils/release-notes.test.ts` 全绿
- **回滚**：`git revert <sha>`；纯文档
- **参考**：`CHANGELOG.md` 头部说明、`docs/design/50-desktop.md` §4.2
