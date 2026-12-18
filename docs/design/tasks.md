# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

### T01 API 文档语义纠错
- **目标**：`docs/api` 已核实的事实错误与契约漂移清零，文档与现行代码/测试一致；不改行为代码。
- **改动范围**：`docs/api/00-api-index.md`、`docs/api/10-api-project.md`、`docs/api/70-api-trash.md`、`docs/api/80-api-chat.md`、`docs/api/100-api-cloud.md`、`docs/api/140-api-deduction.md`、`docs/api/api-public.md`、`docs/api/tool-calling.md`、`docs/api/tool-calling-auto.md`、`docs/api/tool-calling-proposals-execution.md`；不改其它文件。
- **依赖**：无
- **验收**：
  1. 十处修正逐条落地：`00-api-index` 标题括号 typo；`10-api-project` 返回体字段注释改 `schemaVersion`；`70-api-trash` 单节点 purge 补正文/历史快照/批注清理；`80-api-chat` 的 `focus_entity_type` 标为客户端展示、提案清空改为项目级内存仓全量清空、`?leaf=` 仅非活动分支省略 `contextUsage`；`100-api-cloud` 的 MOVE 步骤写明同名同大小跳过 + 409/412 删除重试、自动推送停用改为仅定时排程停止（手动备份/关闭项目仍触发）；`140-api-deduction` `promoted` 注明幂等命中只返回 target；`api-public` id 前缀表补 `ps-`/`pf-`/`dd-`/`dc-`/`dr-`/`df-`/`ann-`；`tool-calling` coerce 示例 string `null` → `"null"`；`tool-calling-auto` `search_entities` 补 event/timepoint 按 `sort_order`、人物摘要仅 description/motivation 截断；`tool-calling-proposals-execution` 返回形状改 `{ proposal_id, summary }`、不可变字段补 `priority`。
  2. `pnpm --filter @whispering233/ai-editor-client exec vitest run src/docs-ledger.test.ts src/comment-ledger.test.ts` 全绿；全部文档 ≤500 行；`git diff --name-only` 仅限上述 10 个文件。
  3. 合同文档继续无历史叙述/日期/版本号/任务代号（docs-ledger 已检查）。
- **回滚**：`git revert <sha>`；纯文档，无迁移
- **参考**：`docs/docs-map.md`、`docs/api/00-api-index.md`、`docs/api/80-api-chat.md`、`docs/api/100-api-cloud.md`、`docs/api/tool-calling.md`

### T02 Design 文档语义纠错
- **目标**：`docs/design` 已核实的事实与契约矛盾清零，与现行代码/测试一致；不改行为代码。
- **改动范围**：`docs/design/10-data-model.md`、`docs/design/architecture.md`、`docs/design/20-context.md`、`docs/design/30-agent-loop.md`、`docs/design/40-cloud-sync.md`、`docs/design/60-practice.md`、`docs/design/95-annotations.md`、`docs/design/110-docx-export.md`；不改其它文件。
- **依赖**：无
- **验收**：
  1. 八处修正逐条落地：`10-data-model` 删除 `backup.ts` 不 import middleware/cloud 的误述；`architecture` `purpose` 取值补 `completion`；`20-context` 工具家族改与 `constants/tool.ts` 九族一致并补 `ANNOTATION_TOOLS`；`30-agent-loop` 提案作废改为项目级内存仓全量清空（非按会话）；`40-cloud-sync` 与 T01 同口径写明频率关闭只停定时排程（手动备份成功/关闭项目仍触发）；`60-practice` 写明练习工作区七个练习专属工具 + 两个通用工具（`web_search` / `fetch_content`）；`95-annotations`「审稿中…」改为抽屉底部「审这一章」按钮 loading 文案；`110-docx-export` `NovelTxtBlock` 组装与 `firstOfVolume` 归 shared `buildNovelDocxBlocks`，§8 清单补该函数。
  2. `pnpm --filter @whispering233/ai-editor-client exec vitest run src/docs-ledger.test.ts src/comment-ledger.test.ts` 全绿；全部文档 ≤500 行；`git diff --name-only` 仅限上述 8 个文件。
  3. 合同文档继续无历史叙述/日期/版本号/任务代号。
- **回滚**：`git revert <sha>`；纯文档，无迁移
- **参考**：`docs/docs-map.md`、`docs/design/architecture.md`、`docs/design/20-context.md`、`docs/design/100-epub-export.md`（EPUB 先例）

### T03 UI / Research / 引用盲区纠错
- **目标**：`docs/ui` 契约、`docs/research` 事实偏差与 `AGENTS.md` / `index.html` 失效测试名引用清零；不改行为代码。
- **改动范围**：`docs/ui/DESIGN-pages.md`、`docs/ui/DESIGN-layout-components.md`、`docs/research/10-novel-analysis.md`、`docs/research/11-inline-completion.md`、`docs/research/13-overview-page.md`、`docs/research/20-ui-scale.md`、`AGENTS.md`（仅替换失效测试名）、`packages/client/index.html`（仅注释文字）；不改其它文件。
- **依赖**：无
- **验收**：
  1. UI/Research 校正：`context-inspector` 刷新按钮位置与形态/摘要行/轮行与现行组件一致；`book-delete-dialog` 改「两行后果」；`export-book-dialog` 补章区间控件与「项目规则/提示词（若有）」caption；`command-palette` 改单一错误条；`cloud-backup-panel` 自动推送说明与 T01/T02 同口径；research 20 去掉不存在的 `test-project/*.mjs` 引用并注明原脚本未入库；research 11 头部状态改已测 B 臂、C 臂预算归属 24 次为总预算、中位数改 14.0s/160；research 13 `storyConcept` 上限按现行 5000 并保留原 1000 字历史理由；research 10 字体串与自建三表 246 条按现行事实注明（保留实证日期与过程记录）。
  2. 引用修复：`AGENTS.md` 三处测试名改为现存测试（`lib/small-units.test.ts`、`domain-models.test.ts`、`components/settings/settings-snapshot-wiring.test.ts`），`AGENTS.md` 仍 ≤200 行；`packages/client/index.html` 注释同步为 `lib/small-units.test.ts` 且不改脚本行为；`DESIGN-layout-components.md` ≤500 行。
  3. `pnpm --filter @whispering233/ai-editor-client exec vitest run src/docs-ledger.test.ts src/comment-ledger.test.ts src/lib/small-units.test.ts src/design-discipline.test.ts` 全绿；`git diff --name-only` 仅限上述 8 个文件。
