# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡，完成后清卡（历史见 `CHANGELOG.md`）；未排期项进 `backlog.md`；执行纪律见 `AGENTS.md`「协作流程」。

## 当前：服务端第二轮治理（12 + 1 张卡）

**本轮口径（已与用户逐条确认）**：允许「行为不变但移动 / 改名 / 拆文件」；**不允许**改对外行为与契约。注释修复只删悬空从句、不补标识符。裸 `db.prepare` 只收 `attachMetadata` / purge 守卫 / tools 幂等查询三族。`/api/v1` 抽 shared 常量、不用 `app.basePath()`。

**执行前提**：

- 本机 `git worktree` 跑不了验证（缺 `node_modules` / `dist`，`pnpm -r exec` 直接拒跑）⇒ 卡片在本 worktree（`feature/server`）**单写者串行**执行，一卡一 commit，子代理只做只读 oracle 复核。
- 改 `shared` / `db` / `tools` 的 `src` 的卡：先 `pnpm -r build`，再 `pnpm typecheck` / 测试。
- 单包测试 filter 必须与 `package.json` 的 `name` 逐字一致（服务端 = `@whispering233/ai-editor-server`）。
- 每卡完成判据统一为：`git log` 含新 commit + `git status` 干净 + 卡面「验证」栏命令全绿。

| # | 卡片 | 依赖 | 身份 |
| :--- | :--- | :--- | :--- |
| 1 | 删死实现（chat 注入字段 / 回收站本地查树） | — | 零风险 |
| 2 | 注释：清悬空从句（server 21 行） | — | 纯文本 |
| 3 | 备份条目投影单源（含 client 类型与契约声明） | — | 跨包类型 |
| 4 | 响应自检与覆盖失败守卫单源 | 7 | 骨架消重 |
| 5 | 收编 `db.prepare`：purge 守卫 + tools 幂等查询 | — | 纯搬移 |
| 6 | 收编 `db.prepare`：大纲 metadata 统计改批量 | — | 含查询形态变更 |
| 7 | `middleware/project.ts` 正名拆分 | — | 结构前置 |
| 8 | `migratePromptToAgents` 移出备份模块 | 7 | 循环依赖规避 |
| 9 | 聊天聚焦上下文下沉 | — | 结构 |
| 10 | 数值单源 a：client 时长 + 快照同值断言 | — | 低风险 |
| 11 | 数值单源 b：上限常量导出 + 云端保留份数与文档散文 | — | 跨包常量 |
| 12 | API 前缀单源 | — | 机械 |
| 13 | practice「单列写 + 版本戳」骨架收口 | — | 最低 ROI，排最后 |

### 1. 删死实现

- **范围**：`packages/server/src/routes/chat.ts` 删 `ChatRouteDeps.store` 字段与其文档注释、删因此未使用的 `type ProposalStore` import、`:518` 改为直接取 `defaultProposalStore`；`packages/server/src/routes/trash.ts` 删私有 `findNodeById`，改用 db 包已导出的 `findOutlineNode`（同签名 `(tree, nodeId)`），`isSoftDeleted` 随之改，清掉不再使用的 `OutlineFileNode` 类型 import。
- **判据**：全仓无 `createChatRoutes({ … store … })` 调用、无 `findNodeById` 残留；对外行为 / 文案 / 状态码零变化。
- **验证**：`pnpm typecheck`、`pnpm lint`、`pnpm --filter @whispering233/ai-editor-server test`。

### 2. 注释：清悬空从句

- **范围**：全仓同类残句共 33 行 —— server 24（`backup.ts:95/137/956/959/960/961/972/990/1035-1038/1126`、`middleware/project.ts:179`、`consistency.ts:38`、`routes/{delta:5,entity:8,outline:3,outline:282,proposal:3,relation:8}`、`routes/project.ts:249/700/841`、`routes/proposal.ts:58`）、db 4（`connection.ts:3,4`、`storage/project.ts:4,6`）、client 3（`stores/project.ts:183`、`lib/entity-detail.ts:100`、`lib/entity-list.ts:123`）、shared 2（`types/entity.ts:12`、`types/project.ts:62`）。
- **口径**：**整括号 / 整句删**，不从中间删到空格——`backup.ts:961`「（prompt 非空且无 才迁移）」截断后会变成错话（丢掉幂等条件）。删后保留的句子必须自身成立，不补任何标识符。
- **不做**：无——同类残句已全清（终检 grep 零命中）；按用户口径 C 只删不补，`第 N 行` 一律不留。
- **验证**：空洞模式 grep 零命中；`pnpm typecheck`。

