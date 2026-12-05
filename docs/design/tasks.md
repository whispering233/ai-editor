# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 设定详情引用 chip 过离开守卫
- **目标**：设定详情表单有未保存修改时，点「上级 / 子设定」引用 chip 先确认；取消则留在原设定，确认才跳转。普通左键才拦，修饰键 / 中键照旧开新标签页。
- **改动范围**：`packages/client/src/pages/EntityDetail.tsx`、`packages/client/src/pages/SettingWorkbench.tsx`（返回条的修饰键早退）、新增 `packages/client/src/lib/click.ts` 及其测试；不改服务端，不改 `RefChip` 组件本身。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；`isPlainLeftClick` 真值表覆盖中键与四类修饰键。
  2. 浏览器：设定详情改一个字段 → 点「上级」chip → 出现「放弃未保存的修改？」；取消后 URL 未变，确认后才跳；`Ctrl/Cmd+点击` 不弹框。
  3. 源码断言：`EntityDetail.tsx` 的层级 chip 同时给 `to` 与 `onClick`，且 `onClick` 调用 `confirmLeave`。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` §Components `ref-chip` / `setting-page`「未保存守卫」；`AGENTS.md`「离开守卫」。

### T02 参考资料元信息判脏与守卫
- **目标**：参考资料详情改名称 / 分类 / 标签 / URL 时页头转「编辑中…」（不再显示「已保存」），离开页面先确认；正文自动保存不受影响。
- **改动范围**：`packages/client/src/lib/reference.ts`（新增判脏纯函数）、`packages/client/src/pages/ReferenceDetail.tsx`、对应测试；不改 `EditorToolbar` / `ToolbarSave`（工具条保存仍恒可点）。
- **依赖**：无
- **验收**：
  1. 纯函数用例：`url` 两侧 `trim`、`tags` 两侧走 `parseTagsInput(tagsToInput(...))`、`type` 用 `?? DEFAULT_REFERENCE_TYPE`；存量带尾随空格 / 重复标签的详情进页不判脏。
  2. `pnpm --filter @whispering233/ai-editor-client test` 全绿；源码断言 `ReferenceDetail.tsx` 含 `useUnsavedGuard(metadataDirty`（或等价接线）。
  3. 浏览器：改分类 → 页头「编辑中…」→ 点左栏离开 → 弹确认；取消后仍在本页且改动还在。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` §Components `save-status`「保存按钮的脏门禁」；`AGENTS.md`「离开守卫」。

### T03 详情保存按钮脏门禁
- **目标**：地点 / 伏笔 / 时间点 / 设定 / 大纲节点 / 人物 / 时间轴事件详情（含 `HookPanel` 编辑弹窗）在无未提交修改时保存按钮禁用；有改动即可点。`Ctrl/Cmd+S` 干净态仍提示「没有变更」。
- **改动范围**：`packages/client/src/pages/EntityDetail.tsx`（两套页头）、`OutlineDetail.tsx`、`TimelineDetail.tsx`、`HookPanel.tsx`、`packages/client/src/components/character/character-detail.tsx`（新增 `dirty` prop）及其测试夹具；不改 `ReferenceDetail` / `EditorToolbar`；不改服务端。
- **依赖**：T01（同文件 `EntityDetail`）
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；`CharacterDetailView` 夹具补齐并断言「`dirty=false` → 保存禁用」「`dirty=true` → 可点」。
  2. 源码断言：五处保存按钮的 `disabled` 表达式含 `dirty`（或 `saveDisabled`），`ReferenceDetail` 不在扫描面。
  3. 浏览器：进大纲节点详情不改字段 → 保存灰；改标题 → 可点；干净态按 `Ctrl+S` 仍 toast「没有变更」。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` §Components `save-status`「保存按钮的脏门禁」/ `panel-header` 操作口径。

### T04 设置备份子导航过守卫
- **目标**：设置页「备份」在两个子项间切换时，若当前面板有未保存草稿先确认；点已选中项不弹；跨页意图（`pendingSettingsPane`）仍直接切。
- **改动范围**：`packages/client/src/components/settings/backup-section.tsx`、`packages/client/src/components/settings/settings-leave-guard.test.ts`；不改 `cloud-backup-panel.tsx`。
- **依赖**：无
- **验收**：
  1. `settings-leave-guard.test.ts` 新增源码断言：`backup-section.tsx` 含 `confirmLeave(`。
  2. 浏览器：云端备份表单填一半 → 点「自动备份」→ 弹确认；取消后仍在云端面板且输入还在；点已选中的「云端备份」不弹。
  3. `pnpm --filter @whispering233/ai-editor-client test` 全绿。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` `backup-pane` / `settings-leave-guard`。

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