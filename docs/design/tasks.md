# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 删除死端点 GET /outline/:nodeId/path
- **目标**：该端点、客户端封装 `getOutlinePath` / `OutlinePathRes`、两处契约条目全部消失；db 内部函数 `getOutlinePathIds` **保持不动**（`compute-state` / `outline-ops` 在用）
- **改动范围**：`server/src/routes/outline.ts` + `outline.test.ts`、`client/src/lib/api.ts` + `api.test.ts`、`docs/api/00-api-index.md`、`docs/api/60-api-outline.md`、`docs/design/backlog.md`
- **依赖**：无
- **验收**：
  1. `grep -rn 'nodeId/path' packages docs` 为 0
  2. `grep -rn 'OutlinePathRes' packages` 为 0，且 `grep -rn 'getOutlinePathIds' packages/*/src` 仍有 db/tools/server 的活引用
  3. `pnpm typecheck` / `pnpm lint` / `pnpm knip` 绿；`server` 的 outline 测试与 `client` 的 api 测试绿
- **回滚**：`git revert <sha>`；无迁移
- **参考**：`docs/design/backlog.md`「死端点 `GET /api/v1/outline/:nodeId/path`」
