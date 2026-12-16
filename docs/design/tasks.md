# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

### T01 server 路由测试 kit 收编
- **目标**：server 路由测试的重复装配归到 `packages/server/src/test-support/**`：三份同型 `api<T>` 归一为 2 参 helper（`api(handle, { method, path, body })`）、`buildApp` / `openProject` / `tree` / `emptyOutline` 等通用装配收编、`project.test.ts` / `backup.test.ts` / `chat.test.ts` 的重复 setup 与 one-off 错误断言表格化（复用既有 `http-error-table`）；`expectKeys` 属断言本体留在原文件。测试集合与断言语义不变，预计净减 ≈700 行
- **改动范围**：`packages/server/src/**/*.test.ts`、`packages/server/src/test-support/**`
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-server test` 绿（Windows 既有红按 `build.md`「本地开发」排除）
  2. 计量面 `git diff --numstat`（仅 `packages/*/src/**` 的 ts/tsx/css/mjs）删减行数 ≥ 新增行数，贴原始汇总行
  3. `vitest --reporter=json` 的 `numTotalTests` 不降、`numPendingTests` 不增；全仓无新增 `.only` / `.skip` / `it.todo`；新 harness 导出 ≤2 个参数
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」「本地开发」

### T02 tools/db 测试夹具收编
- **目标**：tools/db 的本地夹具收进各包 `src/test-support/**`：`seedProjectConfig` / `seedOutlineTree` / `seedBase` / `seedEntityRow` / `legacyDb` 等；迁移 factory 仅收编建表 / 已幂等形状（带 `hasColumn` 早退的迁移保留守卫）；断言与夹具数据形状不变，预计净减 ≈575 行
- **改动范围**：`packages/tools/src/**/*.test.ts`、`packages/tools/src/test-support/**`、`packages/db/src/**/*.test.ts`、`packages/db/src/test-support/**`
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-tools test` 与 `pnpm --filter @whispering233/ai-editor-db test` 绿
  2. 计量面 `git diff --numstat`（同上口径）删减行数 ≥ 新增行数，贴原始汇总行
  3. `vitest --reporter=json` 的 `numTotalTests` 不降、`numPendingTests` 不增；无新增 `.only` / `.skip` / `it.todo`
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」

### T03 shared/client 表驱动与 client 共享夹具
- **目标**：`shared/src/types/api.test.ts` 拒绝断言表格化、`client/src/lib/api.test.ts` 错误用例表化、`stores/chat.test.ts` 与 `chat-panel.test.tsx` 夹具工厂化、三页面壳与练习/自由练习平行用例 `describe.each`；新建 `packages/client/src/test-fixtures.tsx`（≤80 行、零注释）只收：9 份 `function renderHtml`（统一剥 `<!--[^>]*-->`，逐站点断言不变）、2 份 `stubRailStorage`（key 由调用点传、width `number | null`）、`ProjectConfig` 基础对象（19 文件 32 处）。预计净减 ≈1,320 行
- **改动范围**：`packages/shared/src/types/api.test.ts`、`packages/client/src/**/*.test.*`、新建 `packages/client/src/test-fixtures.tsx`
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-shared test` 与 `pnpm --filter @whispering233/ai-editor-client test` 绿
  2. 计量面 `git diff --numstat`（同上口径）删减行数 ≥ 新增行数；`test-fixtures.tsx` 行数 ≤80 且只含上述 3 类夹具
  3. `vitest --reporter=json` 的 `numTotalTests` 不降、`numPendingTests` 不增；受影响文件 `expect(` 计数不降；无新增 `.only` / `.skip` / `it.todo`
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」

### T04 六包实现机械收敛
- **目标**：六包内同型样板收敛：`strictObject(fields, options?)`（键序 `{ additionalProperties: false, ...options }`）收编 57 处 `additionalProperties: false`（3 处带 `minProperties` 等选项经 options 透传）；`simpleMigration` 工厂只收建表 / 已幂等迁移；`context-report` content 遍历归一；`chat-context` ↔ `deduction-drafts` 锚点链共享；推演路由错误 / 守卫与锚点校验 helper；`chat.ts` 响应薄包装合并；practice 行映射小工厂；desktop 原子写私有 helper（`writeDesktopConfig` 语义不动）；`tools/src/query/outline.ts` 可见章索引只换索引构造、编号源仍为 `deriveChapterOrder`。预计净减 ≈394 行
- **改动范围**：`packages/{server,db,tools,agent,shared,desktop}/src/**`，排除 `**/*.test.*` 与 `**/test-support/**`（不含 `packages/client`）
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-server test`、`@whispering233/ai-editor-db`、`@whispering233/ai-editor-tools`、`@whispering233/ai-editor-agent`、`@whispering233/ai-editor-shared` 全绿
  2. 计量面 `git diff --numstat`（同上口径）删减行数 ≥ 新增行数，贴原始汇总行
  3. 全部工具 `def.parameters` 的 `JSON.stringify` 与改前逐字节一致；软删章存在时 `chapterNumber` 逐字不变；`migrations/index.test.ts` 版本链与 `schema.test.ts` 断言绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/api/tool-calling.md`、`docs/design/build.md`

