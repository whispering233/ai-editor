# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

**每卡完成判据（通用）**：本卡有独立 commit（`git log` 可查）+ `git status` 干净 + 汇报附 commit hash 与原始命令输出；无 commit 不许报 PASS。

### T01 shared 实现侧 schema 形态统一
- **目标**：shared 实现侧收敛：`z.object(...).strict()` / `.passthrough()` 改用 `z.strictObject` / `z.looseObject`；抽取重复 schema 字段组（deduction 章节 data 组、api 的 diagnosticsSeverity / record helper）与 `toolFamilyOf` 表驱动；schema 合法 / 非法 parse 与键集语义逐字不变，预计净减 ≈120 行
- **改动范围**：`packages/shared/src/**`（排除 `*.test.ts` 与 `src/test-support/**`）
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-shared test` 绿
  2. 计量面 `git diff --numstat` 删减 ≥ 新增（贴原始汇总行），目标净减 ≥ 80 行
  3. 各 schema 的字段键集、字段插入顺序与 strict / loose 语义不变（`api.test.ts` 原断言集合不变）；`context-report.test.ts` 对 `toolFamilyOf` 的文件切片断言仍绿（函数之后不得出现工具名字面量）；重复导出别名（`SNAPSHOT_BUDGET_MULTIPLIER` / `chatBranchesResSchema`）原样保留
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/api/api-public.md`、`docs/design/build.md`「度量」

### T02 client api 类型与 shared 对齐
- **目标**：`client/src/lib/api.ts` 的本地 `interface/type`（约 444 行 / 92 个）中能由 `@whispering233/ai-editor-shared` 既有 schema 的 `z.infer` 类型表达的，改为 type-only import / 别名（shared 只补最少 `export type X = z.infer<...>`）；仅保留客户端传输层私有类型；109 个包装导出名与请求 URL / 方法 / body 形态逐字不变，预计净减 ≈300–360 行
- **改动范围**：`packages/shared/src/types/**`（仅类型导出）、`packages/client/src/lib/api.ts` 及为通过 typecheck 所需的 client 调用点最小类型修补（不改运行时行为）
- **依赖**：T01
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-shared test`、`pnpm --filter @whispering233/ai-editor-client test` 绿
  2. `lib/api.ts` 的 `export` 名称集合无删除、请求形态表（`api.test.ts`）绿；计量面删减 ≥ 新增（贴原始汇总行），目标净减 ≥ 200 行
  3. 无新增依赖；不触碰 `packages/client/src/**/*.test.*`
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/api/api-public.md`、`docs/design/architecture.md`

### T03 后端实现侧结构收敛
- **目标**：server / db / tools / agent / desktop 实现侧去重与样板收敛：`fetch.ts` ↔ `web-search.ts` 共用 JSON POST 管道（状态码文案逐字保留）、`HttpError` 工厂收 37 处长构造、`context-report.ts` content 遍历合一、`backup.ts` 原子写复用 db `storage/atomic`、db delta 四查询 / `outline-ops` `mustNode` / `entity toSummary` 表驱动、server mentions `first` 复算删除、`project` `requireChapterTarget`、`manuscript` 重复段与 `outline` 错误映射收敛、`server/src/diagnostics/health.ts` / `tools/src/analysis/hook.ts` / `tools/src/analysis/conflict.ts` 改 import shared `compareCodeUnit`（排序键不变）、tools / agent 小项；不改错误文案、响应 schema、工具描述与 DB schema，预计净减 ≈350–500 行
- **改动范围**：`packages/server/src/**`、`packages/db/src/**`、`packages/tools/src/**`、`packages/agent/src/**`、`packages/desktop/src/**`，排除 `*.test.ts(x)` 与 `**/test-support/**`（不含 shared / client）
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-server test`、`@whispering233/ai-editor-db`、`@whispering233/ai-editor-tools`、`@whispering233/ai-editor-agent`、`ai-editor-desktop` 全绿（Windows 既有红按 `build.md`「本地开发」排除）
  2. 计量面删减 ≥ 新增（贴原始汇总行），目标净减 ≥ 250 行；`pnpm knip` 无新增未用导出 / 依赖
  3. 错误码 / 状态码 / 中文文案 / 响应字段逐字不变；触碰到的工具描述与 `parameters` 的 `JSON.stringify` 逐字节不变；`docs/db/` 与迁移 DDL 未变
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/api/error-code.md`、`docs/api/api-public.md`、`docs/design/build.md`「度量」

