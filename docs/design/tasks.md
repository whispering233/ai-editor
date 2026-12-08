# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 启动不再自动打开浏览器
- **目标**：所有形态启动服务后都不拉起系统浏览器，终端打印 `http://127.0.0.1:<实际端口>`；`StartServerOptions.openBrowser` 与 `openBrowserUrl` 不再存在。
- **改动范围**：`packages/server/src/index.ts`、`packages/server/src/index.test.ts`、`packages/desktop/src/main.ts`、`scripts/start-test-install.mjs`（注释）；端口分段与 +1 逻辑不动。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-server test` 全绿；`index.test.ts` 不再传 `openBrowser`。
  2. `grep -rn "openBrowser" packages scripts --include=*.ts --include=*.mjs` 零命中（`dist/` 除外）。
  3. 生产态启动一次：终端打印地址；`grep -rn "cmd /c start\|xdg-open" packages/server/src` 零命中。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/build.md` §绑定与访问；`README.md` §快速开始。

### T02 设定树折叠态按书持久化
- **目标**：设定页折叠若干节点后切到其他页面再回来，折叠状态保持；筛选生效时命中分支强制展开且禁拖拽，退出筛选恢复用户折叠态。
- **改动范围**：`packages/client/src/components/entity/setting-rail.tsx`、新增纯函数模块（可与 `packages/client/src/lib/setting-tree.ts` 同处或新文件）与其测试；不改 `hooks/use-setting-rail.ts`（rail 宽度 / 两档收起存储不动）。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 绿；新增用例覆盖「坏值回退全展开 / 已删节点剪枝 / 筛选强制展开」。
  2. 浏览器实测：折叠 A → 切到大纲 → 回设定，A 仍折叠；输入搜索词后命中可见；清空搜索后 A 仍折叠。
  3. localStorage 只写当前书的 `ai-editor:setting-tree:{projectId}`；删除节点后重载，该 id 不再出现在存储里。
- **回滚**：`git revert <sha>`；本机偏好，无数据迁移。

### T03 回收站全部清空
- **目标**：回收站可一键清空实体与大纲节点两侧，接口返回实际清除数量；空回收站返回 `{purgedEntities:0,purgedNodes:0}`。
- **改动范围**：`packages/db/src/queries/outline-ops.ts`（批量删除 helper）、`packages/server/src/routes/trash.ts`、`packages/server/src/routes/trash.test.ts`、`packages/shared/src/types/api.ts`（响应类型）、`packages/client/src/lib/api.ts`、`packages/client/src/pages/Trash.tsx`。
- **依赖**：无
- **验收**：
  1. 服务端测试：空列表 → 200 `{purgedEntities:0,purgedNodes:0}`；一个软删卷挂两个软删章 → 一次清空后 `purgedNodes` 含子树、`outline.json` 里整棵消失；未软删对象不受影响。
  2. `pnpm typecheck` 与 `pnpm --filter @whispering233/ai-editor-server test` 绿。
  3. 浏览器实测：列表为空时「全部清空」disabled；有数据时确认框显示两侧数量，确认后列表变空态、不跳转。
- **回滚**：`git revert <sha>`；物理删除不可逆，回滚只恢复代码。
- **参考**：`docs/api/70-api-trash.md` §POST /trash/clear；`docs/ui/DESIGN.md` §回收站。

### T04 Ctrl/Cmd+S 只保存
- **目标**：任意页面按 Ctrl/Cmd+S 只触发页面保存，不产生 `.backups/` 条目、不触发云端推送；无保存动作的页面只拦浏览器默认行为。
- **改动范围**：`packages/client/src/lib/save-shortcut.ts`、`packages/client/src/hooks/use-save-archive.ts`（删除）、`packages/client/src/lib/shortcut-archive.ts` 与其测试（删除）、`packages/client/src/components/AppShell.tsx`、`packages/client/src/lib/save-shortcut.test.ts`。
- **依赖**：无（与 T03 无文件交集）
- **验收**：
  1. `grep -rn "registerArchiveHandler\|useSaveArchive\|shortcut-archive" packages/client/src` 零命中。
  2. `pnpm --filter @whispering233/ai-editor-client test` 绿；`save-shortcut.test.ts` 断言「保存后不调用备份端点」。
  3. 浏览器实测：写作页改一字按 Ctrl+S → 只有「已保存」toast；设置页备份列表不新增条目。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` §设置页「快捷键」区；`docs/design/40-cloud-sync.md` 触发表。

### T05 书级三字段与提示注入
- **目标**：`GET /project/config` 返回 `storyConcept` / `premise` / `logline`（缺省空串）；PUT 按各上限校验、仅 `logline` / `premise` 值变化时 409 并释放运行时；系统提示按「logline → premise」固定顺序追加，空值不加字节；仅小说工作区可写。
- **改动范围**：`packages/shared/src/constants/project.ts`、`packages/shared/src/types/project.ts`、`packages/shared/src/types/api.ts`、`packages/shared/src/utils/mapping.ts` 与其测试；`packages/agent/src/runtime/resources.ts`、`packages/agent/src/runtime/project-runtime.ts` 与装配测试；`packages/server/src/routes/project.ts`、`packages/server/src/chat-runtime.ts`、`packages/server/src/routes/chat.ts`、`packages/server/src/routes/project.test.ts`。
- **依赖**：无
- **验收**：
  1. 服务端测试：三键缺省 → 空串；各自越界 → 400；练习工作区 → 400；有在途流且 `logline` 值变化 → 409，仅改 `storyConcept` → 200。
  2. 装配测试：两字段都有时顺序固定；都为空时 system prompt 与无字段时逐字节相同；同一内容两次装配逐字节相同。
  3. `pnpm --filter @whispering233/ai-editor-shared test`、`pnpm --filter @whispering233/ai-editor-agent test`、`pnpm --filter @whispering233/ai-editor-server test` 全绿。
- **回滚**：`git revert <sha>`；新增键读侧缺省，无迁移。
- **参考**：`docs/design/10-data-model.md` §17；`docs/design/20-context.md` §4；`docs/api/10-api-project.md`；`docs/db/40-db-files.md`。

### T06 项目概览页重做
- **目标**：`#/overview` 按单栅格 bento 呈现（故事卡 + 继续写作 + 最近会话 + 一行状态计数），页头常驻；故事卡编辑保存只发变更键；未保存时页内出口先确认。
- **改动范围**：`packages/client/src/pages/Dashboard.tsx`、新增 `packages/client/src/lib/overview.ts`、`packages/client/src/components/overview/*`、相关测试；复用 `lib/writing.ts` 的 `resolveWritingTarget`，不改该文件。
- **依赖**：T05
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 绿；新增纯函数用例覆盖「状态行条目 / 会话截断 / 只发生变更键的 payload」。
  2. 浏览器实测（小说工作区，1280 与 1440 宽）：三列无空格、页头滚动时不动；只改「一句话主线」→ 请求体只含该键；未保存时点「继续写作」先弹确认。
  3. 空书：故事卡可编辑、「继续写作」disabled、底部统计行全 0。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` §项目概览页；`docs/design/10-data-model.md` §17；`docs/research/13-overview-page.md`。
