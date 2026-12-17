# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

### T01 拆分超长文档并同步引用
- **目标**：4 篇超 500 行文档按语义域拆至每篇 ≤500 行，保留入口文件名与全部命名锚点；全仓文档引用、索引、测试读取路径同步且无悬空。
- **改动范围**：`docs/ui/DESIGN.md`、新增 `docs/ui/DESIGN-layout-components.md` / `docs/ui/DESIGN-pages.md` / `docs/ui/DESIGN-rules.md`；`docs/api/10-api-project.md`、新增 `docs/api/15-api-project-export-import.md`；`docs/api/30-api-entity.md`、新增 `docs/api/35-api-entity-order-hook.md`；`docs/api/tool-calling.md`、新增 `docs/api/tool-calling-auto.md` / `docs/api/tool-calling-proposals-execution.md`；`docs/docs-map.md`、`docs/api/00-api-index.md`、受影响的 `docs/**` 引用与自指、`AGENTS.md`、`README.md`、`packages/client/public/brand-icon.svg`、`packages/client/src/lib/domain-models.test.ts`；不改代码行为。
- **依赖**：无
- **验收**：
  1. `find docs -name '*.md' -print0 | xargs -0 wc -l` 所有文档 ≤500 行；新文件平铺在 `docs/ui` / `docs/api` 顶层；`DESIGN-pages.md` 补齐 `text-analysis-page`、`diagnostics-page` 命名锚点。
  2. 全仓文档引用、§ 编号、命名锚点经独立复核无悬空；`docs/docs-map.md` 与 `docs/api/00-api-index.md` 覆盖全部新文件；`pnpm dlx --package @google/design.md designmd lint docs/ui/DESIGN.md` error=0（warning 基线变化记入汇报）。
  3. `pnpm -r build && pnpm --filter @whispering233/ai-editor-client exec vitest run src/styles-ledger.test.ts src/lib/domain-models.test.ts src/comment-ledger.test.ts` 全绿。
- **回滚**：`git revert <sha>`；纯文档与测试读取路径改动，无数据迁移
- **参考**：`docs/docs-map.md`、`docs/ui/DESIGN.md`、`docs/api/00-api-index.md`

