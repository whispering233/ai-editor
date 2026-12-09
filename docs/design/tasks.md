# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 client 注释压缩（lib / stores / hooks）
- **目标**：`packages/client/src/{lib,stores,hooks}` 生产代码里 ≥3 行注释块全部压成「一句结论 + 指针」（块内 ≤2 行、文件头 ≤5 行），净减 ≥1,300 行（结构实测 1,798），四条验证命令全绿
- **改动范围**：`packages/client/src/lib/**`、`packages/client/src/stores/**`、`packages/client/src/hooks/**` 的**注释行**；不改代码行、行尾注释与空行
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 全绿（server 的 `webdav.integration` 12 条为已知 Windows 基线红）
  2. `git diff -U0 HEAD -- packages/client/src | grep -E '^[+-]' | grep -vE '^(\+\+\+|---)' | grep -vE '^[+-][[:space:]]*(//|/\*|\*|\*/)' | grep -vE '^[+-][[:space:]]*$'` 输出为空（无代码行、无空行增删）
  3. `git diff --numstat HEAD -- packages/client/src` 的 删 − 增 ≥1,300，且逐文件字符数净减
- **回滚**：`git revert <sha>`（纯注释，无数据迁移）
- **参考**：`docs/research/21-code-metrics.md` §7（判据 + 护栏 + 试点实测四条校准）

### T02 client 注释压缩（components）
- **目标**：`packages/client/src/components/**` 生产代码的 ≥3 行注释块全部压到目标行数（块内 ≤2 行、文件头 ≤5 行），净减 ≥700 行（结构实测 989）
- **改动范围**：`packages/client/src/components/**` 的**注释行**；不改代码行、行尾注释与空行
- **依赖**：T01（同包，避免客户端守卫测试期间交叉）
- **验收**：同 T01 的三条（净减阈值改 ≥700，路径改 `packages/client/src/components`）
- **回滚**：`git revert <sha>`（纯注释，无数据迁移）
- **参考**：`docs/research/21-code-metrics.md` §7

### T03 client 注释压缩（pages 与根文件）
- **目标**：`packages/client/src/pages/**` 与 `packages/client/src/*.ts(x)` 的 ≥3 行注释块压到目标行数，净减 ≥370 行（结构实测 528）
- **改动范围**：`packages/client/src/pages/**`、`packages/client/src/*.ts`、`packages/client/src/*.tsx` 的**注释行**
- **依赖**：T02
- **验收**：同 T01 的三条（净减阈值改 ≥370）
- **回滚**：`git revert <sha>`（纯注释，无数据迁移）
- **参考**：`docs/research/21-code-metrics.md` §7

### T04 server 注释压缩
- **目标**：`packages/server/src/**` 生产代码的 ≥3 行注释块压到目标行数，净减 ≥1,150 行（结构实测 1,637）
- **改动范围**：`packages/server/src/**`（排除 `*.test.*` 与 `test-support/**`）的**注释行**
- **依赖**：T03
- **验收**：同 T01 的三条（净减阈值改 ≥1,150，路径改 `packages/server/src`）
- **回滚**：`git revert <sha>`（纯注释，无数据迁移）
- **参考**：`docs/research/21-code-metrics.md` §7

### T05 db 注释压缩
- **目标**：`packages/db/src/**` 生产代码的 ≥3 行注释块压到目标行数，净减 ≥1,000 行（结构实测 1,424）
- **改动范围**：`packages/db/src/**`（排除 `*.test.*` 与 `test-support/**`）的**注释行**；**迁移脚本里的版本兼容语义注释不算历史痕迹，不得删**
- **依赖**：T04
- **验收**：同 T01 的三条（净减阈值改 ≥1,000，路径改 `packages/db/src`）
- **回滚**：`git revert <sha>`（纯注释，无数据迁移）
- **参考**：`docs/research/21-code-metrics.md` §7（A 档收窄口径）

### T06 tools 注释压缩
- **目标**：`packages/tools/src/**` 生产代码的 ≥3 行注释块压到目标行数，净减 ≥670 行（结构实测 953）
- **改动范围**：`packages/tools/src/**`（排除 `*.test.*` 与 `test-support/**`）的**注释行**；`SAFETY:` / `pi-lens-ignore` 整块不动
- **依赖**：T05
- **验收**：同 T01 的三条（净减阈值改 ≥670，路径改 `packages/tools/src`）
- **回滚**：`git revert <sha>`（纯注释，无数据迁移）
- **参考**：`docs/research/21-code-metrics.md` §7（白名单块）

### T07 shared 注释压缩
- **目标**：`packages/shared/src/**` 生产代码的 ≥3 行注释块压到目标行数，净减 ≥600 行（结构实测 862）
- **改动范围**：`packages/shared/src/**`（排除 `*.test.*` 与 `test-support/**`）的**注释行**
- **依赖**：T06
- **验收**：同 T01 的三条（净减阈值改 ≥600，路径改 `packages/shared/src`）
- **回滚**：`git revert <sha>`（纯注释，无数据迁移）
- **参考**：`docs/research/21-code-metrics.md` §7

### T08 desktop 注释压缩并收口
- **目标**：`packages/desktop/src/**` 的 ≥3 行注释块压到目标行数（净减 ≥110，结构实测 162），并把全仓实测总账回写 §7
- **改动范围**：`packages/desktop/src/**`（排除 `*.test.*`）的注释行；`docs/research/21-code-metrics.md` §7 的实测段
- **依赖**：T07
- **验收**：
  1. 同 T01 的三条（净减阈值改 ≥110，路径改 `packages/desktop/src`）
  2. §7 记录全仓实测净减（= 各卡 `git diff --numstat` 之和），且与 `git log` 里的提交口径一致
- **回滚**：`git revert <sha>`（纯注释，无数据迁移）
- **参考**：`docs/research/21-code-metrics.md` §7「试点实测」