### T05 client 弹窗 / 表单 / 字段收敛
- **目标**：`useDialogSubmit` 从 HookPanel 提到 `client/src/hooks/` 统一提交态（submitting / submitError / 可关闭判定）；`FormDialog` 统一 Dialog + DialogContent(width) + Header/Title；字段容器改走 `components/ui/field.tsx` 的 `Field` 并删重复 `FIELD_*_CLASS`；`DialogActionFooter` 收编手写 footer；`SaveAsDraftDialog` 并入 rename 弹窗。预计净减 ≈445 行
- **改动范围**：`packages/client/src/{components,pages,hooks,lib,stores}/**`，排除 `packages/client/src/lib/api.ts`
- **依赖**：T03
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-client test` 绿；可见结构改动须整页重载核一次浏览器像素
  2. 计量面 `git diff --numstat`（同上口径）删减行数 ≥ 新增行数，贴原始汇总行
  3. 提交态只走 `useDialogSubmit`、读态只走 `useAsyncResource`（两套状态不互相吞并）；不新建第二份字段 / 页脚 primitive（`design-discipline` / `antd-tokens` 守卫绿）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md`「Components」、`docs/ui/DESIGN.md`「浮层与反馈」

### T06 client 提示 / 错误 / 骨架 / 异步收敛
- **目标**：`cascadeToast` 与级联删除执行器统一（character-detail / HookPanel / Timeline / TimelineDetail / setting-rail / EntityDetail / Outline）；`useAsyncResource` 统一读态（cancelled / loading / error / reloadTick）；`useEntityTagPool`；`errorCodeOf` 收进 `lib/error-messages.ts`；骨架统一复用 `SkeletonBlock`；`stores/chat.ts` 的 `patchProposal`。预计净减 ≈465 行
- **改动范围**：`packages/client/src/{components,pages,hooks,lib,stores}/**`，排除 `packages/client/src/lib/api.ts`
- **依赖**：T05
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-client test` 绿；可见结构改动须整页重载核一次浏览器像素
  2. 计量面 `git diff --numstat`（同上口径）删减行数 ≥ 新增行数，贴原始汇总行
  3. 无新增 `localeCompare`（排序仍码元比较）；错误文案仍 `text-error-text`；不新建第二份误差条 / 骨架 primitive（守卫绿）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md`「浮层与反馈」、`docs/ui/DESIGN.md`「Components」

### T07 client 文档 IO / 布局 / 树状态机
- **目标**：`useDocumentIo` 合并 chapter-editor 与 ReferenceDetail 的导入 / 导出 / 保存管线（保留 `runImportFlow`、`readTextFile`、保存核心与 `force_snapshot` 语义）；`MasterDetailLayout` 收编四页媒体查询 / 开关 / 分隔条 / 返回条；树内联编辑状态机共享（只共享事件管线，落点判定 `resolveDropPlan` / `canMoveSettingTo` 仍单源）；详情页头共享。预计净减 ≈415 行
- **改动范围**：`packages/client/src/{components,pages,hooks,lib,stores}/**`，排除 `packages/client/src/lib/api.ts`
- **依赖**：T06
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-client test` 绿；可见结构改动须整页重载核一次浏览器像素
  2. 计量面 `git diff --numstat`（同上口径）删减行数 ≥ 新增行数，贴原始汇总行
  3. `resolveDropPlan` / `canMoveSettingTo` / `PanelHeader` / `SaveStatus` 各仍只有一处实现；`use-*-rail` 宽度规则未被复制
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md`「Layout」、`docs/ui/DESIGN.md`「outline-page」相关小节

### T08 client `lib/api.ts` 局部压缩
- **目标**：`lib/api.ts` 内 1–3 行包装压缩为私有 `jsonGet` / `jsonSend` 等 helper（全部具名导出与签名不变；条件 body 展开、query 编码、FormData 逐字节不变）。预计净减 ≈170 行
- **改动范围**：`packages/client/src/lib/api.ts`（仅此文件）
- **依赖**：T03
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-client test` 绿
  2. 计量面 `git diff --numstat`（同上口径）删减行数 ≥ 新增行数，贴原始汇总行
  3. `export` 符号集与改前一致（`grep -c "^export "` 与名称 diff 为空）；`api.test.ts` 请求形态表绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/api/api-public.md`

### T09 终局实测对账
- **目标**：全仓计量面（`packages/*/src/**` 的 ts/tsx/css/mjs）相对 `7d4e8394` 净减 ≤ −4,634 行（= 154,459 的 3%）；未达则附差额与候选处置（拼接整形 316 / 迁移 DDL 复用 102 / `z.infer` 100）请示
- **改动范围**：无生产改动（只读核对）
- **依赖**：T01, T02, T03, T04, T05, T06, T07, T08
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；七个包 `pnpm --filter <包名> test` 绿（Windows 既有红按 `build.md`「本地开发」排除）
  2. 计量面净减 ≤ −4,634，贴 `git diff --numstat` 汇总与基线 154,459
  3. 各包 `numTotalTests` ≥ 开卡前基线；全仓无新增 `.only` / `.skip` / `it.todo`
- **回滚**：无代码改动；对账不达标时按各卡单独 `git revert`
- **参考**：`docs/design/build.md`「测试装配（test-support）」「本地开发」
