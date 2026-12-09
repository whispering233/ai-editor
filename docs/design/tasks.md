# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

**本批目标**：把三个可减量池挖到各自上界，预期 **6,500–7,200 行（3.4%–3.8%）**；口径、配比与"为什么不是 5%"见 `docs/research/21-code-metrics.md` §8。**净减一律按 `git diff --numstat` 的本批文件清单汇总、扣空行**；每卡验收 = 本卡净减 ≥ 目标 × 0.8，且 `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 全绿。

### T01 db 迁移测试管线去重
- **目标**：15 个迁移测试文件里重复的「`CREATE_TABLES_SQL` ≡ 迁移路径」对等断言、全新空库短路、`dirtyTree` fixture 收成一份全局用例（`migrations/index.test.ts` 已用假迁移链覆盖同一管线），净减 300–400 行
- **改动范围**：`packages/db/src/migrations/*.test.ts`；不改迁移实现、不改表结构
- **依赖**：无
- **验收**：
  1. 净减 ≥ 240 行（`git diff --numstat` 扣空行）
  2. 每个被删块在 `migrations/index.test.ts` 有等价覆盖（逐块对照，不留无覆盖删除）
  3. 全量命令全绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §8 批次 1

### T02 测试交叉重复收编
- **目标**：同一份契约在三层各断言一遍的用例收成一处——`projectList` 响应形状三处、字符串上限边界三层、`metadata` 归一三处、RFC 5987 文件名六处、常量与自身字面量对断言的 8 行，净减 150–250 行
- **改动范围**：`packages/shared/src/types/api.test.ts`、`packages/client/src/lib/api.test.ts`、`packages/client/src/lib/relation-metadata.test.ts`、`packages/server/src/routes/{project,practice,relation}.test.ts`、`packages/server/src/routes/export-novel*.test.ts`；不改任何实现
- **依赖**：T03（导出遍历的测试会随之改动，先做实现再做去重）
- **验收**：
  1. 净减 ≥ 120 行
  2. 删掉的每条断言在保留侧逐字仍在（不复述、不弱化成"存在即可"）
  3. 全量命令全绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §8 批次 1

### T03 整本导出「树 → 卷/章」三份合一份
- **目标**：md / TXT / EPUB / DOCX 四条导出各自的「树 → 卷章序列」遍历收成 shared 的一份纯函数（章区间过滤已单源，遍历尚未），净减 100–150 行
- **改动范围**：`packages/shared/src/utils/{novel,epub,docx}-export.ts`、`packages/server/src/routes/project.ts`、对应 `.test.ts`；不改导出格式与下载响应头
- **依赖**：无
- **验收**：
  1. 净减 ≥ 80 行
  2. 导出产物字节不变（四个端点的既有测试断言一字不改）
  3. 全量命令全绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §8 批次 1、`docs/api/10-api-project.md`

### T04 server 纯协议用例表化 A
- **目标**：`server/src/routes/` 里「只断言 4xx 状态或错误码、不读任何 DB/文件状态」的用例改写成「端点表 + 断言助手 + `it.each`」，前半约 130 块，净减 1,480 行
- **改动范围**：`packages/server/src/routes/*.test.ts`（按文件切分，与 T05 不重叠）；可新增 `packages/server/src/test-support/http-error-table.ts`；不改路由实现
- **依赖**：T02
- **验收**：
  1. 净减 ≥ 1,180 行
  2. 表行与原块等价：`status` / `code` / `msg` / `fields` 一字段一行、不许省；用例名由原 `describe + it 标题` 派生
  3. 独立 oracle 抽查 20% 的块逐块对照，零缺字段
  4. 全量命令全绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §3、§8 批次 2

### T05 server 纯协议用例表化 B
- **目标**：同 T04，覆盖剩余约 131 块，净减 1,450 行
- **改动范围**：`packages/server/src/routes/*.test.ts`（T04 未覆盖的文件）
- **依赖**：T04
- **验收**：同 T04（净减门槛 ≥ 1,160 行）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §3、§8 批次 2

### T06 db / client 纯协议用例表化
- **目标**：db 3 块 + client 2 块（合计 59 行）按同一张表化口径收掉，净减 40 行
- **改动范围**：`packages/db/src/**/*.test.ts`、`packages/client/src/**/*.test.ts`（仅协议块）
- **依赖**：T02
- **验收**：净减 ≥ 32 行；等价判据同 T04；全量命令全绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §3

### T07 client 注释散文压缩（components + pages）
- **目标**：把 `components/` 与 `pages/` 的纯散文注释块压到「块内 ≤2 行 / 文件头 ≤5 行」，净减 1,013 行
- **改动范围**：`packages/client/src/components/**`、`packages/client/src/pages/**`（**只改注释行与空行**）
- **依赖**：无
- **验收**：
  1. 净减 ≥ 810 行
  2. §7 护栏：diff 的 `+`/`-` 侧只有注释行或空行；块内字符数不上升；约束词与指针必留；`pi-lens-ignore` / `SAFETY:` 整块不动
  3. 每批专查「指针是否还在」；全量命令全绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7、§8 批次 3

### T08 client 注释散文压缩（lib + stores + hooks + 根文件）
- **目标**：同 T07，覆盖 `lib/` / `stores/` / `hooks/` / `src` 根文件，净减 423 行
- **改动范围**：`packages/client/src/lib/**`、`packages/client/src/stores/**`、`packages/client/src/hooks/**`、`packages/client/src/*.ts*`（只改注释行与空行）
- **依赖**：无
- **验收**：净减 ≥ 338 行；其余同 T07
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7

### T09 db 注释散文压缩
- **目标**：`packages/db` 纯散文注释压缩，净减 428 行
- **改动范围**：`packages/db/src/**`（只改注释行与空行）
- **依赖**：无
- **验收**：净减 ≥ 342 行；其余同 T07
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7

### T10 server 注释散文压缩
- **目标**：`packages/server` 纯散文注释压缩，净减 661 行
- **改动范围**：`packages/server/src/**`（只改注释行与空行）
- **依赖**：T03（`routes/project.ts` 的实现改动先落地）
- **验收**：净减 ≥ 529 行；其余同 T07
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7

### T11 tools + shared 注释散文压缩
- **目标**：两个包的纯散文注释压缩，净减 551 行
- **改动范围**：`packages/tools/src/**`、`packages/shared/src/**`（只改注释行与空行）
- **依赖**：无
- **验收**：净减 ≥ 441 行；其余同 T07
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7

### T12 desktop + agent 注释散文压缩
- **目标**：两个包的纯散文注释压缩，净减 25 行
- **改动范围**：`packages/desktop/src/**`、`packages/agent/src/**`（只改注释行与空行）
- **依赖**：无
- **验收**：净减 ≥ 20 行；其余同 T07
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7

## 并行判定

- 可并行：`T01 ∥ T03`（无交集）；`T05 ∥ T06`（server routes 测试 vs db/client 测试）；`T07 ∥ T08 ∥ T09 ∥ T10 ∥ T11 ∥ T12`（按包/目录切开，注释卡互不重叠）。
- 必须串行：`T03 → T02 → T04 → T05`（同一批测试文件逐层改）；`T03 → T10`（`routes/project.ts`）。