### T02 清除日期与历史决策残留
- **目标**：按既定口径清除 `docs/**` 的日期与历史决策选项残留，合同文档零日期（仅豁免围栏代码块示例时间戳），research 证据日期保留。
- **改动范围**：`docs/**/*.md`（含拆分出的新文件与 docs-map）；不改 `AGENTS.md`、`README.md`、`CHANGELOG.md` 与代码。
- **依赖**：T01
- **验收**：
  1. 合同文档（`docs/design`、`docs/api`、`docs/db`、`docs/ui`）扫描无 `20\d{2}[-/.]\d{1,2}` 与 `20\d{2}年\d{1,2}月`（仅允许围栏代码块中格式示例时间戳，豁免清单随汇报附上；代码块内历史注释日期必须清除）；`docs/research/**` 仅保留调研证据日期。
  2. 全 docs 无 `\bQ\d+\b`、`裁决\s*[A-Za-z]` 与「设计决策记录」章节（保留「冲突裁决 / 裁决框」等业务词及 research 决策依据）；`docs/research/11-inline-completion.md` 的 Q4、`docs/ui/DESIGN.md` 的 Q2 已改写，`docs/design/96-entity-highlight.md` §11 决策记录表已删除。
  3. `pnpm -r build && pnpm --filter @whispering233/ai-editor-client exec vitest run src/comment-ledger.test.ts` 全绿。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/docs-map.md`、`docs/design/96-entity-highlight.md`、`docs/research/11-inline-completion.md`

### T03 API/DB 文档全量语义复核与修正
- **目标**：按 `docs-map.md` 分域全量对照代码/测试/常量复核 `docs/api/**` 与 `docs/db/**` 并修正差异；以代码为真相，不可机检项显式标「未核实」，疑似代码缺陷只登记不改功能。
- **改动范围**：`docs/api/**`、`docs/db/**`；必要时 `docs/docs-map.md` 中与 api/db 相关描述；不改功能代码。
- **依赖**：T01、T02
- **验收**：
  1. 首轮已确认 API/DB 11 条差异全部修正（`100-api-cloud.md` push/pull 请求字段 `file_name`、`150-api-analysis.md` 错误 `fields` 数组、`30-api-entity.md` 空态 `items`、`tool-calling.md` 分族计数补批注 1、`160-api-context.md` families 补 executor/annotation、`50-api-delta.md` 响应补 `value?`、`30-api-entity.md` 删旧 SCHEMA_VERSION 表述、`10-api-project.md` 工作区约束补三个故事字段、覆盖类端点补 `CHAT_BUSY`、`140-api-deduction.md` 补 `roundCount`、`60-api-outline.md` 补 `result_summary`）。
  2. 分域全量复核差异清单逐条关闭（端点/字段/表/错误码/工具清单/常量），清单与复核范围随汇报提交；不可机检项列「未核实」；无功能代码改动。
  3. 独立验证 oracle 复核清单与抽查节点通过（覆盖 T01 新文件，且文档仍 ≤500 行）。
- **回滚**：`git revert <sha>`；纯文档改动
- **参考**：`docs/api/00-api-index.md`、`docs/db/00-db-index.md`、`docs/docs-map.md`

### T04 design/UI/research 文档全量语义复核与修正
- **目标**：全量对照代码/测试/常量复核 `docs/design/**`、`docs/ui/**`、`docs/research/**` 并修正差异；保持拆分后页面契约一致，未核实项显式标记。
- **改动范围**：`docs/design/**`、`docs/ui/**`、`docs/research/**`、`docs/docs-map.md`（对应描述）；不改功能代码。
- **依赖**：T01、T02
- **验收**：
  1. 首轮已确认 design/UI 9 条差异全部修正（`90-inline-completion.md` 灰字色 secondary、`95-annotations.md` 去全部空白、`config.md` 19 个 localStorage key、`inline-suggestion-trigger.ts` 悬空引用、`dashboard-shelf.test.ts` 悬空测试、`settingsPromptsBuiltinSchema` 名称、`build.md` smoke 路径、`97-find-replace.md` 当前命中 32% 底、`50-desktop.md` §8 首次启动表述）。
  2. 分域全量复核差异清单逐条关闭（含文档间矛盾与已删除实现残留）；UI 像素/桌面打包/research 实测与竞品数据等不可机检项列「未核实」；无功能代码改动。
  3. 独立验证 oracle 复核通过；全部文档仍 ≤500 行且引用/锚点无悬空。
- **回滚**：`git revert <sha>`；纯文档改动
- **参考**：`docs/design/00-master-design.md`、`docs/ui/DESIGN.md`、`docs/docs-map.md`

### T05 纯函数与保存态辅助收敛
- **目标**：3 处行为等价重构：`tool-call-summary.ts` 拆 `resolveChangeName` / `summarizeChangeLine`；`cloud/state.ts` 抽 `mergeWebdavPatch` / `normalizeWebdavForStorage`；三处详情的 `saveState` 三元收敛为具名纯函数并补单测。
- **改动范围**：`packages/client/src/lib/tool-call-summary.ts`、`packages/client/src/lib/tool-call-summary.test.ts`（如需）、`packages/server/src/cloud/state.ts`、`packages/server/src/cloud/state.test.ts`（如需）、`packages/client/src/lib/save-status.ts`（可新增）、`packages/client/src/components/ui/save-status.tsx`（如需类型调整）、`packages/client/src/components/character/character-detail.tsx`、`packages/client/src/pages/EntityDetail.tsx`、`packages/client/src/pages/TimelineDetail.tsx`、`packages/client/src/lib/save-status.test.ts`（如需）；不得改 `Dashboard.tsx` 的 `saveState` 三元与 `practice-detail-shared.ts` 的 `unsaved` 表达式。
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm --filter @whispering233/ai-editor-server exec vitest run src/cloud/state.test.ts && pnpm --filter @whispering233/ai-editor-client exec vitest run src/lib/tool-call-summary.test.ts src/lib/save-status.test.ts` 全绿（测试文件名如有调整按实际执行并说明）。
  2. `pnpm typecheck`、`pnpm lint` 全绿；`git diff` 仅限上述文件，无新增注释，无行为变更。
  3. 独立验证 oracle 复核 3 处重构行为等价（保存态映射与 WebDAV 凭据合并规则逐项相同）通过。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md` `save-status`、`docs/design/40-cloud-sync.md` §7

### T06 UI/Store 条件与事件分派收敛
- **目标**：2 处行为等价重构：`stores/chat.ts` 的 `onEvent` 拆事件分派表并收敛 `isCurrentStream` 守卫；`Outline.tsx` 的 5 层 JSX 条件链拆具名子组件/早退。
- **改动范围**：`packages/client/src/stores/chat.ts`、`packages/client/src/pages/Outline.tsx` 及必要对应测试；不改其他页面。
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm --filter @whispering233/ai-editor-client exec vitest run src/stores/chat.test.ts src/pages/outline.test.tsx src/pages/page-wiring-guards.test.ts src/components/character/character-detail-wiring.test.ts` 全绿。
  2. `pnpm typecheck`、`pnpm lint` 全绿；`git diff` 仅限上述文件，无新增注释。
  3. 独立验证 oracle 复核行为等价（SSE 事件与流身份守卫、停止生成语义、大纲空态/加载/错误/筛选空态分支逐项相同）通过。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-agent-loop.md` §5–§6、`docs/ui/DESIGN.md` `outline-page`

### T07 许可证迁移为 MPL-2.0
- **目标**：仓库许可证迁移为 MPL-2.0（SPDX `MPL-2.0`），发布包随附许可证文本；不改历史 CHANGELOG、版本号、发布脚本与桌面安装器。
- **改动范围**：根 `LICENSE`；根与 `packages/{agent,client,db,desktop,server,shared,tools}/package.json` 的 `license` 字段；`packages/{shared,db,tools,agent,server}/LICENSE`；`README.md` License 段。
- **依赖**：T01（README 串行）
- **验收**：
  1. 根 `LICENSE` 为官方 MPL-2.0 全文；8 个 `package.json` 的 `license` 均为 `"MPL-2.0"`；`README.md` License 段为 `[MPL-2.0](LICENSE) © 2026 whispering233`；5 个发布包 `LICENSE` 与根逐字节一致。
  2. 对 5 个发布包执行 pack 到临时目录，逐一核对 tarball 内 `package/LICENSE` 存在且内容与根一致（若环境受限按实测记录，不编造）。
  3. 独立验证 oracle 复核：除历史 CHANGELOG 与第三方依赖说明外无 MIT 残留；未改动发布脚本、版本号、桌面安装器。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「正式发布链路」
