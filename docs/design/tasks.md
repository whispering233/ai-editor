# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 会话列表去 O(N²)

- **目标**：`GET /chat/sessions` 与 `/context/sessions` 的列表摘要不再按会话重扫目录；120 会话从秒级降到线性。
- **改动范围**：`packages/agent/src/runtime/sessions.ts`、`packages/server/src/routes/{chat,context}.ts`、`packages/agent/src/runtime/sessions.test.ts`；不改 API 契约、不改可见消息数口径。
- **依赖**：无
- **验收**：
  1. 摘要函数接收 `SessionInfo`，只用 `info.path` 打开会话（禁止再 `findProjectSession` 扫目录）；可见消息数仍从 `getBranch()` 算，禁用 `SessionInfo.messageCount`；`sessions.test.ts` 现有 messageCount / lastMessage 断言保留（只改调用形态，不改期望值）。
  2. 单测断言 N 个会话时 `SessionManager.list` 只被调用 1 次；`pnpm --filter @whispering233/ai-editor-agent test` 绿。
  3. 本机 120 会话夹具列表耗时 < 500ms，命令与数字记入 commit message（不作断言）。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/30-agent-loop.md` 会话列表口径、`AGENTS.md`「pi 会话侧口径」。

### T02 备份落盘原子化

- **目标**：主备 / 云端留档 / 拉取落盘三处不再直写最终文件名；半截 zip 不进入 `.backups/`。
- **改动范围**：`packages/server/src/backup.ts`、`packages/server/src/cloud/sync.ts`、对应测试；不改 API 与包格式。
- **依赖**：无
- **验收**：
  1. 三处写入统一调用已导出的 `writeRawBackupFile`（原子写、同名保留），生产路径不再有 `writeFileSync` 直写 `.backups/`。
  2. 拉取份仍用 `validateBackupPackage` 校验，失败 unlink；单测覆盖截断 / 非法 zip 不留下可选备份。
  3. `pnpm --filter @whispering233/ai-editor-server test` 绿（已知 WebDAV 环境红除外）。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/10-data-model.md` §11、`docs/design/40-cloud-sync.md` §4。

### T03 旁支 continuable

- **目标**：末端是 toolResult 的旁支不再显示「可继续」；预览保持可用。
- **改动范围**：`packages/shared/src/types/api.ts`、`packages/agent/src/runtime/sessions.ts`、`packages/server/src/routes/chat.ts`、`packages/client/src/components/chat/ChatPanel.tsx`、对应测试；不改会话文件。
- **依赖**：T01（同文件串行）
- **验收**：
  1. `buildBranchPoints` 为每条 alternative 输出 `continuable`（判据与 `assertBranchContinuable` 同源）；toolResult 末端的 leaf 仍可预览、但 `continuable=false`。
  2. `/messages` 与 `/branches` 响应含该字段，shared schema 同步；服务端 400 兜底不变。
  3. 客户端 SSR：`continuable=false` 时「从这条分支继续」disabled + title，预览入口仍可用。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/30-agent-loop.md` §6、`docs/api/80-api-chat.md`。

### T04 停止按钮可访问名

- **目标**：流式态的停止按钮有可访问名。
- **改动范围**：`packages/client/src/components/chat/ChatPanel.tsx`、对应 SSR 测试；`docs/ui/DESIGN.md` 已写。
- **依赖**：T03（同文件串行）
- **验收**：
  1. `Sender` 的 `suffix` 在流式时渲染 `components.LoadingButton` 并带 `aria-label` / `title`「停止生成」，非流式回 `ori`；不自绘停止按钮。
  2. SSR 断言可访问名存在；`pnpm --filter @whispering233/ai-editor-client test` 绿。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` `chat-stop`。

### T05 开发态创作根

- **目标**：`AI_EDITOR_PROJECT_ROOT` 在开发态生效，优先级 argv > env > cwd；生产 / 桌面忽略。
- **改动范围**：`packages/server/src/index.ts`（抽纯函数）、`packages/server/src/index.test.ts`、`docs/design/build.md` 已写。
- **依赖**：无
- **验收**：
  1. 纯函数真值表覆盖 argv / env / cwd / 空串 / 相对路径；空串按未设置处理。
  2. `AI_EDITOR_PROJECT_ROOT=<绝对路径> pnpm dev` 启动日志显示该书库；相对路径被拒绝并给出可读提示（不静默落到 `packages/server/...`）。
  3. 生产态设置该变量不改变 cwd 行为。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/build.md`。

### T06 迁移 016 结构对照

- **目标**：空库与迁移路径建出的推演三表结构一致。
- **改动范围**：`packages/db/src/migrations/016_deduction.test.ts`（新增）；不改结构。
- **依赖**：无
- **验收**：
  1. 新测试对照 `tables.ts` 的三表列 / 索引与迁移路径结构，覆盖列序与「无索引」断言。
  2. 故意在 `tables.ts` 改一列时该测试变红（手动记录）。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/db/30-db-deduction.md`、`015_document_snapshots.test.ts` 的对照形状。

### T07 Content-Disposition 单源

