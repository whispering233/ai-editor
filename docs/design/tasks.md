# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 口径

本轮只做**无损去折行**：把 ≥3 行的纯散文 JSDoc 块折成 1–2 行，只改空白、文本逐字保留，每块做「去空白后等价」断言。含 `@param` / 列表 / 表格 / 代码块的块不动；文件头块不动（它们是约束本体，压到 ≤5 行必须删约束）。阈值 = dry run 实测值。

## 当前

### T02 client 注释无损去折行（components）
- **目标**：`packages/client/src/components/**` 的纯散文 ≥3 行 JSDoc 块折成 1–2 行，净减 ≥120 行（dry run 实测 141），四条验证命令全绿
- **改动范围**：`packages/client/src/components/**` 的**注释行**；不改代码行、行尾注释与空行
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 全绿（server 的 `webdav.integration` 12 条为已知 Windows 基线红）
  2. `git diff -U0 HEAD -- packages/client/src | grep -E '^[+-]' | grep -vE '^(\+\+\+|---)' | grep -vE '^[+-][[:space:]]*(//|/\*|\*|\*/)' | grep -vE '^[+-][[:space:]]*$'` 输出为空
  3. `git diff --numstat HEAD -- packages/client/src` 的 删 − 增 ≥120；逐文件字符数净减
- **回滚**：`git revert <sha>`（纯注释，无数据迁移）
- **参考**：`docs/research/21-code-metrics.md` §7

### T03 client 注释无损去折行（pages）
- **目标**：`packages/client/src/pages/**` 与根文件折到无损形态，净减 ≥80 行（dry run 实测 96）
- **改动范围**：`packages/client/src/pages/**`、`packages/client/src/*.ts(x)` 的**注释行**
- **依赖**：T02
- **验收**：同 T02 三条（阈值改 ≥80）
- **回滚**：`git revert <sha>`
- **参考**：`docs/research/21-code-metrics.md` §7

### T04 server 注释无损去折行
- **目标**：`packages/server/src/**` 折到无损形态，净减 ≥220 行（dry run 实测 259）
- **改动范围**：`packages/server/src/**`（排除 `*.test.*` 与 `test-support/**`）的**注释行**
- **依赖**：T03
- **验收**：同 T02 三条（阈值改 ≥220，路径改 `packages/server/src`）
- **回滚**：`git revert <sha>`
- **参考**：`docs/research/21-code-metrics.md` §7

### T05 db 注释无损去折行
- **目标**：`packages/db/src/**` 折到无损形态，净减 ≥105 行（dry run 实测 127）
- **改动范围**：`packages/db/src/**`（排除 `*.test.*` 与 `test-support/**`）的**注释行**；迁移脚本里的版本兼容注释不动
- **依赖**：T04
- **验收**：同 T02 三条（阈值改 ≥105，路径改 `packages/db/src`）
- **回滚**：`git revert <sha>`
- **参考**：`docs/research/21-code-metrics.md` §7

### T06 tools 注释无损去折行
- **目标**：`packages/tools/src/**` 折到无损形态，净减 ≥170 行（dry run 实测 201）
- **改动范围**：`packages/tools/src/**`（排除 `*.test.*` 与 `test-support/**`）的**注释行**；`SAFETY:` / `pi-lens-ignore` 整块不动
- **依赖**：T05
- **验收**：同 T02 三条（阈值改 ≥170，路径改 `packages/tools/src`）
- **回滚**：`git revert <sha>`
- **参考**：`docs/research/21-code-metrics.md` §7

### T07 shared 注释无损去折行
- **目标**：`packages/shared/src/**` 折到无损形态，净减 ≥260 行（dry run 实测 308）
- **改动范围**：`packages/shared/src/**`（排除 `*.test.*` 与 `test-support/**`）的**注释行**
- **依赖**：T06
- **验收**：同 T02 三条（阈值改 ≥260，路径改 `packages/shared/src`）
- **回滚**：`git revert <sha>`
- **参考**：`docs/research/21-code-metrics.md` §7

### T08 desktop 无损去折行并收口 §7
- **目标**：`packages/desktop/src/**` 折到无损形态（净减 ≥35，dry run 实测 42），并把 §7 的预估改成**双口径**：无损上限 ≈2,085 行（≈1.1%）与含删约束的结构上限 ≈8,637 行（≈4.5%），附各包实测
- **改动范围**：`packages/desktop/src/**`（排除 `*.test.*`）的注释行；`docs/research/21-code-metrics.md` §7
- **依赖**：T07
- **验收**：
  1. 同 T02 三条（阈值改 ≥35，路径改 `packages/desktop/src`）
  2. §7 记录无损口径各包实测值，并写明「靠清理代码最多 ≈1.1%，5% 必须删内容」的结论
- **回滚**：`git revert <sha>`
- **参考**：`docs/research/21-code-metrics.md` §7
