# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

#### 批次说明：减代码治理（口径 = 仓库 ts/tsx 194,115 行，5% = 9,706 行）

- 装配约定与边界见 `docs/design/build.md`「测试装配（test-support）」；延后手段与已否决项见 `docs/design/backlog.md`「减代码治理」。
- 度量：每卡以 `git diff --numstat` 按本卡文件清单汇总（净减 = 删 − 增），并核对「同一 `it` 的 `expect` 序列不变」。
- 统一验收命令：`pnpm -r build && pnpm typecheck && pnpm --filter <包名> test && pnpm lint`（包名逐字：`@whispering233/ai-editor-{server,db,tools,client,agent,shared}`）。
- 串行链：`T03 → T11`、`T04 → T05`、`T08 → T09`；`T12` 恒末位。
- 可并行组（改动范围无交集）：`{T03, T04, T06, T08}`；`T10` 改生产代码，单独一轮带审阅。
- 子代理在临时 worktree 执行时开局必做：`node_modules` 若是符号链接先删（Windows junction 用 `cmd //c rmdir`）→ `pnpm install --offline --frozen-lockfile` → `pnpm -r build` → 基线测试绿后再动手（见 `backlog.md`「开发环境」）。

### T03 server cloud / backup / index 迁移
- **目标**：`packages/server/src/{cloud/**,backup.test.ts,index.test.ts}` 改走 harness，并把假 WebDAV 替身与「裸 ProjectContext + 三文件」夹具收进 `test-support`，净减 ≥150 行
- **改动范围**：上述测试文件 + `packages/server/src/test-support/**`（新增 cloud 夹具模块）；不碰生产代码
- **依赖**：无（harness 基座已落地）
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-server test` 全绿（除 `webdav.integration` 的既有 12 条）
  2. 本卡文件清单净减 ≥150（**原定 ≥350 已作废**：harness 入口打不到这批文件的装配面——它们不用 HOME 沙箱 / HTTP app / `bootTestServer`；剩下的「重复」是用例级夹具数据，属 DAMP 保留）
  3. 假 WebDAV 替身抽取后行为逐字一致（同样的 handler 与失败路径），且无 `{mode, failAt}` 类开关参数；`webdav.integration` 的平台跳过口径不变
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md#测试装配test-support`

### T04 db `test-support` 与迁移
- **目标**：`packages/db/src/test-support/` 提供 `useTempDb()`（`openDatabase` + `afterEach` 关闭与清理）+ 可收编的**机制**助手（读结构的 `tableStructure` / `columnNames` / `entityCount`），迁移/查询测试改用它，净减 ≥350 行
- **改动范围**：`packages/db/src/test-support/**`、`packages/db/tsconfig.json`、`packages/db/src/**/*.test.ts`
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm --filter @whispering233/ai-editor-db test` 全绿
  2. 本卡文件清单净减 ≥350（**原定 ≥900 已作废**：db 测试 9,817 行里装配样板只有 444 行，差口全在 `it` 体内的场景/断言；按「机制可搬、期望值不可搬」实测上限 ≈390）
  3. 迁移用例仍直用 `openDatabase` + `setUserVersion`（`openProjectDatabase` 是 server 的打开管道，db 包不得依赖它）；**直接进 `expect(...)` 的期望值常量不得搬进 harness**（否则改表结构变成改常量后全绿）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md#测试装配test-support`

### T05 tools `test-support` 与迁移
- **目标**：`packages/tools/src/test-support/` + executor/proposal/query/analysis 测试迁移，净减 ≥1,200 行
- **改动范围**：`packages/tools/src/test-support/**`、`packages/tools/tsconfig.json`、`packages/tools/src/**/*.test.ts`
- **依赖**：T04
- **验收**：
  1. `pnpm -r build && pnpm --filter @whispering233/ai-editor-tools test` 全绿
  2. 本卡文件清单净减 ≥1,200
  3. 测试仍经 `@whispering233/ai-editor-db` 的 dist 消费，不 import db 的 `src`
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md#测试装配test-support`

