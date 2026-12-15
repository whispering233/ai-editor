# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T15 收口：test-support 文档登记与全量回归
- **目标**：同步 `docs/design/build.md` 的 test-support 表（登记 T01/T02/T04 新增模块与导出），在全部执行卡完成后跑全量验证并汇总 `git diff --numstat` 净减
- **改动范围**：`docs/design/build.md`（仅测试装配表及必要说明）；不改代码
- **依赖**：无
- **验收**：
  1. `docs/design/build.md` 的 test-support 表与实际 `packages/*/src/test-support/**` 一致
  2. `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 无新增失败（Windows 本机既有 WebDAV 403 / 端口基线除外），汇总各卡实际净减并汇报
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」、`docs/research/21-code-metrics.md` §10
