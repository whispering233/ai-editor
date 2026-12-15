# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 tools 测试逐字 helper 收敛
- **目标**：tools 测试中逐字相同的 `seedOutlineTree`（27/24/26 三族）与 `softDeleteNode`（7/8 两族）收敛到 `test-support` 模块，重复定义消失，测试行为与断言不变
- **改动范围**：`packages/tools/src/test-support/**`、`packages/tools/src/**/*.test.ts`；不碰生产代码、不碰 db 副本、不改 `docs/design/build.md`
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-tools test && pnpm lint` 通过；`comment-ledger` 守卫通过（新文件零注释、测试标题不带批次代号）
  2. 只合并逐字相同族；`seedOutlineTree(t0)` 与 `softDeleteNode({ dir, nodeId, now })` 均 ≤2 参数；test-support 新文件每份 ≤80 行、导出 ≤2 参数、无布尔/枚举分支；`git diff --numstat` 本卡文件清单净减 > 0
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §10、`docs/design/build.md`「测试装配（test-support）」

### T02 server 测试 helper 收敛
- **目标**：server 测试逐字 helper（`readSseFrames`、`standardOutline`、`makeConfig`、`trySymlink`、`writeChapterText`、`threeFileSha256`、`waitFor`、`startNovelWorkspace`、`dbOf`）与 `createFauxEnv` / `createFauxModel` 公共定义收敛到 `test-support` 模块；断言、T0/T1 取值与 setup 时序不变
- **改动范围**：`packages/server/src/test-support/**`、`packages/server/src/**/*.test.ts`（仅涉及上述 helper 的测试文件）；不改 server 生产代码、不改 `docs/design/build.md`
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-server test && pnpm lint` 相对本卡前基线无新增失败（Windows 本机既有 WebDAV 403 基线除外）
  2. `createFauxEnv` 返回超集且保留 `factory` / `promptOverrides`（工厂包装留各自文件）；`writeChapterText` 保留 T1 `2026-11-01T10:00:00Z`（导出 `T1` 或对象参数）；`startNovelWorkspace(outline)` 1 参；`standardOutline` 保留 `2026-08-01T10:00:00Z`；`readSseFrames` 含 `parseSseFrame`；不把 `createFauxEnv()` 调用点提升为 `beforeEach`；test-support 文件 ≤80 行/份、导出 ≤2 参数
  3. `git diff --numstat` 本卡文件清单净减 > 0
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §10、`docs/design/build.md`「测试装配（test-support）」

### T03 server 单文件 setup 模板收敛
- **目标**：`project.test.ts` 的相邻 `makeTmpDir() + setProjectRoot(root)` 收敛为 `makeRoot()`；`backup.test.ts` 的 restore 请求块按实测提炼 helper；仅保留净减为正的模板
- **改动范围**：`packages/server/src/routes/project.test.ts`、`packages/server/src/backup.test.ts`
- **依赖**：T02（同文件重叠，需串行）
- **验收**：
  1. 验证命令同 T02 口径无新增失败；`makeRoot()` 仍经 `tempDirs()` 清理，断言与请求时序不变
  2. 只做逐字/机械重复块，不提升 `createFauxEnv` 或其他 setup；`git diff --numstat` 净减 > 0（否则回滚该辅助改动）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §10

### T04 server 单测 temp 样板收敛
- **目标**：server 非 harness 单测手写 `mkdtempSync + afterEach rmSync` 样板改用 `tempDirs()` / `makeTempDir()`；保留文件 `afterEach` 的 `closeProject`、env 恢复、Dav 关闭与 `lifecycle.ts` 的 LIFO 顺序
- **改动范围**：`packages/server/src/test-support/**`（如需补充导出）、`packages/server/src/chat-context.test.ts`、`chat-runtime.test.ts`（仅并发 prompt 用例的 base 临时目录块）、`consistency.test.ts`、`debug.test.ts`、`last-project.test.ts`、`pi-agent-dir.test.ts`、`prompts-config.test.ts`、`publish-scripts.test.ts`、`search-config.test.ts`、`web-search.test.ts`（仅用例内 try/finally 目录）、`cloud/webdav.integration.test.ts`（仅 root 临时目录块）
- **依赖**：T02（`chat-runtime.test.ts` 同文件重叠，需串行）
- **验收**：
  1. 验证命令同 T02 口径无新增失败；`chat-runtime.test.ts` 的 `beforeAll` HOME 保持原样；`webdav.integration.test.ts` 的 `dav.close()` 留在文件 `afterEach`
  2. 目录清理只经 `lifecycle.ts`（不新增模块级 `afterEach` 清理注册）；每文件实测净减 > 0
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §10、`docs/design/build.md`「测试装配（test-support）」

