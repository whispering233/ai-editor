# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 agent 包块内注释压缩到 ≤2 行
- **目标**：`packages/agent/src` 生产代码里 58 个 JSDoc 多行块（302 行）与 2 个块内 `//` 连续块（9 行）全部压成「一句结论 + 指针」且 ≤2 行，净减 ≥150 行（预估 191），四条验证命令全绿
- **改动范围**：`packages/agent/src/**`（排除 `*.test.*` 与 `test-support/**`）的**注释行**；禁止改动代码行、行尾注释与空行
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 全绿（**必须全仓**：`comment-ledger` / `backlog-ledger` 在 client 包）
  2. diff 只含注释行：`git diff -U0 -- packages/agent/src | grep -E '^[+-]' | grep -vE '^(\+\+\+|---)' | grep -vE '^[+-][[:space:]]*(//|/\*|\*|\*/)'` 输出为空
  3. `git diff --numstat -- packages/agent/src` 的 删 − 增 ≥150；抽查 ≥10 个被压缩块，逐块字符数不高于压缩前
- **回滚**：`git revert <sha>`（纯注释，无数据迁移）
- **参考**：`docs/research/21-code-metrics.md` §7（B 档判据 + 护栏）

### T02 agent 包文件头注释块压缩到 ≤5 行
- **目标**：16 个文件头 `//` 连续块（161 行）全部压到 ≤5 行，保留一句「为什么」+ 结论 + 指针，净减 ≥60 行（预估 81），四条验证命令全绿
- **改动范围**：`packages/agent/src/**`（排除 `*.test.*` 与 `test-support/**`）的文件头注释块；禁止改动代码行、行尾注释与空行
- **依赖**：T01（同文件交集，串行）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 全绿
  2. 同一 diff 判据命令输出为空
  3. `git diff --numstat -- packages/agent/src` 的 删 − 增 ≥60；逐块字符数不高于压缩前；每个文件头块仍保留「约束词 / 指针 / 边界语义」三类信息（抽查 ≥8 块）
- **回滚**：`git revert <sha>`（纯注释，无数据迁移）
- **参考**：`docs/research/21-code-metrics.md` §7（B' 档判据 + 护栏）

### T03 试点结论回写度量文档
- **目标**：`docs/research/21-code-metrics.md` §7 记录试点实测净减、判据可行性与返工线是否触发，并给出「是否铺开到其他包」的结论
- **改动范围**：`docs/research/21-code-metrics.md`；不改任何 `packages/**` 代码
- **依赖**：T01、T02
- **验收**：
  1. §7 的预估区间被实测值替换或标注为「试点实测 X 行」，且与 T01 / T02 的 `git diff --numstat` 输出一致
  2. 文档不含任务卡编号、行号引用与历史实现记录（`grep -nE '卡\s?片?\s?[0-9]|第\s*[0-9]+\s*行|\.(ts|tsx|md):[0-9]+' docs/research/21-code-metrics.md` 无命中）
  3. `pnpm lint` 全绿
- **回滚**：`git revert <sha>`
- **参考**：`docs/research/21-code-metrics.md` §7「返工触发」
