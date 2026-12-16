# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

**每卡完成判据（通用）**：本卡有独立 commit（`git log` 可查）+ `git status` 干净 + 汇报附 commit hash 与原始命令输出；无 commit 不许报 PASS。

### T14 client 测试剩余收敛（小文件合并 / 表化 / 镜像去重）
- **目标**：T08 之后 client 测试仍存在：未并的 ≤100 行小文件（G1–G13：lib 小单元、pages author-intro + works 镜像、wiring 小文件并入大文件等）、重复的 `button*Tag` / `renderToString` 内联封装、单断言 `it` 簇（重点 `lib/domain-models.test.ts`、`lib/pure-helpers.test.ts`、`lib/hook-panel.test.ts`、`lib/outline-canvas-layout.test.ts`、`lib/timeline.test.ts`、`hooks/hooks-behavior.test.ts`、`pages/page-wiring-guards.test.ts`、`ui-primitives.test.tsx`、`stores/chat.test.ts` 等）、`free-pages` / `practice-pages` 对 shared 的逐字重复与 `author-intro` / `works` 镜像重复、`lib/api.test.ts` 导出族重复错误用例。做法：同规则合并小文件（同目录、被合并源文件 ≤100 行、无 `vi.mock` / 顶层 `stubGlobal` / 顺序依赖；源扫描 wiring 规则逐条保留）；内联 helper 改消费 `test-fixtures.tsx` 现有导出（**不改 160 行上限、不新建共享夹具文件**）；单断言簇改带标题 `it.each` 表（每例保留输入与期望）；镜像页重复断言并留一份 + 差异；目标净减 ≥450 行（预计 500–700）。
- **改动范围**：`packages/client/src/**/*.test.ts(x)`（含合并后的桶文件；`test-fixtures.tsx` 仅限不超 160 行的等价小改；不新建目录）
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-client test` 绿；`numPendingTests` 不增；无新增 `.only` / `.skip` / `it.todo`；`numTotalTests` 差值 = 覆盖矩阵标注的合并 / 删除用例数
  2. 计量面 `git diff --numstat` 删减 ≥ 新增（贴原始汇总行），目标净减 ≥ 450 行；被合并源文件均 ≤100 行且无 `vi.mock` / 顶层 `stubGlobal` / 顺序依赖；`test-fixtures.tsx` 仍 ≤160 行
  3. 逐簇 / 逐文件列覆盖矩阵（用例名或表项、理由、剩余覆盖点、丢失边角断言）；`design-discipline` / `comment-ledger` / `antd-tokens` / `styles-ledger` / 各 *-wiring 规则、键盘 / 无障碍语义、SSE 竞态、流身份守卫等全部保留；表化须保留可定位标题与全部输入 / 期望值
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」「度量」、`docs/ui/DESIGN.md`

### T15 后端实现与测试剩余收敛（shared/db/tools/agent/server/desktop）
- **目标**：剩余实现与测试收敛：db `trash.ts` cascade 更新 helper、`document.ts` 查询 helper、`entity.ts` `toSummary` 表驱动（逐字段核对）、树遍历 / 祖先软删单源（`outline-ops` / `routes/outline` / `routes/trash` / `routes/deduction` / `tools/analysis/utils`，注意校验先于 `cascadeRestore`）、`routes/trash.ts` `purgeOutlineRows`、`cloud/state.ts` 写配置 helper、`backup.ts` 包装层与 `cloud/sync.ts` latest 复用、`project.ts` / `cloud.ts` 备份落盘 + 失败回滚 helper、`mentions.ts` 本地 interface 改 shared `z.infer`、`tools/proposal/reference.ts` `previewOf` 复用 data、server `errorMessage` helper；测试侧：`test-support/api.ts` 扩展支持 Hono 并将 `routes/entity.test.ts`（及其他 routes 可选）的 `app.request + json() as` 机械改 `api()`（断言不变）、`openProject` 本地重复收编、三包 test-support 大纲种子单份化（若不违反跨包装配规则）、knip 未用导出清理（`WORK_PATH` / `parentOf` / `StoreDavCall` / `OutlineSeedNode` / `OutlineShape` 等多余 re-export 或未用声明）、≤30 行小文件合并（同步 `mounts.ts` / kind-guard 探针与导出面）。不改错误码 / 状态码 / 中文文案 / 响应 schema / 工具描述 / DB schema，不新增依赖；目标净减 ≥250 行（预计 300–450）。
- **改动范围**：`packages/shared/src/**`、`packages/db/src/**`、`packages/tools/src/**`、`packages/agent/src/**`、`packages/server/src/**`、`packages/desktop/src/**`（含测试与 test-support；不含 client）
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-shared test`、`@whispering233/ai-editor-db`、`@whispering233/ai-editor-tools`、`@whispering233/ai-editor-agent`、`@whispering233/ai-editor-server`、`ai-editor-desktop` 绿（Windows 既有红按 `build.md` 排除；`numPendingTests` 不增、无新增 `.only` / `.skip` / `it.todo`；`numTotalTests` 差值 = 覆盖矩阵标注删除数）
  2. 计量面删减 ≥ 新增（贴原始汇总行），目标净减 ≥ 250 行；`pnpm knip` 无新增未用导出 / 依赖（可清项已清，共享重复导出别名按 T13 口径）；新 harness 导出 ≤2 参、名字不以 `use` 开头、每文件 ≤80 行
  3. 若删 / 并用例逐条列覆盖矩阵；错误码 / 状态码 / 中文文案 / 响应字段 / 工具 `parameters` `JSON.stringify` 逐字不变；`docs/db/` 与迁移 DDL 未变；红线（源码 / 契约守卫、路径防越界、凭据不回传、平台无关排序、跨存储写序、前缀稳定、PROPOSAL_BUILDERS、lifecycle LIFO 与 sandboxHome 顺序）保留
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」「度量」、`docs/api/api-public.md`、`docs/api/error-code.md`、`docs/db/00-db-index.md`

### T16 client 实现剩余收敛（页头 / 文档 IO / 设置卡 / 小 helper）
- **目标**：client 实现剩余收敛：`EntityDetail` 两套页头 + `TimelineDetail` 页头抽 `DetailHeader`（调用点保留字面量 `disabled={!detail || !dirty || saving}` 以守 `page-wiring-guards.test.ts`，DOM/文案/类名不变）；`chapter-editor` 与 `ReferenceDetail` 重复的导出块 JSON / 导出 md / 导入 md 流程提升到 `lib/document-io.ts`（确认文案/toast 原样传参）；settings 三卡 + config-file-editor 的 reload 确认共性抽 `confirmDiscardReload`（**不抽保存流程**，不碰 `settings-snapshot-wiring` 守卫）；`setting-rail` 本地 `inlineInput` 改复用 `components/outline/inline-input.tsx`；`panel-tree.tsx` `PanelRows` 签名解构；可选：`useReloadable(tick)` 模板（Deduction 等处）、Outline↔setting-rail 编辑态（不碰拖拽）小范围共用。只做低中风险、行为不变项；预计净减 ≈125–200 行，验收目标 ≥100 行。
- **改动范围**：`packages/client/src/{components,pages,lib,hooks}/**`（排除 `*.test.*` 与 `lib/api.ts`）；不改 `hooks/use-writing-rail.ts` 等单源；不改样式 primitive
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-client test` 绿
  2. 计量面删减 ≥ 新增（贴原始汇总行），目标净减 ≥ 100 行；无新增依赖；无源码注释
  3. `page-wiring-guards` / `settings-snapshot-wiring` / `settings-leave-guard` / `design-discipline` / `antd-tokens` / `comment-ledger` 全绿且测试未被修改；交互语义 / 文案 / 键盘行为 / 单源（离开守卫、保存失败返回、URL 选中）不变；无 DOM 可见变化（若变须记录待像素核对）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md`「Components」「Layout」、`docs/design/build.md`「度量」

### T13 终局对账与文档收口
- **目标**：全仓实测与文档收口：相对本轮起点 `281c2182`（代码计量面 154,124 行）净减 ≥ 4,624 行；**追加**（不改写既有条目、不加版本头、不加 Highlights）`CHANGELOG.md` `[Unreleased]` 的 Changed 条目（内部代码整理、用户界面与功能不变）；集中同步 `docs/design/build.md` 装配表（含各卡汇报的新 test-support / 小文件条目）与 `AGENTS.md` 必要摘要；核对 `docs/db/` 与事实源一致（本轮无 schema 变更）；若净减不足，附差额与候选处置请示，不得以空行 / 无意义单行化等纯格式压缩凑数
- **改动范围**：`CHANGELOG.md`、`docs/design/build.md`、`AGENTS.md`（仅必要）
- **依赖**：T14, T15, T16
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；七个包 `pnpm --filter @whispering233/ai-editor-shared test`、`@whispering233/ai-editor-db`、`@whispering233/ai-editor-tools`、`@whispering233/ai-editor-agent`、`@whispering233/ai-editor-server`、`@whispering233/ai-editor-client`、`ai-editor-desktop` 全绿（Windows 既有红按 `build.md`「本地开发」排除）；最终 `pnpm -r --workspace-concurrency=1 test` 无新增红
  2. 计量面 `git diff --numstat 281c2182 HEAD -- 'packages/*/src' 'scripts'` 按扩展名过滤后净减 ≥ 4,624 行（贴原始汇总）；`pnpm knip` 无新增未用导出 / 依赖；`npx --yes jscpd@5.4.3 --min-tokens 70 --min-lines 10` 记录改前（`281c2182` 的 worktree 读）改后克隆行数，不写入 `package.json`
  3. `docs/design/build.md` 装配表与实际 `test-support` / `test-fixtures` 一致；`docs/db/` 与迁移源未变；`CHANGELOG.md` 无任务卡编号；全仓无新增 `.only` / `.skip` / `it.todo`
- **回滚**：无独立代码改动（各卡单独 `git revert`）；文档回退本 commit
- **参考**：`docs/design/build.md`「度量」「测试装配（test-support）」、`CHANGELOG.md` 头部格式说明
