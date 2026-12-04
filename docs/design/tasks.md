# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T02 单实例唤起

- **目标**：重复启动不再开第二个窗口，而是唤起已有窗口；第二个实例立即退出、不再占用端口段。
- **改动范围**：`packages/desktop/src/main.ts`。
- **依赖**：无
- **验收**：
  1. 拿不到 `requestSingleInstanceLock()` 时立即退出且不建窗（该申请在 `whenReady` 之前）；`second-instance` 里唤起已有窗口（`restore()` + `focus()`）。
  2. `pnpm --filter ai-editor-desktop test` 与 `pnpm typecheck` 全绿。
  3. 真机 dev 态：第二次启动不新开窗口，已有窗口被提到前台，日志里有对应一行。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/50-desktop.md` §1（「单实例」行）。