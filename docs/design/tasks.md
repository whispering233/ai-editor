# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

### T05 设置页配置文件卡片状态收编
- **目标**：设置页三张配置文件卡片的 loading / load-failed / parse-failed 状态与读取 / 保存骨架合并，错误文案与 config 快照比对、未保存登记不变
- **改动范围**：`packages/client/src/components/settings/models-providers-panel.tsx`、`packages/client/src/components/settings/runtime-params-panel.tsx`、`packages/client/src/components/settings/search-key-panel.tsx`、对应 `*.test.tsx`；不改数据库结构
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 全绿
  2. 构建后整页重载浏览器核对三张卡片加载 / 错误态与未保存守卫无回归
  3. 该卡文件 `git diff --numstat` 净减 > 0；≤0 回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md` §设置页、`docs/design/config.md`

### T06 收口验证与测试装配登记
- **目标**：全量串行验证通过、test-support 登记与源码一致，并汇总本轮净减（临时任务卡收口；不改生产逻辑）
- **改动范围**：`docs/design/build.md`（仅在 test-support 模块 / 导出登记需校订时）；不改 `packages/*/src` 逻辑、不改数据库结构
- **依赖**：T05
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 全绿；`pnpm -r --workspace-concurrency=1 test` 通过（Windows 既有平台基线红逐项记录，不新增失败）
  2. 已完成的 UI 卡均按 `build.md` 要求 `pnpm -r build` 后整页重载浏览器核对；`docs/design/build.md` 与实际 `test-support` 导出一致
  3. 汇总 `git diff --numstat <起始 sha>..HEAD -- 'packages/*/src/**'` 净减并与各卡汇报一致
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」「度量」「本地开发」
