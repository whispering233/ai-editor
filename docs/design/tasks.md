# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 离开守卫：fragment 导航的 popstate 不得触发第二次确认

- **目标**：dirty 页面点左栏导航离开、确认后，**目标页上不再残留第二个确认框**（设置页与调试页各复验一次）；浏览器后退的守卫行为不变
- **改动范围**：`packages/client/src/lib/back-guard.ts`、`packages/client/src/hooks/use-back-guard.ts`、`packages/client/src/lib/back-guard.test.ts`；不改 `leave-guard.ts` 与各页面
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test -- back-guard` 全绿，新增用例：popstate 时 URL 已变（fragment 导航）→ 不确认、不消费哨兵、不动历史；在途期间再退一格仍记 stale（确认后不再 back）
  2. `pnpm typecheck` / `pnpm lint` 绿；client 全量测试全绿
  3. 真实浏览器：设置页与调试页各一次「dirty → 点左栏写作 → 确认」后，目标页 `.ant-modal` 数量为 0
- **回滚**：`git revert <sha>`；纯客户端逻辑，无数据迁移
- **参考**：`docs/design/backlog.md`「离开守卫在点左栏导航离开时留下第二个确认框」、`docs/ui/DESIGN.md` `settings-leave-guard`

下一批候选从 `docs/design/backlog.md` 取；排期时按 `AGENTS.md`「任务卡片规则」补全六字段（目标 / 改动范围 / 依赖 / 验收 / 回滚 / 参考）并分配编号（从 `T01` 起，已删编号不复用）。