### T04 shared 测试整理与表化
- **目标**：shared 测试独立整理：`types/api.test.ts` 拒绝 / schema 用例表化并合并共用 fixture 基座、错误码自证用例合并；`constants.test.ts`、`utils/backup.test.ts`、`utils/novel-export.test.ts`、`utils/release-notes.test.ts` 的名单 / 值数组按可读多列打包（每行 ≤4 个值、≤120 列）、重复不变量样本矩阵并集；逐名 oracle、上限 +1 拒绝、strict / 未知键拒绝与平台无关排序断言全部保留，预计净减 ≈300–450 行
- **改动范围**：`packages/shared/src/**/*.test.ts`、`packages/shared/src/test-support/**`
- **依赖**：T01
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-shared test` 绿（`numPendingTests` 不增、无新增 `.only` / `.skip` / `it.todo`；`numTotalTests` 差值必须等于覆盖矩阵里标注删除的用例数）
  2. 计量面删减 ≥ 新增（贴原始汇总行），目标净减 ≥ 200 行
  3. 若删除 / 合并用例，逐条列覆盖矩阵（用例名、理由、剩余覆盖点、丢失边角断言）；字段级校验边界、逐名工具清单、排序平台无关断言红线不得删
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」「度量」、`docs/api/api-public.md`

### T05 db 测试与 test-support 整理
- **目标**：db 测试与夹具收敛：迁移测试共用 `legacyDbAt` 脚手架与测试侧独立旧结构 DDL 片段（不 import 生产 DDL / 常量）；`outlineSeed` 形状驱动构造器支持软删并收编各文件本地树；`seedTimepoints` / `stamp` / `dataOf` 类本地 helper 文件级收编；需登记的 `build.md` 装配条目在汇报中列出（由 T13 统一落笔），预计净减 ≈180–280 行
- **改动范围**：`packages/db/src/**/*.test.ts`、`packages/db/src/test-support/**`
- **依赖**：T03
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-db test` 绿（`numPendingTests` 不增、无新增 `.only` / `.skip` / `it.todo`；`numTotalTests` 差值必须等于覆盖矩阵里标注删除的用例数）
  2. 计量面删减 ≥ 新增（贴原始汇总行），目标净减 ≥ 120 行；新 harness 导出 ≤2 参、名字不以 `use` 开头
  3. 若删 / 并用例逐条列覆盖矩阵；旧结构 DDL 仍为测试侧自有字面量；迁移幂等 / 版本 / 列序断言、坏 JSON 行降级、排序平台无关、`compute-state` SQL 语句数护栏、`test-support/lifecycle.ts` LIFO 清理与 `sandboxHome` 守卫顺序保留
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」「度量」、`docs/db/00-db-index.md`

### T06 tools 测试与 test-support 整理
- **目标**：tools 测试与夹具收敛：8 处本地大纲树改形状驱动构造器（树形差异留调用点）；`makeProposal` / `abortedSignal` 收编；`legacyToolNames` 与 `registry.test` 名单按可读多列打包（每行 ≤4 个值、≤120 列；值 / 顺序不变、禁止自证派生）；关系与分析 hook 小 helper、executor 纯 dispatch 映射表化；需登记的 `build.md` 装配条目在汇报中列出（由 T13 统一落笔）；每条工具错误 / 超限 / 拒绝断言与逐工具 aborted 定位保留，预计净减 ≈200–300 行
- **改动范围**：`packages/tools/src/**/*.test.ts`、`packages/tools/src/test-support/**`
- **依赖**：T03
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-tools test` 绿（`numPendingTests` 不增、无新增 `.only` / `.skip` / `it.todo`；`numTotalTests` 差值必须等于覆盖矩阵里标注删除的用例数）
  2. 计量面删减 ≥ 新增（贴原始汇总行），目标净减 ≥ 120 行；新 harness 导出 ≤2 参、名字不以 `use` 开头
  3. 若删 / 并用例逐条列覆盖矩阵；逐名工具 oracle 保持独立（不从 shared 常量派生）；`insertRelationRaw` 等绕过不变式的脏数据注入保留；`test-support/lifecycle.ts` LIFO 清理与 `sandboxHome` 守卫顺序保留
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」「度量」、`docs/api/tool-calling.md`

### T07 server + agent 测试整理与覆盖矩阵裁减
- **目标**：server / agent 测试收敛：两份 fake WebDAV 并入 test-support（观测与失败注入字段保留）；chat / project / backup / smoke / chat-completion / chat-context 的重复 helper 收编（`api` / `readSseFrames` / `waitFor` 等）；backup 的 AGENTS / prompts 随包搬运平行 describe 表化；project kind 矩阵建种子 / 断言 helper；chat-context 建会话 `textFor` 与起点失效表化；events 投影与 usage 表化；按覆盖矩阵删除已由 agent 事件层 / 其他层覆盖的跨层重复用例，每删一项附剩余覆盖点与丢失边角断言；需登记的 `build.md` 装配条目在汇报中列出（由 T13 统一落笔），预计净减 ≈400–600 行
- **改动范围**：`packages/server/src/**/*.test.ts`、`packages/server/src/test-support/**`、`packages/agent/src/**/*.test.ts`、`packages/agent/src/test-support/**`
- **依赖**：T03
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-server test` 与 `@whispering233/ai-editor-agent` 绿（Windows 既有红按 `build.md` 排除；`numPendingTests` 不增、无新增 `.only` / `.skip` / `it.todo`；`numTotalTests` 差值必须等于覆盖矩阵里标注删除的用例数）
  2. 计量面删减 ≥ 新增（贴原始汇总行），目标净减 ≥ 250 行；新 harness 导出 ≤2 参、名字不以 `use` 开头
  3. 删除用例逐条列覆盖矩阵并经独立 oracle 签核；红线保留（源码 / 契约守卫、路径防越界、凭据不回传、排序平台无关、跨存储写序、状态安全、前缀稳定与 `PROPOSAL_BUILDERS` 覆盖、`test-support/lifecycle.ts` LIFO 清理与 `sandboxHome` 守卫顺序）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」「度量」「本地开发」、`docs/design/30-agent-loop.md`

### T08 client 测试夹具扩展、文件归并与裁减
- **目标**：client 测试收敛：按 `build.md` 新口径扩展 `test-fixtures.tsx`（≤160 行：大纲 builder、渲染 / 存储 stub、无副作用断言 helper）；迁移 8 处大纲 fixture、api.test 错误透传表化与 `mockOk`、practice / free detail 重复 helper；合并同目录、被合并源文件 ≤100 行的桶文件（桶文件不限行数；无 `vi.mock` / 顶层 `stubGlobal` / 顺序依赖，保留原 `describe` 与全部断言）；chat store / chat-panel 状态机与 parse / delete / YOLO / regenerate 表化，大纲 / 时间线 / 画布 / 云 / 项目 / 角色详情 / 页面矩阵表化；wiring 扫描文件按规则合并去重；按覆盖矩阵删除已证重复的新会话状态断言等；需登记的 `build.md` 装配条目在汇报中列出（由 T13 统一落笔），预计净减 ≈1,000–1,400 行
- **改动范围**：`packages/client/src/test-fixtures.tsx`、`packages/client/src/**/*.test.ts(x)`
- **依赖**：T02
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-client test` 绿（`numPendingTests` 不增、无新增 `.only` / `.skip` / `it.todo`；`numTotalTests` 差值必须等于覆盖矩阵里标注删除的用例数）
  2. 计量面删减 ≥ 新增（贴原始汇总行），目标净减 ≥ 800 行；`test-fixtures.tsx` ≤160 行、零注释、不碰 fs / 不注册 vitest 钩子；合并文件满足同目录、被合并源文件 ≤100 行且无 `vi.mock` / 顶层 `stubGlobal` / 顺序依赖
  3. 删除 / 合并用例逐条列覆盖矩阵与剩余覆盖点；源码守卫、键盘 / 无障碍语义、SSE 竞态、设计纪律 / antd-token / comment-ledger 用例全部保留
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」「度量」、`docs/ui/DESIGN.md`

