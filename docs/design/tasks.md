# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

### T05 收口验证与测试装配登记
- **目标**：全量串行验证通过、test-support 登记与源码一致，并汇总本轮净减（临时任务卡收口；不改生产逻辑）
- **改动范围**：`docs/design/build.md`（仅在 test-support 模块 / 导出登记需校订时）；不改 `packages/*/src` 逻辑、不改数据库结构
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 全绿；`pnpm -r --workspace-concurrency=1 test` 通过（Windows 既有平台基线红逐项记录，不新增失败）
  2. 已完成的 UI 卡均按 `build.md` 要求 `pnpm -r build` 后整页重载浏览器核对；`docs/design/build.md` 与实际 `test-support` 导出一致
  3. 汇总 `git diff --numstat <起始 sha>..HEAD -- 'packages/*/src/**'` 净减并与各卡汇报一致
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」「度量」「本地开发」
