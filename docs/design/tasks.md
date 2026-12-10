# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

**进度**：无损批 558 + 表化批 283 + 注释 T12 27 行已落袋；注释批余 T07–T11。

**本批目标**：把三个可减量池挖到各自上界；已落袋 841 行，剩余靠 T13（350–420）与注释批（T07–T12）；口径、配比与"为什么不是 5%"见 `docs/research/21-code-metrics.md` §8。**净减一律按 `git diff --numstat` 的本批文件清单汇总、扣空行**；每卡验收 = 本卡净减 ≥ 目标 × 0.8，且 `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 全绿。

### T07 client 注释散文压缩（components + pages）
- **目标**：把 `components/` 与 `pages/` 的纯散文注释块压到「块内 ≤2 行 / 文件头 ≤5 行」；164 块，净减 631 行
- **改动范围**：`packages/client/src/components/**`、`packages/client/src/pages/**`（**只改注释行与空行**）
- **依赖**：无
- **验收**：
  1. 净减 ≥ 505 行
  2. §7 护栏：diff 的 `+`/`-` 侧只有注释行或空行；块内字符数不上升；约束词与指针必留；`pi-lens-ignore` / `SAFETY:` 整块不动
  3. 每批专查「指针是否还在」；全量命令全绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7、§8 批次 3

### T08 client 注释散文压缩（lib + stores + hooks + 根文件）
- **目标**：同 T07，覆盖 `lib/` / `stores/` / `hooks/` / `src` 根文件；130 块，净减 511 行
- **改动范围**：`packages/client/src/lib/**`、`packages/client/src/stores/**`、`packages/client/src/hooks/**`、`packages/client/src/*.ts*`（只改注释行与空行）
- **依赖**：无
- **验收**：净减 ≥ 409 行；其余同 T07
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7

### T09 db 注释散文压缩
- **目标**：`packages/db` 纯散文注释压缩；62 块，净减 353 行
- **改动范围**：`packages/db/src/**`（只改注释行与空行）
- **依赖**：无
- **验收**：净减 ≥ 282 行；其余同 T07
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7

### T10 server 注释散文压缩
- **目标**：`packages/server` 纯散文注释压缩；净减 622 行
- **改动范围**：`packages/server/src/**`（只改注释行与空行）
- **依赖**：无
- **验收**：净减 ≥ 498 行；其余同 T07
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7

### T11 tools + shared 注释散文压缩
- **目标**：tools 309 + shared 371，净减 680 行
- **改动范围**：`packages/tools/src/**`、`packages/shared/src/**`（只改注释行与空行）
- **依赖**：无
- **验收**：净减 ≥ 544 行；其余同 T07
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7

### T13 server 表化池剩余合格块
- **目标**：T04/T05 按新口径留了 71 块 / 705 行未做（块均 10.5 行，≥12 行才划算）；按 setup 分组后做成多张小表，净减 350–420 行
- **改动范围**：`packages/server/src/routes/*.test.ts`（只动 T04/T05 未覆盖的块）+ 复用 `test-support/http-error-table.ts`
- **依赖**：无
- **验收**：
  1. 净减 ≥ 280 行
  2. 等价判据同 T04：`status` / `code` / `msg` / `fields` 一字段一行、不许省；用例名由原 `describe + it 标题` 派生
  3. 块均 <12 行的不硬做（实测净收益 ≈0 或为负）；全量命令全绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §3、§8

## 并行判定

- 可并行：`T04 ∥ T05`（按文件切分，共用 `test-support/http-error-table.ts` 需串行）→ 实为串行；`T05 ∥ T06`（server routes 测试 vs db/client 测试）；`T07 ∥ T08 ∥ T09 ∥ T10 ∥ T11 ∥ T12`（按包 / 目录切开，互不重叠）。
- 必须串行：`T04 → T05`（同一批测试文件、同一个断言助手）。
