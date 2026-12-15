# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

本轮口径见 `docs/research/21-code-metrics.md` §11：只做无损/低风险收口，不承诺 3%；跨层重复行为测试删除按 §11 决策 2 单列为审批卡，必须保留每模块代表性断言与覆盖矩阵。

## 当前

### T01 清理真死代码
- **目标**：零引用的 `findOutlineNodeTitle`/`findNodeInTree` 与 `CompletionStopGuard` 两个未用 getter 删除，行为不变，净减 > 0。
- **改动范围**：`packages/client/src/stores/project.ts`、`packages/server/src/inline-completion.ts`；不改测试、公开包 API 与文档。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm lint` 通过；`pnpm --filter @whispering233/ai-editor-client test` 与 `pnpm --filter @whispering233/ai-editor-server exec vitest run src/routes/chat-completion.test.ts` 通过（Windows 既有平台红按 `docs/design/build.md` 逐条记录、不新增红）。
  3. 源码检索确认无残留引用；无新增注释。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11。

### T02 tools 测试低风险整理（helper/compact）
- **目标**：tools 测试的局部 `makeCtx` 与重复 compact fixture 收编，测试语义不变，净减 > 0。
- **改动范围**：`packages/tools/src/test-support/index.ts`、`packages/tools/src/test-support/outline-compact.ts`（删除）、`packages/tools/src/**/*.test.ts`（移除局部 `makeCtx` 与 compact 引用）、`docs/design/build.md`（仅同步 test-support 登记表）。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-tools test && pnpm lint` 通过。
  3. test-support 导出仍满足 `docs/design/build.md` 硬规则（每导出 ≤2 参数、无布尔/枚举分流、不新增注释/测试标题批次代号）。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11、`docs/design/build.md`「测试装配（test-support）」。

### T03 tools 跨层重复行为测试删除（审批卡）
- **目标**：删除已由 db/shared 完整覆盖的 tools 纯透传/矩阵复述用例，每模块保留参数映射与错误文案代表性断言，净减 > 0。
- **改动范围**：`packages/tools/src/query/delta.test.ts`、`packages/tools/src/query/relation.test.ts`、`packages/tools/src/query/entity.test.ts`、`packages/tools/src/query/practice.test.ts`、`packages/tools/src/query/deduction.test.ts`、`packages/tools/src/executor/relation.test.ts`、`packages/tools/src/proposal/relation.test.ts`；不改生产代码。
- **依赖**：T02
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-tools test && pnpm lint` 通过。
  3. 提交说明附逐文件覆盖矩阵（删除块 / 下层覆盖测试 / 保留的代表性断言），并由独立 oracle 确认每模块至少保留一层代表性断言。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11 决策 2、`docs/design/build.md`「度量」。

### T04 db 迁移与连接测试低风险整理
- **目标**：迁移测试的旧 shape 种子、幂等重跑与表清单断言共用构造/表化，覆盖不降，净减 > 0。
- **改动范围**：`packages/db/src/migrations/002_event_timeline.test.ts`、`003_timepoint.test.ts`、`004_setting_tags.test.ts`、`009_decompose.test.ts`、`012_practice.test.ts`、`013_author_practice.test.ts`、`014_writing_stats.test.ts`、`015_document_snapshots.test.ts`、`016_deduction.test.ts`、`017_annotations.test.ts`、`018_annotation_kind.test.ts`、`migrations/index.test.ts`、`packages/db/src/queries/migration.test.ts`、`packages/db/src/connection.test.ts`、`packages/db/src/schema.test.ts`；不改迁移实现。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-db test && pnpm lint` 通过。
  3. 每条迁移的旧 shape 断言与幂等断言逐条保留（提交说明列对照表）；测试标题不带批次代号、无新增注释。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11。

