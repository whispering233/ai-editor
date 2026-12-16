# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

### T07 client 文档 IO / 布局 / 树状态机
- **目标**：`useDocumentIo` 合并 chapter-editor 与 ReferenceDetail 的导入 / 导出 / 保存管线（保留 `runImportFlow`、`readTextFile`、保存核心与 `force_snapshot` 语义）；`MasterDetailLayout` 收编四页媒体查询 / 开关 / 分隔条 / 返回条；树内联编辑状态机共享（只共享事件管线，落点判定 `resolveDropPlan` / `canMoveSettingTo` 仍单源）；详情页头共享。预计净减 ≈415 行
- **改动范围**：`packages/client/src/{components,pages,hooks,lib,stores}/**`，排除 `packages/client/src/lib/api.ts`
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-client test` 绿；可见结构改动须整页重载核一次浏览器像素
  2. 计量面 `git diff --numstat`（同上口径）删减行数 ≥ 新增行数，贴原始汇总行
  3. `resolveDropPlan` / `canMoveSettingTo` / `PanelHeader` / `SaveStatus` 各仍只有一处实现；`use-*-rail` 宽度规则未被复制
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md`「Layout」、`docs/ui/DESIGN.md`「outline-page」相关小节

### T09 终局实测对账
- **目标**：全仓计量面（`packages/*/src/**` 的 ts/tsx/css/mjs）相对 `7d4e8394` 的实测净减汇总与各包测试计数对账（口径：不设 3% 硬门槛，报实测净减与剩余候选）
- **改动范围**：无生产改动（只读核对）
- **依赖**：T07
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；七个包 `pnpm --filter <包名> test` 绿（Windows 既有红按 `build.md`「本地开发」排除）
  2. 贴 `git diff --numstat` 汇总（计量面 + 新增文件）与基线 154,459，并给出实测净减
  3. 各包 `numTotalTests` ≥ 开卡前基线；全仓无新增 `.only` / `.skip` / `it.todo`
- **回滚**：无代码改动；对账不达标时按各卡单独 `git revert`
- **参考**：`docs/design/build.md`「测试装配（test-support）」「本地开发」