### T09 client lib / hooks / stores 实现侧收敛
- **目标**：`client/src/lib`、`hooks`、`stores`（不含 `lib/api.ts`）结构收敛：localStorage 偏好 helper / 偏好 store 工厂（key 与缺省值不变）、shared 日期格式化复用（逐字输出不变）、`CLIENT_NETWORK_ERROR` 映射与 error guard 收口、`useDialogSubmit` 漏覆盖 helper、`deleteEntity` 级联 helper、rail hooks 表驱动、hook marks loader、volume collapse / `useCancellableEffect` / 高亮 timer hook、practice / free lib 合并、outline-tree 遍历收口、chat store 三处起流模板合并、`lib/entity-detail.ts` / `lib/entity-list.ts` 手抄 `HOOK_STATUSES` / `PAYOFF_TIMING` 改 import shared；保留全部单源与 `stopStreaming` 顺序约束，预计净减 ≈250–350 行
- **改动范围**：`packages/client/src/lib/**`（排除 `lib/api.ts`）、`packages/client/src/hooks/**`、`packages/client/src/stores/**`（排除 `*.test.*`）
- **依赖**：T02
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-client test` 绿
  2. 计量面删减 ≥ 新增（贴原始汇总行），目标净减 ≥ 150 行；无新增依赖
  3. 偏好 key / 缺省值、单源规则（`resolveDropPlan` / `canMoveSettingTo` / `stopStreaming` 顺序 / 保存快捷键 / 离开守卫）不变；新 helper 在 T13 复跑 `pnpm knip` 时无未用导出告警
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md`「Components」「Layout」、`docs/design/build.md`「度量」

