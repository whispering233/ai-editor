# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T05 坏 project.json 不锁书架
- **目标**：某个 `project.json` 损坏时，`GET /project/list` 仍 200 并列出其余工作区；根首页两分区之上显示一条可重试的提示，列出坏书目录。
- **改动范围**：`packages/shared/src/types/api.ts`（`projectListResSchema` + 根类型）、`packages/server/src/workspace.ts`、`packages/server/src/routes/project.ts`（仅 list）、`packages/client/src/lib/api.ts`（`ProjectList` 镜像）、`packages/client/src/pages/Dashboard.tsx`（含把现有书架失败面换成 `ErrorBanner`）、`packages/server/src/routes/project.test.ts`；不含 `findBookDirById`（云端恢复面，另条已登记）。
- **依赖**：无
- **验收**：
  1. 服务端用例：`books/` 放一本坏 JSON 的书 → 200，`books` 不含它、`unreadable` 含目录名，其余书照常；更新 `project.test.ts` 的整份 `toEqual`（漏加 `unreadable` 会红）。
  2. 客户端渲染断言：`unreadable` 非空渲染目录名与重试入口；为空不渲染。
  3. 浏览器：手改一本 `project.json` 为坏 JSON → 重载根首页 → 其余书可打开、顶部有提示；修好后点重试提示消失。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/api/10-api-project.md` GET /project/list；`docs/ui/DESIGN.md` 根首页「读不出的工作区」。

### T06 rename 后 lastProject 跟随
- **目标**：重命名当前工作区成功后，`<创作根>/.ai-editor/config.json` 的 `lastProject` 指向新目录；重启直达改名后的书。
- **改动范围**：`packages/server/src/routes/project.ts`（rename 成功分支）、`packages/server/src/routes/project.test.ts`。
- **依赖**：T05（同文件 `routes/project.ts`，文件级串行）
- **验收**：
  1. 服务端用例：open → rename → 读 `config.json`，`lastProject` 等于新目录；rename 因目标已存在失败时 `lastProject` 不变。
  2. `pnpm --filter @whispering233/ai-editor-server test` 全绿。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/api/20-api-backup.md` POST /project/rename；`docs/design/config.md`。