### 3. 备份条目投影单源

- **范围**：(a) shared 加 `toBackupEntry(parsed, size, override?)` 纯函数，`size` 入参化（本地 `statSync` / 云端 `entry.size ?? 0` / 内存 `bytes.length`），可选字段保持「缺省不写键」；(b) `backup.ts:385`（rename）/`:433`（list）、`cloud/sync.ts:88`（`toCloudBackups`）/`:492`（push 末尾）四处改调用；(c) client `lib/api.ts` 的 `BackupEntry` 收敛到 shared 类型；(d) 同步 `docs/api/20-api-backup.md:5` 的「响应 schema 单一来源」声明。
- **判据**：四处投影字段集与 key 语义逐字不变；`size` 来源仍在调用点决定。
- **验证**：`pnpm -r build` → `pnpm typecheck` → `pnpm --filter @whispering233/ai-editor-server test`（backup / cloud sync）。

### 4. 响应自检与覆盖失败守卫单源

- **范围**：`middleware/error.ts` 加 `okParsed(c, schema, payload, label)`（自检失败仍 500 `INTERNAL_ERROR`，文案逐字保留差异）；`chat.ts:779/787/810/818` 与 `routes/project.ts:343` 五处改调用。`project-context`（卡 7 后）加覆盖失败守卫，`routes/project.ts:681/931/273` 三处改调用（仍 rethrow，不改状态码）。
- **验证**：`pnpm typecheck`、`pnpm --filter @whispering233/ai-editor-server test`（chat / project restore+import / smoke）。

### 5. 收编 `db.prepare`：purge 守卫 + tools 幂等查询

- **范围**：`routes/trash.ts:119` 的 `deleted_at` 守卫 → `db/queries/trash.ts`；`tools/executor/hook.ts:67`（`findExistingLifecycleRelation`）、`:84`（`findExistingStatusDeltaId`）→ `db/queries/hook.ts`，并复用 db 已有的 changes JSON 防御解析（`db/queries/delta.ts` 的 `parseChanges`，需导出）。
- **判据**：SQL 语义逐字等价（含 `deleted_at IS NULL` 与 `ORDER BY "order" DESC`）；tools 侧不再直接 `.prepare(`。
- **验证**：`pnpm -r build` → `pnpm typecheck` → `pnpm --filter @whispering233/ai-editor-server test`、`pnpm --filter @whispering233/ai-editor-tools test`。

### 6. 收编 `db.prepare`：大纲 metadata 统计

- **范围**：`routes/outline.ts:134 attachMetadata` 的三条 COUNT 与逐节点 `.get()` → `db/queries/`；`with_metadata=true` 的 GET 形态不变。
- **判据**：`hookCount` / `charCount` / `deltaCount` **恒写（含 0）**；`documentUpdatedAt` **缺省不写键**（不写 `undefined`）；返回形状逐字不变。
- **验证**：`pnpm -r build` → `pnpm typecheck` → `pnpm --filter @whispering233/ai-editor-server test`（`routes/outline.test.ts`）。

### 7. `middleware/project.ts` 正名拆分

- **范围**：拆成 `src/project-context.ts`（`ProjectContext` + 单例 `get/setCurrentProject` + `openProjectDatabase` + `detectProject`/`initProject`/`closeProject`）与 `src/origin-check.ts`（`extractHostname` + `originCheckMiddleware`）；全仓 45 处 import（非测试 20 + 测试 25）与 `middleware/project.test.ts`（295 行）跟着迁。
- **硬约束**：模块顶层副作用 `setProjectTick({ onTick: maybeAutoPush })` 必须留在 `index.ts` 实际 import 的那个模块（搬走 = 自动推送静默不排程）；`*.test.ts` 不进 typecheck，漏改只在 vitest 炸；`AGENTS.md`「db 打开只有一条管道」那句的路径必须同改。
- **验证**：`pnpm typecheck`、`pnpm lint`、`pnpm -r test`。

### 8. `migratePromptToAgents` 移出备份模块