### T10 client components 实现侧收敛
- **目标**：`client/src/components` 结构收敛：blocknote 四个 ProseMirror 扩展共用 view-bound plugin 骨架（plugin key 字符串不变）、`ChatPanel` 两种折叠头共用、`Timeline` 两个 dragOver 共用 timepoint 分支、关系元信息提交 helper、`panel-tree` props 单写、`Trash` 两列行壳、骨架占位复用 `SkeletonBlock`，并消费 T09 helpers（可取消 effect / 偏好 / 错误映射 / `deleteEntity`）删除重复 JSX 与 handler；不改交互语义 / 文案 / 键盘行为，仅骨架占位圆角 / 内距对齐等预期可见样式变化须像素核对并记录，预计净减 ≈300–450 行
- **改动范围**：`packages/client/src/components/**`（排除 `*.test.*`）
- **依赖**：T08, T09
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-client test` 绿
  2. 计量面删减 ≥ 新增（贴原始汇总行），目标净减 ≥ 200 行；涉及可见 DOM / 样式结构的改动须先 `pnpm -r build`、整页重载后核一次浏览器像素并记录
  3. blocknote plugin key / 折叠头 `aria-expanded` / `role=button` 语义不变；`design-discipline` / `antd-tokens` / `comment-ledger` 守卫绿；不新建第二份 primitive
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md`「Components」「浮层与反馈」、`docs/design/build.md`「度量」

### T11 client pages 实现侧收敛
- **目标**：`client/src/pages` 结构收敛：`ReferenceDetail` 样板（`formatTime` → shared、datalist 组件、`Field`）、`PanelHeader` 重复块、hook marks 复用 T09 loader、详情页头共享、Practice / Free 行壳、错误映射 / `deleteEntity` / 偏好 / 可取消 effect 消费 T09 helpers；`Outline` / `Deduction` / `Dashboard` / `HookPanel` / `OutlineCanvas` / `Timeline` 等按审计可落地项收敛（内联编辑 / 拖拽骨架若风险过高可跳过并在卡内说明）；不改离开守卫、保存语义与 URL 选中单源，预计净减 ≈300–450 行
- **改动范围**：`packages/client/src/pages/**`（排除 `*.test.*`）
- **依赖**：T08, T09
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-client test` 绿
  2. 计量面删减 ≥ 新增（贴原始汇总行），目标净减 ≥ 200 行；涉及可见 DOM / 样式结构的改动须先 `pnpm -r build`、整页重载后核一次浏览器像素并记录
  3. 离开守卫 / `confirmLeave()` 调用点、选中唯一来源 URL、保存失败返回语义、`PanelHeader` 边距契约不变；`design-discipline` / `antd-tokens` 守卫绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md`「Layout」「outline-page」「deduction-page」、`docs/design/build.md`「度量」