### T05 server 测试低风险整理（helper/fixture/setup）
- **目标**：server 测试的重复 api helper、`openProject`/`makeTmpDir` 壳与 fixture 构造器收编，断言语义不变，净减 > 0。
- **改动范围**：`packages/server/src/test-support/http.ts`、`packages/server/src/test-support/index.ts`、`packages/server/src/routes/deduction-drafts.test.ts`、`routes/deduction.test.ts`、`routes/practice.test.ts`、`routes/analysis.test.ts`、`routes/entity.test.ts`、`routes/hook.test.ts`、`routes/names.test.ts`、`routes/search.test.ts`、`routes/trash.test.ts`、`routes/writing-stats.test.ts`、`routes/delta.test.ts`、`routes/export-novel.test.ts`、`backup.test.ts`、`packages/server/src/consistency.test.ts`、`index.test.ts`、`last-project.test.ts`、`project-context.test.ts`、`routes/project.test.ts`；不改生产代码与既有测试断言。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-server test && pnpm lint` 通过（Windows 既有平台红按 `docs/design/build.md` 逐条记录、不新增红）。
  3. 不新建 test-support 模块；`http.ts` 保持在 80 行内且不引入布尔/枚举分流 helper；无新增注释。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11、`docs/design/build.md`「测试装配（test-support）」。

### T06 server 跨层重复行为测试删除 A（审批卡）
- **目标**：删除 project/relation/entity/delta/outline/backup/project-context 路由测试中已由下层完整覆盖的重复行为断言，每模块保留 HTTP 映射/参数透传/错误码代表断言，净减 > 0。
- **改动范围**：`packages/server/src/routes/project.test.ts`、`routes/relation.test.ts`、`routes/entity.test.ts`、`routes/delta.test.ts`、`routes/outline.test.ts`、`backup.test.ts`、`project-context.test.ts`；不改生产代码。
- **依赖**：T05
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-server test && pnpm lint` 通过（Windows 既有平台红按基线记录、不新增红）。
  3. 提交说明附逐文件覆盖矩阵（删除块 / 下层覆盖测试 / 保留的代表性断言），独立 oracle 确认保留 kind 守卫、HTTP 映射与错误信封代表断言。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11 决策 2、`docs/design/build.md`「度量」。

### T07 server 跨层重复行为测试删除 B（审批卡）
- **目标**：删除 manuscript/practice/annotation/trash/export-novel/cloud 测试中已由下层完整覆盖的重复行为断言，每模块保留 HTTP 映射/参数透传/错误码代表断言，净减 > 0。
- **改动范围**：`packages/server/src/routes/manuscript.test.ts`、`routes/practice.test.ts`、`routes/annotation.test.ts`、`routes/trash.test.ts`、`routes/export-novel.test.ts`、`routes/cloud.test.ts`、`routes/cloud-remote-books.test.ts`、`cloud/webdav.integration.test.ts`；不改生产代码。
- **依赖**：T05
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-server test && pnpm lint` 通过（Windows 既有平台红按基线记录、不新增红）。
  3. 提交说明附逐文件覆盖矩阵，独立 oracle 确认保留 export/cloud 端点组装、只读/错误映射与代表性断言。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11 决策 2、`docs/design/build.md`「度量」。

### T08 shared/db 生产小内核收敛
- **目标**：shared/node 映射与 db 级联/practice/迁移 JSON 小内核收编，行为不变，净减 > 0。
- **改动范围**：`packages/shared/src/utils/mapping.ts`、`packages/db/src/queries/trash.ts`、`packages/db/src/queries/practice.ts`、`packages/db/src/migrations/004_setting_tags.ts`、`packages/db/src/migrations/007_character_ability_panel.ts`；不改公开包导出面与数据库结构。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-shared test && pnpm --filter @whispering233/ai-editor-db test && pnpm lint` 通过。
  3. 保留映射字段顺序、事务内存在性检查、`updated_at` 与迁移幂等整文件重写语义；无新增注释。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11。

### T09 tools 生产小内核收敛
- **目标**：tools 执行器参数守卫、分页切片、snippet/chapterStatus/hook 循环等小内核收编，行为与工具声明不变，净减 > 0。
- **改动范围**：`packages/tools/src/executor/types.ts`、`packages/tools/src/query/practice.ts`、`query/manuscript.ts`、`query/reference.ts`、`query/outline.ts`、`packages/tools/src/analysis/hook.ts`、`packages/tools/src/index.ts`、`packages/tools/src/proposal/types.ts`；不改 schema 定义与公开导出。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-tools test && pnpm lint` 通过。
  3. 保留错误文案、分页缺省/上限、hook 文案与 `as*` 包装签名；工具声明逐字不变；无新增注释。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11、`docs/design/30-agent-loop.md`。

### T10 server 生产小内核收敛
- **目标**：server 请求/JSON 读取/路由小重复段与云同步/自动推送小内核收编，行为与错误文案不变，净减 > 0。
- **改动范围**：`packages/server/src/web-search.ts`、`fetch.ts`、`cloud/state.ts`、`last-project.ts`、`pi-agent-dir.ts`、`search-config.ts`、`debug.ts`、`routes/annotation.ts`、`routes/entity.ts`、`mentions.ts`、`backup.ts`、`cloud/sync.ts`、`routes/cloud.ts`、`cloud/auto-push.ts`、`routes/trash.ts`、`routes/chat.ts`；不改公开包 API、数据库结构与响应契约。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-server test && pnpm lint` 通过（Windows 既有平台红按基线记录、不新增红）。
  3. 保留各点错误文案、软删章 200 空列表与 404 差异、备份命名/凭据守卫、JSON reader 对数组的原判定；无新增注释。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11。

