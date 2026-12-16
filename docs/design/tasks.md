# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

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
