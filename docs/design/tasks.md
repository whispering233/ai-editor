# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡，完成后清卡（历史见 `CHANGELOG.md`）；未排期项进 `backlog.md`；执行纪律见 `AGENTS.md`「协作流程」。

## 当前

### 本轮：服务端重复代码与死代码治理（2026-11-28）

**范围口径**：只做「零对外行为变更」的消重、删死码、样板收敛。结构拆分（拆 `project.ts` / `backup.ts`、`index.ts` 静态托管抽出、`workspace.ts` / `mounts.ts` 抽层、db 级联下沉）与契约变更（删死端点、改文档常量写法、引入 knip、`ERROR_STATUS` 表）**不在本轮**，已登记 `backlog.md` §服务端工程。

**执行方式**：串行单写者（本机不在 `git worktree` 跑验证），一卡一 commit，顺序 = 卡 1 → 卡 2 → 卡 3 → 卡 4 → 卡 5。每卡完成后由独立验证者复核。

**验收基线**（本机 Windows，2026-11-28 实测）：`pnpm --filter @whispering233/ai-editor-server test` = 41 文件 / 856 用例 → **85 失败**，全是已登记的既有平台红（`EPERM` 66 / 本地 WebDAV `403` 18 / 权限 `0600` 12；文件分布：entity 49、webdav.integration 12、names 9、project 5、middleware/project 5、project-delete 1、cloud 1、chat 1、cloud/state 1、backup 1）。**判据 = 失败集合 ⊆ 基线失败集合（不新增红）**；`pnpm typecheck` 与 `pnpm lint` 必须全绿。

---

#### 卡 1 — 删死抽象与死导出

- [ ] 删 `getProject`（`packages/server/src/middleware/project.ts:49`）——生产代码零消费者
- [ ] 删 `projectMiddleware` 的 `c.set("project", …)` 分支后该中间件恒为 `await next()` ⇒ **连同中间件本身一起删**：`index.ts:229` 注册 + `middleware/project.ts` 定义 + 19 个测试文件里的 `app.use("*", projectMiddleware())` 行
- [ ] 删 `ProjectVariables` 接口（`middleware/project.ts:44`）与 `index.ts:43/94/217` 三处泛型（`ServerHandle.app` 收窄为 `Hono`）
- [ ] `middleware/project.test.ts`：`buildApp` 里的 `c.get("project").root` 改 `getCurrentProject()!.root`
- [ ] `DATA_DB_FILE_NAME` 本地重复定义（`middleware/project.ts:31`）→ 改从 `@whispering233/ai-editor-db` 导入（`routes/project.ts:40` 已如此）
- [ ] `http-dispatcher.ts` 死码一次删干净：`formatHttpIdleTimeoutMs`（`:49`）+ `HTTP_IDLE_TIMEOUT_CHOICES`（`:25`，唯一消费者就是该函数）+ `configureHttpDispatcher` 的**不可达**默认参数（`:88`，两个调用点都显式传值）；测试补 `expect(DEFAULT_HTTP_IDLE_TIMEOUT_MS).toBe(300_000)` 保住该值的唯一断言
- [ ] 清 `docs/design/backlog.md:608` 条目（该条自述触发条件 = 下次改该文件）
- [ ] 验收：`grep -rn "getProject\b\|ProjectVariables\|projectMiddleware\|formatHttpIdleTimeoutMs\|HTTP_IDLE_TIMEOUT_CHOICES" packages` 零命中；typecheck / lint 绿；测试失败集合 ⊆ 基线

#### 卡 2 — 消重：块内容校验 + 搜索 HTTP 公共件

- [ ] `parseBlockContent` 两份逐字实现（`routes/entity.ts:61`、`routes/manuscript.ts:45`）→ 新 `packages/server/src/block-content.ts`
- [ ] 只抽 `describeError` / `text` / `AuthResolver` 三个符号（`fetch.ts` ↔ `web-search.ts` 逐字相同）→ 新 `packages/server/src/search-http.ts`；**两个 `DeepSeek*Options` 接口原地不动**（`timeoutMs` 的 JSDoc 分别指向 `FETCH_TIMEOUT_MS` / `SEARCH_TIMEOUT_MS`，合并会丢 doc 指向）
- [ ] **不许并入** `cloud/webdav.ts:258` 的 `describeErrorCause`（第三个网络错误转文案实现，语义不同）
- [ ] 验收：`entity.test.ts` / `manuscript.test.ts` / `fetch.test.ts` / `web-search.test.ts` 失败集合 ⊆ 基线；typecheck / lint 绿