- **范围**：`backup.ts:969` 的迁移函数移到**叶子模块**（只依赖 db 的 `readAgentsFile`/`writeAgentsFile` 与 `type ProjectContext`）；`backup.ts` 与 `middleware/project.ts` 两侧改为 import 该模块。
- **禁止**：搬进 `project-context.ts`——`middleware/project.ts` 已 import `backup.js`，会形成 `backup → project-context → backup` 的价值级循环；也**不**把「重连失败自愈」从路由 catch 下沉（同一循环 + 与卡 4 落点冲突）。
- **验证**：`pnpm typecheck`、`pnpm --filter @whispering233/ai-editor-server test`（open / restore / import 三条路径）。

### 9. 聊天聚焦上下文下沉

- **范围**：`routes/chat.ts` 的聚焦上下文纯函数（`FOCUS_CHAPTER_EXCERPT_CHARS` / `buildFocusText` / `practiceSampleFocusText` / `freePracticeFocusText` / `deductionFocusText` / `chapterExcerptOf`，约 150 行）→ `src/chat-context.ts`；注入文本逐字不变。
- **验证**：`pnpm typecheck`、`pnpm --filter @whispering233/ai-editor-server test`（chat 提示词断言）。

### 10. 数值单源 a

- **范围**：client 高亮清理 `3000ms`（`setting-rail.tsx` / `EntityList.tsx` / `Outline.tsx` / `Timeline.tsx` 四处）与搜索防抖 `300ms`（`parent-setting-select.tsx` / `setting-rail.tsx` / `CharacterWorkbench.tsx` / `EntityList.tsx` 四处）各建一个常量；`shared` 的 `constants.test.ts` 补 `MAX_SNAPSHOTS_PER_DOCUMENT === SNAPSHOT_BUDGET_MULTIPLIER` 断言（把 `AGENTS.md` 的散文约束变成红绿信号）。
- **验证**：`pnpm typecheck`、`pnpm --filter @whispering233/ai-editor-client test`、`pnpm --filter @whispering233/ai-editor-shared test`。

### 11. 数值单源 b

- **范围**：(a) 实体名 / 大纲标题 / 摘要上限（zod + client `maxLength` 共 17 处）建 shared 常量，**两个 200 各建一个**（标题与摘要是不同概念，不合并）；(b) 导出 4 个模块私有常量（`MAX_IMPORT_SIZE` / `MAX_UNZIP_BUDGET` / `MAX_PROJECTION_DEPTH` / 文件名长度）并把 `docs/` 散文里的数字换成常量名；(c) `MAX_CLOUD_BACKUPS` 从 `cloud/sync.ts` 搬 shared（client 设置页 `slice(0, 5)` 与文案「2 小时」派生），`cloud/sync.test.ts` 的具名 import 跟着改。
- **验证**：`pnpm -r build` → `pnpm typecheck` → 相关包测试。

### 12. API 前缀单源

- **范围**：shared 加 `API_BASE_PATH = "/api/v1"`（不写 `: string` 注解，保留字面量类型）；`index.ts` 27 处注册拼接；client `lib/api.ts` 的 `API_BASE` 派生；补源码守卫测试「`index.ts` 源码内不得再出现 `"/api/v1` 字面量」。
- **例外**：`index.ts:295` 的 `path.startsWith("/api/")` 保持字面量（那是 `/api` 不是 `/api/v1`）。
- **验证**：`pnpm -r build` → `pnpm typecheck` → `pnpm --filter @whispering233/ai-editor-server test`。

### 13. practice「单列写 + 版本戳」骨架收口

- **范围**：`db/queries/practice.ts` 五处同骨架（`updatePracticeSampleDraft` / `updatePracticeFeedback` / `updatePracticePieceDraft` / `updatePracticePieceTopic` / `updatePracticePieceFeedback`）→ 文件内私有 helper；导出签名不变（`updatePracticePieceTopic` 需 `existing.brief` 兜底）。
- **验证**：`pnpm -r build` → `pnpm typecheck` → `pnpm --filter @whispering233/ai-editor-db test`。

## 本轮明确不做（登记 `backlog.md`）

- `serveStatic` 替掉手写 SPA 静态托管（换实现 = 换行为面）。
- 对外口径三项：本地保留策略是否保护带标签备份、`PUT /cloud/config` 空 body、`POST /project/backup` 的 400 形状。
- 引入 `knip`（工具链决策）。
- 软删级联两份（`routes/outline.ts` ↔ `consistency.ts`）合并——留在 backlog，触发条件未到。
- `db` / `client` 的同型注释残句。
- `db/src/queries/practice.ts` 以外的泛型 CRUD 工厂、`no-magic-numbers` 规则、145 处 `HttpError` 状态码机械替换。
