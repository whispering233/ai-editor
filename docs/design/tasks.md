# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

#### 批次说明：减代码治理（口径 = 仓库 ts/tsx 194,115 行，5% = 9,706 行）

- 装配约定与边界见 `docs/design/build.md`「测试装配（test-support）」；延后手段与已否决项见 `docs/design/backlog.md`「减代码治理」。
- 度量：每卡以 `git diff --numstat` 按本卡文件清单汇总（净减 = 删 − 增），并核对「同一 `it` 的 `expect` 序列不变」。
- 统一验收命令：`pnpm -r build && pnpm typecheck && pnpm --filter <包名> test && pnpm lint`（包名逐字：`@whispering233/ai-editor-{server,db,tools,client,agent,shared}`）。
- 串行链：无（`T09` / `T10` / `T11` 改动范围互不相交）；`T12` 恒末位。
- 可并行组（改动范围无交集）：`{T09, T10, T11}`。
- 子代理在临时 worktree 执行时开局必做：`node_modules` 若是符号链接先删（Windows junction 用 `cmd //c rmdir`）→ `pnpm install --offline --frozen-lockfile` → `pnpm -r build` → 基线测试绿后再动手（见 `backlog.md`「开发环境」）。
- **门槛已按实测校准**：本批次前 8 张卡的门槛累计被打回 7 次（结构重复 ≈ 可搬量 3 倍），故余下三卡的门槛已预先打折，不再按「结构重复行数」定。

### T09 client 同族合并
- **目标**：两个 filter control、Practice/Free 详情壳、两个 create-*-dialog 合并，净减 ≥220 行
- **改动范围**：`packages/client/src/components/{outline,outline-canvas,practice,ui}/**`、`packages/client/src/pages/{Practice,Free,PracticeDetail,FreeDetail}.tsx` + 对应测试
- **依赖**：无（T08 已落地）
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿，用例数不减
  2. 本卡文件清单净减 ≥220（若实测天花板更低，先报数再裁，**不许**删注释或改断言凑数）
  3. `FeedbackCardView` 下沉为独立组件，`FreeDetail` 不再跨页 import `PracticeDetail`
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md#测试装配test-support`

### T10 非 client 同族收编
- **目标**：`server` / `tools` / `db` 的 proposal·executor·route 同形段收编，净减 ≥200 行
- **改动范围**：`packages/{server,tools,db}/src/**`（非测试文件）；不碰 `*.test.ts`
- **依赖**：无（与测试迁移卡不共享文件；改 `src` 后必须 `pnpm -r build`）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm -r test` 全绿（server 唯一允许的既有红 = `webdav.integration` 12 条）
  2. 本卡文件清单净减 ≥200（**原定 ≥400 已按实测下调**：前 8 卡的倍率 1.5–3×；实测天花板更低时先报数再裁）
  3. 收编后每个共享函数的参数里不出现「决定走哪条路」的布尔 / 枚举开关；**零行为变更**（同输入同输出，不加缓存、不改时序）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md#测试装配test-support`

### T11 测试体内助手（第一批）
- **目标**：server 测试体内「信封断言 / CRUD 往返」抽成助手，净减 ≥250 行（≤10 个文件）
- **改动范围**：`packages/server/src/{routes,cloud}/**/*.test.ts` 中不超过 10 个文件 + `packages/server/src/test-support/**`
- **依赖**：无（`T02`/`T03` 已落地）
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-server test` 全绿且 `it(` 数量不减
  2. 本卡文件清单净减 ≥250（**原定 ≥700 已按实测下调**；DAMP 边界：只搬与所测行为无关的步骤）
  3. 文档逐字键集表与端点点位清单仍留在用例文件内（未搬进 harness）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md#测试装配test-support`、`docs/design/backlog.md#减代码治理2026-12-调研登记未排期`

### T12 收口度量与门槛判定
- **目标**：给出本批次累计净减与重复率新基线，判定是否需要启用 backlog 的补足候选
- **改动范围**：`docs/design/backlog.md`（更新基线数字与结论）；无代码改动
- **依赖**：T09–T11
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 全绿
  2. 报告累计净减（各卡 numstat 求和）与 `jscpd` / `knip` 新基线（两者分别记，不合成单一百分比）
  3. 累计 < 9,706 时写明缺口与下一步候选（引用 backlog，不擅自开工）
- **回滚**：docs-only，`git revert <sha>`；无数据迁移
- **参考**：`docs/design/backlog.md#减代码治理2026-12-调研登记未排期`