### T12 中程结算点（只读）
- **目标**：在 T01–T08 完成后汇总累计计量面净减并与 4,624 目标对照：`git diff --numstat 281c2182..HEAD -- 'packages/*/src' 'scripts'` 按扩展名过滤后算净减；列出 T09–T11 剩余计划与预计区间；若累计净减 < 3,400 行，附缺口与 T13 备选池条目（逐条估行）请示，不改任何文件
- **改动范围**：无（只读核对，不改代码 / 文档）
- **依赖**：T01, T02, T03, T04, T05, T06, T07, T08
- **验收**：
  1. 逐卡对应 `git log` commit；贴 `git diff --numstat 281c2182..HEAD -- 'packages/*/src' 'scripts'` 的计量面汇总与净减值
  2. 给出 T09–T11 剩余计划与预计区间；若累计净减 < 3,400 行，给出差额、备选池条目（逐条估行）与请示
  3. 未修改任何文件（`git status` 干净；原始命令输出随汇报）
- **回滚**：只读无改动
- **参考**：`docs/design/build.md`「度量」

### T13 终局对账与文档收口
- **目标**：全仓实测与文档收口：相对本轮起点 `281c2182`（代码计量面 154,124 行）净减 ≥ 4,624 行；**追加**（不改写既有条目、不加版本头、不加 Highlights）`CHANGELOG.md` `[Unreleased]` 的 Changed 条目（内部代码整理、用户界面与功能不变）；集中同步 `docs/design/build.md` 装配表与 `AGENTS.md` 必要摘要；核对 `docs/db/` 与事实源一致（本轮无 schema 变更）；若净减不足，附差额与备选池处置请示（备选池：后端 ≤30 行小文件合并 + 纯 `export *` 壳 −40~60；三包 test-support 大纲种子 / `OutlineSeedNode` 单份化 −25~35；`routes/trash.ts` 祖先软删判定与 `outline-ops` 单源 −8；`mentions.ts` 本地 5 个 interface 改 shared `z.infer` −18；`routes/entity.test.ts` 66 处 json 断言改走 `api()` −30~50；T08 可选低价值纯展示镜像测试 −40~60 须 oracle 签核），不得以空行 / 无意义单行化等纯格式压缩凑数
- **改动范围**：`CHANGELOG.md`、`docs/design/build.md`、`AGENTS.md`（仅必要）
- **依赖**：T09, T10, T11, T12
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；七个包 `pnpm --filter @whispering233/ai-editor-shared test`、`@whispering233/ai-editor-db`、`@whispering233/ai-editor-tools`、`@whispering233/ai-editor-agent`、`@whispering233/ai-editor-server`、`@whispering233/ai-editor-client`、`ai-editor-desktop` 全绿（Windows 既有红按 `build.md`「本地开发」排除）；最终 `pnpm -r --workspace-concurrency=1 test` 无新增红
  2. 计量面 `git diff --numstat 281c2182 HEAD -- 'packages/*/src' 'scripts'` 按扩展名过滤后净减 ≥ 4,624 行（贴原始汇总）；`pnpm knip` 无新增未用导出 / 依赖；`npx --yes jscpd@5.4.3 --min-tokens 70 --min-lines 10` 记录改前（`281c2182` 的 worktree 读）改后克隆行数，不写入 `package.json`
  3. `docs/design/build.md` 装配表与实际 `test-support` / `test-fixtures` 一致；`docs/db/` 与迁移源未变；`CHANGELOG.md` 无任务卡编号；全仓无新增 `.only` / `.skip` / `it.todo`
- **回滚**：无独立代码改动（各卡单独 `git revert`）；文档回退本 commit
- **参考**：`docs/design/build.md`「度量」「测试装配（test-support）」、`CHANGELOG.md` 头部格式说明
