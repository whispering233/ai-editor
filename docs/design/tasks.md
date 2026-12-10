# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

**进度**：已落袋 2,765 行（`git diff --numstat` 自批次起点）。剩余 T08（client lib/stores/hooks）与 T10（server）。

**口径**：净减一律按 `git diff --numstat` 的本批文件清单汇总、扣空行；每卡验收 = 本卡净减 ≥ 目标 × 0.8，且 `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 全绿（server 的 `webdav.integration.test.ts` 12 红是 Windows 基线）。配比与实测阶梯见 `docs/research/21-code-metrics.md` §8。

### T08 client 注释散文压缩（lib + stores + hooks + 根文件）
- **目标**：同 T07，覆盖 `lib/` / `stores/` / `hooks/` / `src` 根文件；130 块，净减 511 行
- **改动范围**：`packages/client/src/lib/**`、`packages/client/src/stores/**`、`packages/client/src/hooks/**`、`packages/client/src/*.ts*`（只改注释行与空行）
- **依赖**：无
- **验收**：净减 ≥ 409 行；其余同 T07
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7

### T10 server 注释散文压缩
- **目标**：`packages/server` 纯散文注释压缩；净减 622 行
- **改动范围**：`packages/server/src/**`（只改注释行与空行）
- **依赖**：无
- **验收**：净减 ≥ 498 行；其余同 T07
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7

## 并行判定

- T08 与 T10 按包切开，可并行；两者的改动文件与已完成的卡零重叠。
