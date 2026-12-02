# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 JSON 列防御解析收口到单源
- **目标**：`entities.data` / `relation_records.metadata` / `deduction_sessions.anchor`·`params` / `practice_samples.feedback` / `deltas.changes` / `deduction_*` 数组列的 JSON 解析只剩一份实现，各列兜底值不变
- **改动范围**：新增 `packages/db/src/queries/json-columns.ts` + 单测；`queries/{entity,relation,deduction,delta,practice,hook}.ts`；`AGENTS.md`；不改表结构 / API
- **依赖**：无
- **验收**：
  1. `grep -rn 'JSON.parse' packages/db/src/queries` 只剩 `json-columns.ts` 一处（测试除外）
  2. 各列兜底不变：对象列（`metadata` / `anchor` / `params` / `feedback`）非法 → `null`；`entities.data` → `{}`；数组列（`changes` / `candidates` / `chapters`）→ `[]`
  3. `packages/db` 全量测试绿（含既有「坏 JSON 行不打挂读取」用例）；全仓 build/typecheck/lint/knip 绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`backlog.md`「判定重复族」②；`AGENTS.md`「JSON 列一律 text 模式 + 行映射防御解析」