- **回滚**：`git revert <sha>`；纯文档/注释，无迁移
- **参考**：`docs/ui/DESIGN-pages.md`、`docs/ui/DESIGN-layout-components.md`、`docs/research/11-inline-completion.md`、`docs/research/20-ui-scale.md`

### T04 拆分两处 4 层嵌套三元
- **目标**：`delta-create-form.tsx`「目标」分支链与 `auto-backup-panel.tsx`「历史备份」分支链不再有 ≥4 层嵌套三元，改为模块级具名 helper / 纯返回 JSX 的 render 函数，行为/DOM/aria/事件/样式/文案零变化。
- **改动范围**：`packages/client/src/components/delta/delta-create-form.tsx`、`packages/client/src/components/settings/auto-backup-panel.tsx`；不改其它文件（含测试）。
- **依赖**：无
- **验收**：
  1. 两文件内不再存在 ≥4 层嵌套 ConditionalExpression（AST 扫描）；拆分采用模块级具名组件或 `renderX(...)` 纯 JSX 函数，禁止在父组件体内定义子组件再以 `<Inner/>` 渲染（避免 `autoFocus` 输入重挂载）；`frequencyValue` 的 2 层三元不纳入。
  2. `pnpm --filter @whispering233/ai-editor-client test` 全绿（含 `comment-ledger` / `design-discipline`）；`pnpm typecheck`、`pnpm lint`、`pnpm -r build` 全绿。
  3. `git diff --name-only` 仅限上述 2 个文件；无新增注释，无行为/文案/DOM 差异。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN-rules.md`、`docs/design/build.md`「质量门」

### T05 Dashboard 子块抽取
- **目标**：`Dashboard` 主组件体（当前 953 行）在同文件内抽 ≥2 个模块级具名子组件/渲染函数，主函数体减少 ≥150 行；行为/DOM/样式/文案/顺序零变化。
- **改动范围**：`packages/client/src/pages/Dashboard.tsx`；不改其它文件（含测试）。
- **依赖**：无
- **验收**：
  1. 同文件新增 ≥2 个模块级具名子组件/渲染函数（禁止父组件内定义组件身份导致重挂载），`Dashboard` 函数体行数比改动前减少 ≥150 行；`handleExportBook` 的 5 路三元与函数签名逐字保持（`page-wiring-guards.test.ts` 正则断言）。
  2. 以下源码扫描断言不改且全绿：`dashboard-overview.test.ts`、`dashboard-partitions.test.ts`、`page-wiring-guards.test.ts`（含 `loadOutline({ withMetadata: true })` 3 次、`partitionWorkspaces(` 1 次、`renderCreateBookForm(` 3 次、`<Typography.Title level={5}>` 2 次、字符串距离上限与 `<li key={book.path}>…<div` 等）；`pnpm --filter @whispering233/ai-editor-client test`、`pnpm typecheck`、`pnpm lint`、`pnpm -r build` 全绿。
  3. `git diff --name-only` 仅 `Dashboard.tsx`；无新增注释；`pnpm -r build` 后整页重载核对书架/概览页 DOM 与像素无差异。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN-pages.md`「项目概览页 / 根首页」、`docs/design/build.md`「质量门」

### T06 Outline 子块抽取
- **目标**：`OutlineRail` 主函数体（当前 904 行）在同文件内抽 ≥2 个模块级具名子组件/渲染函数，主函数体减少 ≥150 行；行为/DOM/样式/文案/顺序零变化。
- **改动范围**：`packages/client/src/pages/Outline.tsx`；不改其它文件（含测试）。
- **依赖**：无
- **验收**：
  1. 同文件新增 ≥2 个模块级具名子组件/渲染函数；`OutlineRail` 函数体行数比改动前减少 ≥150 行；保留 `renderNodes(visibleNodes, 0)`、`const isCollapsed = !filterActive && collapsed.has(node.id);`、`hasChildren && filterActive` 逐字断言，`function handleDragStart` / `function handleRootDragOver` 保持签名与 2 空格缩进，`numberOutline(` 全文 1 次、含 `draggable:` 行 1 行且含 `!filterActive`、全文无 `localStorage` 且 filter 相关行不出现 `location|navigate|hash`。
  2. `pnpm --filter @whispering233/ai-editor-client test`（含 `outline.test.tsx`、`page-wiring-guards.test.ts`、`comment-ledger`、`design-discipline`）、`pnpm typecheck`、`pnpm lint`、`pnpm -r build` 全绿。
  3. `git diff --name-only` 仅 `Outline.tsx`；无新增注释；`pnpm -r build` 后整页重载核对大纲页（含空态/有节点）DOM 与像素无差异。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN-layout-components.md`「outline-page」、`docs/design/build.md`「质量门」
