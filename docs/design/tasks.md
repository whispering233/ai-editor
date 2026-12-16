# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

### T05 client 弹窗 / 表单 / 字段收敛
- **目标**：`useDialogSubmit` 从 HookPanel 提到 `client/src/hooks/` 统一提交态（submitting / submitError / 可关闭判定）；`FormDialog` 统一 Dialog + DialogContent(width) + Header/Title；字段容器改走 `components/ui/field.tsx` 的 `Field` 并删重复 `FIELD_*_CLASS`；`DialogActionFooter` 收编手写 footer；`SaveAsDraftDialog` 并入 rename 弹窗。预计净减 ≈445 行
- **改动范围**：`packages/client/src/{components,pages,hooks,lib,stores}/**`，排除 `packages/client/src/lib/api.ts`
- **依赖**：无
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
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-client test` 绿
  2. 计量面 `git diff --numstat`（同上口径）删减行数 ≥ 新增行数，贴原始汇总行
  3. `export` 符号集与改前一致（`grep -c "^export "` 与名称 diff 为空）；`api.test.ts` 请求形态表绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/api/api-public.md`

### T09 终局实测对账
- **目标**：全仓计量面（`packages/*/src/**` 的 ts/tsx/css/mjs）相对 `7d4e8394` 的实测净减汇总与各包测试计数对账（口径：不设 3% 硬门槛，报实测净减与剩余候选）
- **改动范围**：无生产改动（只读核对）
- **依赖**：T05, T06, T07, T08
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；七个包 `pnpm --filter <包名> test` 绿（Windows 既有红按 `build.md`「本地开发」排除）
  2. 贴 `git diff --numstat` 汇总（计量面 + 新增文件）与基线 154,459，并给出实测净减
  3. 各包 `numTotalTests` ≥ 开卡前基线；全仓无新增 `.only` / `.skip` / `it.todo`
- **回滚**：无代码改动；对账不达标时按各卡单独 `git revert`
- **参考**：`docs/design/build.md`「测试装配（test-support）」「本地开发」
