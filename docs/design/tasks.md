# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 关系写入不变式下沉到 db.createRelation
- **目标**：`add_relation` 执行器再也造不出「一个事件挂两个时间点」或「设定层级成环」；两条不变式只在 db 层实现一次
- **改动范围**：`packages/db/src/queries/relation.ts`、`packages/server/src/routes/relation.ts`、`packages/db/src/queries/relation.test.ts`、`packages/tools/src/executor/relation.test.ts`、`AGENTS.md`；不改 API 契约
- **依赖**：无
- **验收**：
  1. db 层单测：`createRelation` 建第二个 `occurs_at` → `EVENT_ALREADY_MOUNTED`；`setting→setting` 自指/成环 → `SETTING_CYCLE`；同三元组重复仍是 `RELATION_EXISTS`（判重先行）
  2. 执行器单测：`add_relation` 重复挂载/成环均抛错且不落库（证明绕过路径已封）
  3. `packages/server` 既有 `relation.test.ts` 的 409 `EVENT_ALREADY_MOUNTED` / 400 `VALIDATION_ERROR` 断言不变
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`backlog.md`「关系写入不变式只挂在 HTTP 路由」