- **目标**：五个下载端点共用一个纯函数，`'()*` 正确转义。
- **改动范围**：`packages/shared/src/utils/file-name.ts`（新增 `attachmentDisposition`）、`packages/server/src/routes/project.ts` ×5、shared / server 测试；`docs/api/10-api-project.md` 已写。
- **依赖**：无
- **验收**：
  1. 纯函数对 `我的书(二)` / `张三's` / 中文 + 扩展名生成合法 RFC 5987 头；`'` `(` `)` `*` 额外转义。
  2. 五个端点响应头与现有客户端解析兼容（产物文件名不变）。
  3. `pnpm --filter @whispering233/ai-editor-shared test` 与 server 测试绿。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/api/10-api-project.md`。

### T08 分析器全量扫描 + 关系矛盾 severity

- **目标**：体检与 AI 工具不再被列表 200 上限截断；`detect_conflicts` 输出 `rule` / `severity`；排序码元化。
- **改动范围**：`packages/db/src/queries/entity.ts`（新增全量非软删行查询）、`packages/tools/src/analysis/{conflict,orphan,hook}.ts`、`packages/tools/src/index.ts` 工具描述、对应测试。
- **依赖**：无
- **验收**：
  1. 新增全量行查询（含解析后 `data`），`conflict.ts` / `hook.ts` / `orphan.ts` 三个取数点改用它；构造 > 200 实体的用例断言第 201 个之后的实体仍被检查。
  2. `detect_conflicts` 每条带 `rule`（`symmetric_missing` / `mutually_exclusive` / `mutual_kill`）与 `severity`（R1/R3 error、R2 warning）；工具描述同步返回形状。
  3. `conflict` / `orphan` / `hook` 内 `localeCompare` 改码元比较；`pnpm --filter @whispering233/ai-editor-tools test` 与 db 测试绿。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/85-diagnostics.md` §2.1/§3、`docs/api/tool-calling.md`。

### T09 体检聚合端点

- **目标**：`GET /api/v1/diagnostics/health` 返回四组 + `scanned` + `truncated` + `counts`，只读、无缓存。
- **改动范围**：`packages/shared/src/types/api.ts`（schema）、`packages/server/src/routes/diagnostics.ts`、`packages/server/src/diagnostics/*`、`packages/server/src/mounts.ts`、`packages/server/src/routes/kind-guard.test.ts`（新增探针）、路由测试。
- **依赖**：T08
- **验收**：
  1. 200 形状、空书 200、练习工作区 400 `KIND_MISMATCH`、未打开项目 409；`NOVEL_GROUP_PROBES` 覆盖新组。
  2. 取数层一次读取实体行 / 关系 / 树并截断，`scanned` / `truncated` 从同一集合数出；`entityIssues` / `relationConflicts` / 八个 orphan / hook 数组的每个条目都带 `severity`；`danglingRelations` 不给 name。
  3. 纯函数测试覆盖分组 / 计数 / 排序 / 空数据；1000 章 / 500 实体夹具 < 200ms（记录命令与数字）。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/85-diagnostics.md`、`docs/api/180-api-diagnostics.md`。

### T10 作品体检页

- **目标**：`#/health` 页面可用（四区块、摘要、加载 / 错误 / 空态 / truncated、引用跳转）。
- **改动范围**：`packages/client/src/pages/Diagnostics.tsx`、`packages/client/src/components/diagnostics/*`、`packages/client/src/hooks/use-route.ts`、`packages/client/src/lib/document-title.ts`、`packages/client/src/components/nav/nav-items.tsx`、`packages/client/src/main.tsx`、`packages/client/src/index.css`（`--warning-text`）、`packages/client/src/components/antd-tokens.test.ts`、presenter 测试。
- **依赖**：T09
- **验收**：
  1. 路由 / 标题 / 导航三处 label 同值，`nav-items.test` 与 `document-title.test` 绿；练习工作区挡回。
  2. 四区块 + 每块空态 + 全页空态 + `ErrorBanner` + `SkeletonBlock`；`truncated` 提示与引用 href 正确；`--warning-text` 两态对比度 ≥ 4.5:1（`antd-tokens.test` 断言）。
  3. `pnpm --filter @whispering233/ai-editor-client typecheck` / test 绿；浏览器像素核对一次。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` `diagnostics-page`、`docs/api/180-api-diagnostics.md`。

### T11 全量验收与收尾

- **目标**：批次回归、性能实测、CHANGELOG 与任务卡收口。
- **改动范围**：`CHANGELOG.md`、`docs/design/tasks.md`（清卡）、验收中发现的小修；不改产品能力。
- **依赖**：T01–T10
- **验收**：
  1. `pnpm typecheck && pnpm lint && pnpm -r test` 通过（server 仅剩已知 WebDAV 环境红，写明条数）。
  2. 120 会话列表 < 500ms、1000 章 / 500 实体体检 < 200ms，命令与数字记录。
  3. `#/health` 浏览器核对四区块 / 空态 / 失败态 / 引用跳转各一次。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/build.md` 的验证命令。
