# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

### T01 文档事实错误与引用修复
- **目标**：修复合同文档与调研文档中已核实的结构事实错误与悬空/歧义引用：`50-desktop.md` §4.1 表格恢复三列且「应用时机」实测理由只保留一份并与桌面源码一致；`20-context.md` `2.1`、`50-desktop.md` `5.1` 标题层级修正；`§14.7` 改指同文档 §4「锚点仅章」、跨文件 `§15 不变式 5` 显式写明 `10-data-model.md`、`DESIGN-layout-components.md` 两处 Rejected 行名对齐（`画布一键「重新布局」` / `画布框选 / 多选 / 对齐吸附 / 边重连`）、15 处无文件名「设计文档 §X」与过期 research 指向全部改为可解析或显式路径引用。
- **改动范围**：`docs/design/50-desktop.md`、`docs/design/20-context.md`、`docs/design/10-data-model.md`、`docs/design/70-deduction.md`、`docs/ui/DESIGN-layout-components.md`、`docs/ui/DESIGN-pages.md`、`docs/ui/DESIGN.md`、`docs/api/150-api-analysis.md`、`docs/api/15-api-project-export-import.md`、`docs/api/160-api-context.md`、`docs/api/180-api-diagnostics.md`、`docs/research/10-novel-analysis.md`、`docs/research/12-writing-companion.md`；不改代码与运行行为
- **依赖**：无
- **验收**：
  1. `docs/design/50-desktop.md` §4.1 所有表格行均 3 列，重复的「应用时机」实测理由合并为与 `packages/desktop/src/main.ts` / `zoom.ts` 一致的单一表述；`20-context.md` 的 `2.1` 与 `50-desktop.md` 的 `5.1` 为 `###` 标题
  2. 除临时任务卡文件 `docs/design/tasks.md` 外，`docs/` 无「§14.7」「§15 不变式 5」、无「设计文档 §X」「设计 §X」歧义引用；`docs/ui/DESIGN-layout-components.md` 对 `DESIGN-rules.md §Rejected` 的两个行名与表内标题逐字一致；`docs/research/12-writing-companion.md` 的块 JSON 指向 `docs/design/95-annotations.md` §3.1；全部文档 ≤500 行
  3. `pnpm --filter @whispering233/ai-editor-client exec vitest run src/comment-ledger.test.ts src/design-discipline.test.ts src/styles-ledger.test.ts src/lib/domain-models.test.ts` 全绿
- **回滚**：`git revert <sha>`；纯文档
- **参考**：`docs/docs-map.md`、`docs/ui/DESIGN-layout-components.md`、`docs/design/50-desktop.md`

### T02 合同文档历史叙述清理与文档守卫
- **目标**：按 `AGENTS.md` 合同文档只收录现行契约的口径，清理 `docs/design`、`docs/api`、`docs/db`、`docs/ui` 的历史实现/版本/批次/任务卡叙述，改写成现行规则或删除（调研实证日期仅留 `docs/research`）；新增零依赖 `docs-ledger.test.ts` 守卫，并把合同文档批次代号守卫从 `comment-ledger.test.ts` 迁入该测试；在 `docs/design/build.md`「度量」登记 500 行硬上限与守卫范围；同步 `AGENTS.md` 守卫登记且保持 200 行（净增 0 行）。
- **改动范围**：`docs/design/**`、`docs/api/**`、`docs/db/**`、`docs/ui/**`（含必要的 `docs/docs-map.md`）、`packages/client/src/docs-ledger.test.ts`（新增）、`packages/client/src/comment-ledger.test.ts`（迁出文档侧批次守卫）、`docs/design/build.md`、`AGENTS.md`；不改功能代码
- **依赖**：T01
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