### T11 客户端 rail 解析测试合表
- **目标**：四个 rail 的解析防御套件收成共享表驱动，覆盖不降，净减 > 0。
- **改动范围**：`packages/client/src/hooks/use-persisted-rail.test.ts`、`use-outline-rail.test.ts`、`use-deduction-rail.test.ts`、`use-setting-rail.test.ts`、`use-writing-rail.test.ts`。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过。
  3. 原四套防御断言逐项保留（含 writing 严格回退与各 rail key/默认值差异）；不新建 client test-support、无新增注释/批次代号标题。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11。

### T12 客户端 outline-tree / api 测试 helper 整理
- **目标**：`outline-tree.test.ts` 剩余节点 fixture 与 `api.test.ts` 残余错误 mock/重复 fixture 收编，覆盖不降，净减 > 0。
- **改动范围**：`packages/client/src/lib/outline-tree.test.ts`、`packages/client/src/lib/api.test.ts`。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过。
  3. 逐用例保留原输入值、错误 `message` 断言与端点路径/方法/body 契约；不新建 client test-support、无新增注释。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11。

### T13 客户端 practice↔free 镜像测试表化（审批卡）
- **目标**：practice 与 free 镜像测试族的同构用例表化/同文件 helper 化，两页各自断言不丢，净减 > 0。
- **改动范围**：`packages/client/src/lib/free-practice.test.ts`、`packages/client/src/lib/practice.test.ts`、`packages/client/src/pages/free-detail.test.tsx`、`packages/client/src/pages/practice-detail.test.tsx`、`packages/client/src/pages/free-pages.test.ts`、`packages/client/src/pages/practice-pages.test.ts`。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过。
  3. 提交说明列出每页独有断言（标签差异/流式态/空态等）仍被覆盖；不删页面专属用例、不新建 client test-support。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11 决策 5。

### T14 客户端 store/chat 测试 setup 收口
- **目标**：client store 测试 reset 改用 `getInitialState()`，chat-panel 测试 tool/html fixture 与少量同构用例表化，覆盖不降，净减 > 0。
- **改动范围**：`packages/client/src/stores/chat.test.ts`、`stores/project.test.ts`、`stores/cloud.test.ts`、`components/chat/chat-panel.test.tsx`。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过。
  3. reset 字段与各 store 初始态逐项一致；`PROPOSAL_TYPE_LABELS`、SSE 协议映射与 tool fixture 参数逐项保留；无新增注释。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11。

### T15 客户端 character/settings/antd 测试整理
- **目标**：character-detail render helper、settings wiring 表化与 antd-tokens 颜色段合表，覆盖不降，净减 > 0。
- **改动范围**：`packages/client/src/components/character/character-detail.test.tsx`、`components/settings/settings-snapshot-wiring.test.ts`、`components/antd-tokens.test.ts`。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过。
  3. character 两套 render 默认分支保留；settings 四入口各自独有断言保留；antd-tokens 正则锚定变量名且对比度检查逐项保留；无新增注释。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11。

### T16 客户端边界/守卫测试整理
- **目标**：删除组件/页面测试中已由下层纯函数覆盖的边界复算与重复守卫断言，保留渲染/DOM/守卫契约，净减 > 0。
- **改动范围**：`packages/client/src/components/stats/goal-grid.test.tsx`、`components/stats/year-heatmap.test.tsx`、`pages/outline.test.tsx`、`pages/writing.test.tsx`、`hooks/use-sse.test.ts`、`components/deduction/deduction-draft-detail.guard.test.ts`、`components/ui/text-block-wiring.test.ts`、`pages/hook-panel-wiring.test.ts`、`components/manuscript/chapter-header-wiring.test.ts`。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过。
  3. 保留各组件/页面渲染、aria、持久化与源码守卫的契约断言；删除项逐条说明下层等价覆盖；不弱化 `design-discipline`/`comment-ledger`/`antd-tokens`。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11 决策 5。