### T06 agent + shared `test-support` 与迁移
- **目标**：两包 harness + 测试迁移，合计净减 ≥300 行
- **改动范围**：`packages/agent/src/test-support/**`、`packages/shared/src/test-support/**`、两包 `tsconfig.json`、两包 `src/**/*.test.ts`
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm --filter @whispering233/ai-editor-agent test && pnpm --filter @whispering233/ai-editor-shared test` 全绿
  2. 两包本卡文件合计净减 ≥300（**原定 ≥400 已作废**：两包机械去重实测只有 72 行、跨文件克隆仅 1 对；400 需把 176 处 `expect(...safeParse(...).success...)` 改写，超出口径）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md#测试装配test-support`

### T08 client 叶子收编
- **目标**：`CustomFieldsEditor`（2 份）、`OutlineNodeSelect`（4 份）、`parse*RailLayout`（3 份）收成单源，净减 ≥180 行
- **改动范围**：`packages/client/src/components/ui/**`、`packages/client/src/lib/**`、`packages/client/src/hooks/use-{outline,setting,deduction}rail.ts`、`packages/client/src/pages/{EntityDetail,HookPanel,Timeline,TimelineDetail}.tsx`、`packages/client/src/components/character/character-detail.tsx` + 对应测试
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` + `pnpm typecheck` 全绿
  2. 本卡文件清单净减 ≥180
  3. 三个 rail 的 `parse*RailLayout` 口径测试保持通过（字段缺省 / 越界夹逼不变）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md#测试装配test-support`

### T09 client 同族合并
- **目标**：两个 filter control、Practice/Free 详情壳、两个 create-*-dialog 合并，净减 ≥220 行
- **改动范围**：`packages/client/src/components/{outline,outline-canvas,practice,ui}/**`、`packages/client/src/pages/{Practice,Free,PracticeDetail,FreeDetail}.tsx` + 对应测试
- **依赖**：T08
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿
  2. 本卡文件清单净减 ≥220
  3. `FeedbackCardView` 下沉为独立组件，`FreeDetail` 不再跨页 import `PracticeDetail`
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md#测试装配test-support`

### T10 非 client 同族收编
- **目标**：`server` / `tools` / `db` 的 proposal·executor·route 同形段收编，净减 ≥400 行
- **改动范围**：`packages/{server,tools,db}/src/**`（非测试文件）；不碰 `*.test.ts`
- **依赖**：无（与测试迁移卡不共享文件；改 `src` 后必须 `pnpm -r build`）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm -r test` 全绿
  2. 本卡文件清单净减 ≥400
  3. 收编后每个共享函数的参数里不出现「决定走哪条路」的布尔 / 枚举开关
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md#测试装配test-support`

### T11 测试体内助手（第一批）
- **目标**：server 测试体内「信封断言 / CRUD 往返」抽成助手，净减 ≥700 行（≤10 个文件）
- **改动范围**：`packages/server/src/{routes,cloud}/**/*.test.ts` 中不超过 10 个文件 + `packages/server/src/test-support/**`
- **依赖**：T02、T03
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-server test` 全绿且 `it(` 数量不减
  2. 本卡文件清单净减 ≥700
  3. 文档逐字键集表与端点点位清单仍留在用例文件内（未搬进 harness）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md#测试装配test-support`、`docs/design/backlog.md#减代码治理2026-12-调研登记未排期`

### T12 收口度量与门槛判定
- **目标**：给出本批次累计净减与重复率新基线，判定是否需要启用 backlog 的补足候选
- **改动范围**：`docs/design/backlog.md`（更新基线数字与结论）；无代码改动
- **依赖**：T01–T11
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 全绿
  2. 报告累计净减（各卡 numstat 求和）与 `jscpd` / `knip` 新基线（两者分别记，不合成单一百分比）
  3. 累计 < 9,706 时写明缺口与下一步候选（引用 backlog，不擅自开工）
- **回滚**：docs-only，`git revert <sha>`；无数据迁移
- **参考**：`docs/design/backlog.md#减代码治理2026-12-调研登记未排期`