### T05 client 单文件测试 setup 模板收敛
- **目标**：client 单文件内重复 setup 模板按逐文件实测收敛：`api.test.ts` success 响应包装、`outline-tree.test.ts` root 包装、`character-detail.test.tsx` 的 `render` / `renderWith` 合并（仅在净减为正且默认值全保时做）
- **改动范围**：`packages/client/src/lib/api.test.ts`、`packages/client/src/lib/outline-tree.test.ts`、`packages/client/src/components/character/character-detail.test.tsx`
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过（client `.test.tsx` 会被 typecheck）
  2. 不新建 client `test-support`，不提升 `beforeEach`，默认 props/行为不变；每个 helper 实测净减 > 0，否则跳过/回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §10

### T06 后端文件原子写与备份扫描收敛
- **目标**：合并 `db/storage/atomic.ts` 的 `writeJsonAtomic` / `writeTextAtomic` 内部实现（导出面不变）；在 server 内部收敛 `backup.ts` / `cloud/sync.ts` 的备份扫描 helper（不新增 db 导出）
- **改动范围**：`packages/db/src/storage/atomic.ts`、`packages/server/src/backup.ts`、`packages/server/src/cloud/sync.ts` 及 server 内部新增 helper 文件（如有）；不改公开导出、不改测试
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-db test && pnpm --filter @whispering233/ai-editor-server test && pnpm lint` 无新增失败
  2. 保留 `backup.ts` 的 `.restore-tmp` 后缀、无 `fsyncDir`、`prune` 不 stat、`list` 逐文件容错与排序语义；`db` 导出面无新增；`git diff --numstat` 净减 > 0
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §10

### T07 shared API schema 字段基座收敛
- **目标**：`shared/src/types/api.ts` 抽取 n≥3 的重复字段序列为共享字段对象并用 spread 复用，不改变任何 schema 的校验形状、字段顺序与导出名
- **改动范围**：`packages/shared/src/types/api.ts`
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-shared test && pnpm --filter @whispering233/ai-editor-server test && pnpm lint` 无新增失败
  2. schema 契约测试与 `shared` / `server` 响应校验测试通过；`git diff --numstat` 净减 > 0
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §10

### T08 tools 生产小内核收敛
- **目标**：`tools/schemas/proposal.ts` 的 advance/resolve 同形 schema 复用；`tools/query/practice.ts` 的 sample/draft 同体与 feedback 公共段收敛；`tools/index.ts` 仅合并同模块相邻 import
- **改动范围**：`packages/tools/src/schemas/proposal.ts`、`packages/tools/src/query/practice.ts`、`packages/tools/src/index.ts`
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-tools test && pnpm lint` 通过
  2. 导出名、工具参数/返回结构与错误文案逐字不变；不新增注释；`git diff --numstat` 净减 > 0
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §10

### T09 server entity 路由同形段收敛
- **目标**：`server/routes/entity.ts` 的 reference upsert 段与 event/timepoint move 同形段收敛为 helper，保留 `okParsed` label 与 404 文案；实测净减 ≤0 或维护负担增加则取消
- **改动范围**：`packages/server/src/routes/entity.ts`
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-server test && pnpm lint` 无新增失败
  2. `"event move"` / `"timepoint move"` 与 `事件不存在` / `时间点不存在` 文案不变；`git diff --numstat` 净减 > 0，否则回滚/取消本卡
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §10

### T10 HookPanel 字段表派生
- **目标**：`HookPanel.tsx` 的 `CREATE_DATA_FIELDS` 从 `detailFieldsForType("hook")` 过滤掉 `status` 派生，删除不再使用的 `HOOK_TIMING_LABEL` import；字段顺序、标签与选项不变
- **改动范围**：`packages/client/src/pages/HookPanel.tsx`
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过，`hook-panel-wiring.test.ts` 等源码守卫通过
  2. 浏览器整页重载后核对伏笔页新建/编辑字段无变化；`git diff --numstat` 净减 > 0
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §10

### T11 字段控件三份收敛
- **目标**：收敛 `character-detail.tsx` 的 `FieldControl`、`EntityDetail.tsx` 的字段控件分支与 `HookPanel.tsx` 的 `HookDataField` 三份 switch，逐项保留差异（rows、tags suggestions/quickTags、select allowClear/placeholder/空选项、toggle 类、default 分支的 placeholder/datalist 片段、outline-node 变更语义、fieldValue 形态）；不并 `OutlineDetail.tsx` 的 `NodeFieldConfig`
- **改动范围**：`packages/client/src/components/character/character-detail.tsx`、`packages/client/src/pages/EntityDetail.tsx`、`packages/client/src/pages/HookPanel.tsx`、`packages/client/src/components/entity/**`（新建字段控件组件）；如需同步设计守卫，仅允许 `packages/client/src/components/antd-tokens.test.ts` / `design-discipline.test.ts` 的对应断言
- **依赖**：T10（同文件重叠）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过
  2. 浏览器整页重载后对照人物详情、实体详情（设定/事件/地点/时间点）、伏笔详情/新建三处控件的渲染与交互无差异；`git diff --numstat` 净减 > 0
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §10