### T17 客户端 HookPanel/Deduction/Timeline 同形 JSX 与页脚收敛
- **目标**：三页内同形按钮/区块与 5 处合格弹窗页脚收敛到复用结构，视觉与交互不变，净减 > 0。
- **改动范围**：`packages/client/src/pages/HookPanel.tsx`、`packages/client/src/pages/Deduction.tsx`、`packages/client/src/pages/Timeline.tsx`；不改页面外壳/几何与其他弹窗页脚。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过（含 `design-discipline`/`antd-tokens` 守卫）。
  3. 只替换 5 处合格页脚（Deduction 2、HookPanel 创建 1、Timeline 2），保留 HookPanel 详情/生命周期/编辑例外；整页重载后浏览器核像素并核对提交含验证记录。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11、`docs/ui/DESIGN.md`（弹窗与页头几何）。

### T18 客户端 cloud-conflict-dialog / analysis-config-panel 同形字段收敛
- **目标**：两个组件的重复字段行收成局部 helper，DOM/样式与设计契约不变，净减 > 0。
- **改动范围**：`packages/client/src/components/settings/cloud-conflict-dialog.tsx`、`packages/client/src/components/analysis/analysis-config-panel.tsx`。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过（含 `design-discipline`/`antd-tokens` 守卫）。
  3. `cloud-conflict-dialog` 页脚保持等权/无主色/无 danger；`InputNumber` 保留 `style={{ width: "100%" }}`；整页重载后浏览器核像素并核对提交含验证记录。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11、`docs/ui/DESIGN.md`（冲突弹窗与分析配置）。

### T19 客户端设置页卡片动作与 llm 小池收敛
- **目标**：设置页 4 个配置文件卡片的动作/重读样板与 `llm-section` 保存/清除重复收编，dirty/stale/守卫语义不变，净减 > 0。
- **改动范围**：`packages/client/src/components/settings/search-key-panel.tsx`、`runtime-params-panel.tsx`、`models-providers-panel.tsx`、`config-file-editor.tsx`、`llm-section.tsx`（如需共用动作组件，新增文件仅限 `packages/client/src/components/settings/` 内）。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过（含 settings 守卫与 leave-guard 测试）。
  3. 保留快照比对、`CONFIG_STALE_MESSAGE`、重读确认与 `section-card` 动作顺序；整页重载后浏览器核像素并核对提交含验证记录。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11、`docs/design/config.md`、`docs/ui/DESIGN.md`。

### T20 客户端其余同形小池收敛
- **目标**：outline/canvas 筛选面板、时间轴行内改名、标签池与关系筛选等小池收编，交互与排序语义不变，净减 > 0。
- **改动范围**：`packages/client/src/components/outline/outline-filter-control.tsx`、`components/outline-canvas/CanvasFilterControl.tsx`、`components/timeline/TimelineEvent.tsx`、`components/timeline/TimelineGroup.tsx`、`pages/ReferenceDetail.tsx`、`pages/ReferenceList.tsx`、`pages/EntityDetail.tsx`、`components/entity/setting-rail.tsx`、`components/entity/relations-view.tsx`。
- **依赖**：无
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过（含 outline-filter/relation-submit 等 wiring 守卫）。
  3. 保留 `localeCompare` 展示排序语义与筛选联动；如改 DOM/交互则整页重载浏览器核像素并记录。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11、`docs/ui/DESIGN.md`（工作台页头/时间轴/大纲画布）。

### T21 跨包重复 import 合并（收口前）
- **目标**：合并 `packages/*/src` 中同一模块的多条重复 `import` 语句，不改变任何逻辑/类型/行为，净减 > 0。
- **改动范围**：`packages/*/src/**/*.{ts,tsx}`（仅同一模块重复 import 语句合并）；不改 `docs/`、测试断言与 `dist`。
- **依赖**：T01–T20
- **验收**：
  1. 提交含新 commit 且 `git status` 干净；`git diff --numstat` 本卡文件净减 > 0。
  2. `pnpm -r build && pnpm typecheck && pnpm lint && pnpm -r --workspace-concurrency=1 test` 通过（Windows 既有平台红按 `docs/design/build.md` 逐条记录、不新增红）。
  3. diff 仅含 import 行合并（无逻辑/格式/注释变更）；提交说明列出涉及文件数。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/research/21-code-metrics.md` §11。
