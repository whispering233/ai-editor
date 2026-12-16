# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T09 收口与实测登记
- **目标**：完成本轮全量验证并按文件清单汇总实际净减，把结果登记到 `docs/research/21-code-metrics.md` §12；若未达 837 行则停止并报告缺口、请求单独审批 P3 项。
- **改动范围**：`docs/research/21-code-metrics.md`；不改代码。
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm -r --workspace-concurrency=1 test && pnpm lint` 完成；Windows 既有基线红（`webdav.integration` 12 条、`index.test` 端口 1 条）与新增红逐项记录。
  2. `git diff --numstat` 按本轮文件清单汇总净减，并在 §12 登记实际值、对比 837 行缺口与是否达标。
  3. 未达 837 时仅汇报缺口并请求审批单个 P3 项，不自行改动 P3 项。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §11、§12、`docs/design/build.md`「度量」