### T12 弹窗页脚/提交态收敛
- **目标**：为满足合格判据的弹窗页脚抽取小组件（恰为取消 + 单个主/危险按钮、页脚无文案/第三元素、按钮状态只由 submitting 驱动），保留例外弹窗与既有 `canCloseConfirm`、按钮文案与测试语义
- **改动范围**：`packages/client/src/components/ui/**`（新建页脚组件）、`packages/client/src/components/character/create-character-dialog.tsx`、`components/deduction/deduction-params-dialog.tsx`、`deduction-rename-dialog.tsx`、`components/entity/create-relation-dialog.tsx`、`edit-relation-dialog.tsx`、`components/outline/dialogs.tsx`、`components/practice/create-piece-dialog.tsx`、`create-sample-dialog.tsx`、`components/settings/llm-section.tsx`（仅合格 footer）、`models-providers-panel.tsx`、`components/shelf/book-delete-dialog.tsx`、`pages/StyleNotes.tsx`；例外文件（Dashboard、export-book、cloud-*、HookPanel、chapter-editor、Deduction、Timeline 等）不动
- **依赖**：T11（客户端卡串行，避免同目录守卫/文件冲突）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过
  2. 既有弹窗测试（create-piece、export-book、deduction-params、outline/dialogs 等）语义不变；浏览器整页重载抽检改动弹窗的取消/提交/在途禁用行为与样式；`git diff --numstat` 净减 > 0
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §10

### T13 Markdown 导入前置流程收敛
- **目标**：`chapter-editor.tsx`、`ReferenceDetail.tsx`、`ReferenceList.tsx` 的 Markdown 导入前置流程（readTextFile → plan → error / confirm-lossy / apply）收敛到共享 helper，保留各自 plan 函数、确认文案尾句（覆盖本章/覆盖正文/新建参考资料）、编辑器未就绪提示与 apply 动作
- **改动范围**：`packages/client/src/lib/document-io.ts` 或新建 `packages/client/src/lib/import-flow.ts`、`packages/client/src/components/manuscript/chapter-editor.tsx`、`packages/client/src/pages/ReferenceDetail.tsx`、`packages/client/src/pages/ReferenceList.tsx`
- **依赖**：T12（客户端卡串行）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过
  2. 三条 confirm 文案尾句与异常 toast 逐字保留；不把 zustand store 依赖带入 `document-io` 纯函数单测；浏览器整页重载抽检三处导入入口；`git diff --numstat` 净减 > 0
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §10

### T14 无项目空态组件收敛
- **目标**：`Deduction.tsx`（1 处）、`Outline.tsx`（2 处）、`OutlineCanvas.tsx`（1 处）的无项目空态收敛为共用组件，文案与「回到首页打开或创建书籍」链接动作不变
- **改动范围**：`packages/client/src/pages/Deduction.tsx`、`packages/client/src/pages/Outline.tsx`、`packages/client/src/pages/OutlineCanvas.tsx`、`packages/client/src/components/ui/**`（新建空态组件或复用 `empty-state.tsx`）
- **依赖**：T13（客户端卡串行）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过，`outline.test.tsx` 文案断言通过
  2. 浏览器整页重载抽检大纲页（空态/无项目）、大纲画布、剧情推演无项目态；`git diff --numstat` 净减 > 0
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §10

### T15 收口：test-support 文档登记与全量回归
- **目标**：同步 `docs/design/build.md` 的 test-support 表（登记 T01/T02/T04 新增模块与导出），在全部执行卡完成后跑全量验证并汇总 `git diff --numstat` 净减
- **改动范围**：`docs/design/build.md`（仅测试装配表及必要说明）；不改代码
- **依赖**：T01、T02、T03、T04、T05、T06、T07、T08、T09、T10、T11、T12、T13、T14
- **验收**：
  1. `docs/design/build.md` 的 test-support 表与实际 `packages/*/src/test-support/**` 一致
  2. `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 无新增失败（Windows 本机既有 WebDAV 403 / 端口基线除外），汇总各卡实际净减并汇报
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」、`docs/research/21-code-metrics.md` §10