#### 卡 3 — 数值 / 路径单源小批

- [ ] 删 `routes/entity.ts:166` 的 `limit ?? 50` 与 `offset ?? 0`（schema `.default()` 已给、db 已 clamp ⇒ 第三份兜底）
- [ ] 创作根 `.ai-editor/config.json` 相对路径两份字面量（`debug.ts:22`、`last-project.ts:15`）→ 单常量
- [ ] `routes/cloud.ts:155` 的设备名字长文案改**插值** shared `MAX_DEVICE_NAME_LENGTH`；同时把复述「1-16」的两处注释（`shared/src/constants/backup.ts:17`、`cloud/state.ts:109`）改为引用常量名
- [ ] `join(root, WORKSPACE_DIRS[…])` 5 处（`routes/project.ts:307/551/577/965/1064`）→ 一个 helper：**形参收 `unknown` 并在内部 `resolveWorkspaceKind`**（:965/:1064 传的是 `config.kind`），参数顺序 `(root, kind)`（注意同文件 `listWorkspaceDir(kind, root)` 是反序，别机械照抄）
- [ ] 验收：`project.test.ts` / `cloud.test.ts` / `entity.test.ts` 失败集合 ⊆ 基线；typecheck / lint 绿

#### 卡 4 — 云盘未配置 409 单源

- [ ] 4 处同码文案（`routes/cloud.ts:195`、`routes/cloud.ts:256`、`cloud/sync.ts:337`、`cloud/sync.ts:411`）收敛到 `cloud/state.ts` 的 `requireWebdav()` + 文案常量
- [ ] 文案统一到「请先在设置页填写 …」那版（3 处已用；`cloud.ts:195` 是「请先填写」孤例）；`routes/project.ts:1098` 的**非抛错降级版保留**（语义不同）
- [ ] commit message 必须写明：这是**对外可见文本变更**（设置页「测试连接」会回显服务端 message），错误码与状态不变
- [ ] 验收：`cloud.test.ts` / `cloud-remote-books.test.ts` / `cloud/sync.test.ts` 失败集合 ⊆ 基线；typecheck / lint 绿

#### 卡 5 — 请求体 / 查询解析单源

- [ ] 新增纯函数 `parseJsonBody(c, schema, opts?)` 与 `parseQuery(c, schema)`（**命名不用 `parseBody`**：与 hono 内置 `c.req.parseBody()` 的 multipart 语义撞名，`routes/project.ts:619` 在用后者）；空 body 语义用显式参数表达
- [ ] 机械替换 **30 处** `.catch(() => null)` 站点
- [ ] 空对象语义 **4 处**用参数保留（`cloud.ts:126/182/341` + `project.ts:885` 的 `raw ?? {}`——后者由 `project.test.ts:2667/2694/3067`「不带 body 的 `POST /project/backup` 断 200」守护）
- [ ] **保留不换的 4 处**（卡面写死，别顺手改）：`project.ts:921`（restore 无 schema，手写探测 + 中文 400）、`project.ts:956`（rename 同上）、`project.ts:906`（`parseAsync`）、`cloud.ts:136`（裸 `c.req.json()`，统一会把今日的 500 静默变 400）
- [ ] 删 `routes/practice.ts:82-84` 的局部 `readJson(c)`（第 5 种写法），改走同一 helper
- [ ] 验收：`pnpm -r test` 失败集合 ⊆ 基线（该卡改 `project.test.ts` 覆盖的端点，需跑全量）；typecheck / lint 绿

---

**上一轮**（P0 数据正确性 + P1 反馈可信度 + 错误文案对比度）已全部合入并做过两轮浏览器像素核对，变更事实见 `CHANGELOG.md`，契约见 `docs/ui/DESIGN.md` 与 `AGENTS.md`。
