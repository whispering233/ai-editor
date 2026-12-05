# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T06 rename 后 lastProject 跟随
- **目标**：重命名当前工作区成功后，`<创作根>/.ai-editor/config.json` 的 `lastProject` 指向新目录；重启直达改名后的书。
- **改动范围**：`packages/server/src/routes/project.ts`（rename 成功分支）、`packages/server/src/routes/project.test.ts`。
- **依赖**：T05（同文件 `routes/project.ts`，文件级串行）
- **验收**：
  1. 服务端用例：open → rename → 读 `config.json`，`lastProject` 等于新目录；rename 因目标已存在失败时 `lastProject` 不变。
  2. `pnpm --filter @whispering233/ai-editor-server test` 全绿。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/api/20-api-backup.md` POST /project/rename；`docs/design/config.md`。