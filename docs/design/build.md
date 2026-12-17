# 运行、构建、打包与部署（build）

> 本地开发/构建/发布手册（**正式发布纪律的单一事实来源**——版本号同步、tag、CI 触发条件、npmjs 前置与脚本约束）；配置项总览见 `config.md`。

## 运行环境

Node ≥ 22.19（engines 声明；CI 用 22，该下限来自 pi 自身的 `engines`）、**全仓 ESM**、pnpm 由根 package.json `packageManager: "pnpm@12.4.2"` 钉版本（CI `pnpm/action-setup` 读同一字段——两侧天然一致）。pnpm-workspace.yaml `allowBuilds` 至少含 `better-sqlite3`/`esbuild`/`@google/genai`/`protobufjs`；引入新的原生/含 postinstall 的依赖时按 pnpm 安装提示补充批准项。

⚠ **fresh clone 后先 `pnpm -r build` 再 `pnpm typecheck`**——`dist/` 不入库（gitignore），`@whispering233/ai-editor-*` 的 `types`/`exports` 指向 `./dist/index.d.ts`，不先构建则 tsc 报 TS2307。

**桌面版运行时**：`electron` **44.3.0 exact pin**（内置 Node 24.18.1——同时满足 better-sqlite3 v13 的 Node-API 10 门槛（Node ≥ 22.14）与 pi 的 `engines: node >= 22.19`）；打包用 electron-builder。升级 = 一个显式 commit 抬版本 + 重打包验证（本地 Linux 包 + CI Windows 包）+ 全量测试（同 pi 依赖纪律）。

## 本地开发

```
pnpm dev            # pnpm -r --parallel run dev
  packages/client:  Vite dev server (port 5173) → proxy /api → dev 分段起点（shared `PORT_RANGES.dev`）
  packages/server:  cross-env NODE_ENV=development tsx watch src/index.ts（默认 = dev 分段起点；Windows 同一条命令可用）
  shared/db/tools/agent: tsc --watch
```

- dev 态端口被占**直接报错**（不自动 +1：dev 分段 `attempts` = 严格单端口）——Vite proxy 固定指向 dev 分段起点，自动 +1 会造成 proxy 与实际监听不一致（与生产态行为不同）。
- **开发态的书库根**：默认 = `packages/server`（server 以自身包目录为 cwd 启动）；要显式指定，设 `AI_EDITOR_PROJECT_ROOT=<创作根>`（优先级：**argv 第 2 参 > 环境变量 > cwd**；**仅开发态读取**，生产/桌面忽略，避免环境变量改变真实书库）。例：`AI_EDITOR_PROJECT_ROOT=/abs/path/to/test-project pnpm dev`（**必须绝对路径**：相对路径会被拒绝并提示，避免按 `packages/server` 的 cwd 误解析；空串按未设置处理）。PowerShell：`$env:AI_EDITOR_PROJECT_ROOT="$PWD\test-project"; pnpm dev`。浏览器形态没有「更换书库」（桌面专属）⇒ 也可拆两进程：client dev + `cd packages/server && NODE_ENV=development pnpm exec tsx watch src/index.ts <测试库>`。Vite 7 只监听 `localhost`（`http://localhost:5173`，`127.0.0.1` 打不通）。
- Vite proxy 无需 changeOrigin（转发后 Origin/Host 端口为 5173；来源校验不校验端口，见 api-public.md）。
- 质量门：`pnpm typecheck` / `pnpm lint`（ESLint 9 flat config + typescript-eslint）/ `pnpm test`（vitest；单包 `pnpm --filter <包> test`）。
- ⚠ **编辑文件必须保持 LF**：`.gitattributes` 全仓 `eol=lf`，而「读源码比对字符串」的测试（`design-discipline` / `*-wiring` / `chapter-editor`）断言里写的是 `\n`。**Windows 下用脚本改写文件（Python 文本模式等）会把 LF 变成 CRLF**，这些测试立刻整批红（实测一次改 26 个文件、10 条红）。判据 = `git ls-files --eol <file>` 出现 `w/crlf`；修法是按二进制读写把 `\r\n` 归一为 `\n` 再提交，不要改断言。
- ⚠ **Prettier 未接（2026-11 实测）**：`packages/client/.prettierrc.json` 已启用 `prettier-plugin-tailwindcss`，但任何 `package.json` 都没有 `format` / `format:check`，无 husky / lint-staged ⇒ **类序规范化事实上没生效**。要接就只加脚本（**不加 CI**），首次全量格式化单独 commit；非档间距（`gap-1.5` 一类）逐处改档须像素核对，不批量。
- ⚠ **跨包测试的 dist 陷阱（2026-09 实测踩坑）**：`server` 测试经 `@whispering233/ai-editor-tools` 的 **dist** 消费、`tools` 经 `db` 的 dist 消费——改了上游包的 `src` 而不重建，下游套件会**对着旧实现给出假绿灯**（曾导致一张卡的「锚点仅章」守卫在 tools 测试里绿、server 里实际 2 条 fixture 已废却未暴露）。**约定**：凡改动 shared/db/tools 的 `src`，跑下游测试前先 `pnpm --filter @whispering233/ai-editor-db build && pnpm --filter @whispering233/ai-editor-tools build`（或直接用 `pnpm test:packed` 级别的全量重建）。
- 日常联调用仓库内 `test-project/`（运行时数据不入库）。
- ⚠ **临时目录清理必须带重试（Windows 本机）**：`rmSync(tmp, { recursive: true, force: true })` 在本机可能抛 `EPERM`——Windows 不允许删除仍被句柄占着的目录（SQLite 的 `-wal` / `-shm`、pi 的 session `.jsonl` 追加流），而 `force` **只吞 ENOENT**。POSIX 上 unlink 打开的文件是合法的，所以这类失败「本机红、CI 绿」。判据 = 「中止在途流 / 关闭项目」这类用例的 `afterEach` 确定性失败。约定 = server 测试的临时目录清理统一带 `maxRetries` + `retryDelay`（Node 内置，正是为这竞态准备的）；**不要**为了绕过去改生产代码的关闭时机。
- ⚠ **测试套件的环境前提（端口占用）**：`packages/server/src/index.test.ts` 的「端口策略」用例要自己占 `PORT_RANGES.web.base`（3500）。若该端口被一个**外部先占进程**（如手动起的 `node packages/server/dist/index.js test-project`）占用，该用例会 `EADDRINUSE` 超时——**与业务无关**。判据 = 除该例全绿 + 附占用证据（`ss -ltnp | grep 3500` 与 `ps -o pid,args -p <pid>`）；进程停了则完整全绿。**另一形态**：随机端口被占后「自动 +1」那次的 +1 也恰好被邻居占住 ⇒ 断言「恰好 +1」会偶发红；断言应改成「最终端口 > 被占端口 且可用」（或先探测 +1/+2 再挑）。
- ⚠ **托管 worktree 必须自己装依赖（2026-12 实测）**：worktree 默认**没有** `node_modules`；若它是指向主仓的符号链接（junction），pnpm 12 会对**所有 `run` / `exec`**（不只 `-r`）报 `ERR_PNPM_UNSAFE_TASK_RUN_STATE_PATH`（「Refusing to use task run state directory … because it is a symbolic link or not a directory」，递归与单包 `--filter` 同样中招）。**开局顺序**：① `node_modules` 是链接就先删（Windows junction 用 `cmd //c rmdir`，`rm -rf` 可能穿透到主仓）；② `pnpm install --offline --frozen-lockfile`（实测 30.4s，938 包全 store 命中、0 下载）；③ `pnpm -r build`（≈26s）；④ 先跑一次基线测试确认起点绿，再动手。**不要**在链接状态下直接 `pnpm install`——那会写进链接目标（主仓的 `node_modules`）。
- **Windows 本机的测试现状（2026-12）**：剩余红**全部**是平台 / 环境所致，不能当基线：① 本地 WebDAV 测试服务 403（`webdav.integration` 12 条）；② 端口被占用（`index.test` 1 条，见上条）；③ `0600` 权限断言已按平台跳过（NTFS 不映射 POSIX 位，`statSync().mode` 恒 0666；POSIX / CI 仍验）。CI 是 Linux，不受这三项影响。**并行跑全仓会把 12 条抬成 18 条**：`pnpm -r test` 让 7 个包同时起 vitest，WebDAV 集成测试要起真 HTTP 服务、端口打架 ⇒ 多出 6 条假红（实测同一棵树单包跑或 `pnpm -r --workspace-concurrency=1 test` 只有 12 条）。验收用串行或单包，别把 18 当新基线。**已排除的假设（别再重跑）**：`EPERM` 删临时目录曾被归因为竞态，把重试抬到 6 秒仍红，据此否掉该假设——真因是**句柄没关**（`setCurrentProject(null)` 只摘单例不关库，而 `afterEach` 只按 `getCurrentProject()` 清理）；修法在关闭时机，不在重试。

**桌面版开发**（一体形态：主进程内 in-process 起 server，**无 HMR**）：

```
pnpm -r build                             # client 产物供 server 托管（resolveClientDist 优先取 packages/client/dist）
pnpm --filter ai-editor-desktop start     # = tsc 构建主进程 + electron .；窗口加载 http://127.0.0.1:<实际端口>
```

- 桌面版**没有**「窗口指向 Vite dev server」的形态（`packages/desktop` 无 `dev` 脚本、主进程恒走 `startServer()` + `loadURL(http://127.0.0.1:<端口>)`）。改前端代码后需重新 `pnpm --filter @whispering233/ai-editor-client build` 再重启；要 HMR 就用浏览器形态（`pnpm dev` + :5173，与桌面版互不干扰）。
- `dev` 态必须能跑：Electron 主进程 ESM 入口 + `preload.cts`（沙箱 preload 不支持 ESM，见 `50-desktop.md` §3）。
- 用户数据（`<userData>/desktop.json` 与日志）在 dev 态落在**开发态 Electron 的 userData**（`app.getName()` 同源），与安装态隔离。

## 测试装配（test-support）

**落点**：每包 `src/test-support/**`（≤80 行/文件），该包 `tsconfig.json` 的 `exclude` 追加 `src/test-support/**`（**目录通配**：写成 `src/**/test-support.ts` 只匹配同名文件，匹配不到目录下的模块 ⇒ 会被 `include: ["src"]` 收进 program 并 emit 进 `dist`）。server/db/tools/agent/shared 的 `*.test.ts` 本就被 exclude ⇒ 没有任何 included 文件 import harness ⇒ 不进 `dist`；client 走 `tsc --noEmit` ⇒ 也不落盘。**client 不建 `test-support/` 目录**：共享夹具是单文件 `packages/client/src/test-fixtures.tsx`（≤160 行、零注释），可放纯数据夹具、渲染 / 存储 stub 与无副作用的断言 helper——它被 client 的 `tsc --noEmit` 收进 program（夹具漂移会被类型检查抓到），`vite build` 只打包入口可达模块 ⇒ 不进 `dist`，无需改 `tsconfig.json`。**不得跨包 import 源码**：fixture 需要的 db 能力走 `@whispering233/ai-editor-db` 的运行时 API。

| 单元 | 吸收的东西（= 与所测行为无关的不变量） | 平台 / 时序要点 |
| :--- | :--- | :--- |
| `sandboxHome()` | `HOME` + `USERPROFILE` 双写、`expect(homedir()).toBe(dir)` 守卫、还原 | Windows 的 `os.homedir()` 只读后者；HOME 变了必须 `resetModelRuntime()` |
| `tempDirs()` | `mkdtempSync` + `afterEach` 清理 | `rmSync(..., { maxRetries, retryDelay })`：`force` 只吞 ENOENT（见上「临时目录清理必须带重试」） |
| shared `outlineNodes(updatedAt)` / `outlineFileNodes(updated_at)` | 标准大纲树 fixture 构造：`tree(children)` 生成 root（`schemaVersion` / `schema_version`），`node(type, props)` 补默认 `updatedAt` / `updated_at` | 只构造数据，断言留在用例内 |
| `createTestBook({ kind, authorId?, outline? })` / `openTestBook` / `writeTestProject` / `openBareProject` | `createTestBook` 建临时书目录并 `initProject`（可写自定义 `outline.json`）；`openTestBook` / `openBareProject` 打开既有项目上下文（前者走唯一管道 `openProjectDatabase`，后者直连 `openDatabase` 用于裸库场景）；`writeTestProject(dir, seed)` 写 `project.json` / `outline.json` 并设 schema 版本 | **不要**在 server 侧手掰 `openDatabase` + `setUserVersion`：那会与生产打开口径分叉，迁移 / 坏库用例也就测不到真实入口；只有 `packages/db` 自身的迁移测试直用 `openDatabase` |
| tools `outlineTree(t0, roots)` 等 | 工具测试大纲 fixture：`outlineTree(t0, roots)` 数据化构造（缺省标题按标准 id 派生，支持 `summary` / `deleted` 与省略 / 空 `children` 区分）、`seedOutlineTree`（卷-章-场）、`seedOutlineTreeSingleScene`、`softDeleteNode({ dir, nodeId, now })`、`seedProjectConfig(dir, { currentPosition?, deductionNodes?, time?, name? })` 写 `project.json` | 时间戳由调用点传入；`softDeleteNode` 写回 `outline.json` 前重读，保留现有节点顺序；`seedChapterText(db, { chapterId, text, now })` 写章正文段落块与投影 |
| tools `outlineShape(t0, shape)` / `proposalFactory(fixture, summaryPrefix?)` / `abortedSignal()` / `relationLinks(fixture)` / `timepointSeeder(fixture, prefix)` | 按卷 / 章 / 场数量形状（`OutlineShape`：顶层项为章的场景数或 `null`，或卷内章形状数组）派生标准 id 大纲（`ch-N` / `sc-N` / `vol-N`）；`proposalFactory` 返回 `(type, args, summary?)` 构造提案（`summary` 缺省 `${summaryPrefix} ${type}`）；`abortedSignal()` 返回已中止的 `AbortSignal`；`relationLinks(fixture)` 经 `createRelation` 预置 `appears_in` / `plot_edge` / `ally` / `plants` / `advances` / `resolves` / `depends_on` 关系；`timepointSeeder(fixture, prefix)` 返回 `(names) => ids`，按序插入 `timepoint` 实体行 | 时间戳与项目名由调用点传；`proposalFactory` / `relationLinks` / `timepointSeeder` 只补装配不变量，断言留在用例内 |
| tools `tempToolFixture(prefix, projectId?)` | `beforeEach` 建临时目录 + `openDatabase` 并注册 `afterEach` 关闭清理；暴露 `dir` / `db` / `ctx`（`ToolContext`） | `projectId` 缺省 `"proj-test"`；属性在 `beforeEach` 之后才可读 |
| db `outlineSeed(t0, roots)` 等 | 大纲 fixture 构造 `outlineSeed(t0, roots)`（支持 `deleted` / `deletedAt`，省略 `children` 与空数组区分）、节点软删 `softDeleteOutlineNode({ dir, nodeId, now })`、原始行 seed `seedDeltaRow(db, {...})` / `seedRelationRow(db, {...})` / `seedEntityRow(db, {...})` | 节点时间戳由调用点传入（`deletedAt` → `deleted_at`）；`softDeleteOutlineNode` 重读后写回；seed 行 helper 仅补测试装配不变量，断言留在用例内 |
| db `legacyDbAt(temp, spec)` / 测试侧旧结构 DDL | `legacyDbAt(temp, spec)` 在 `temp.dbPath`（或 `spec.path`）按 `spec.version` 建库：可传 `bare` 直建 SQL、`exec` 旧结构 DDL 与 `seed` 预置行，连接交 `tempDb` 清理栈；`legacy-ddl.ts` 的 `RELATION_RECORDS_V1_DDL` / `ENTITIES_V1_DDL` / `ENTITIES_V2_DDL` / `ENTITIES_V3_DDL` / `DELTA_RECORDS_V3_DDL` / `ANNOTATION_V17_DDL` 是旧结构 DDL 的测试侧独立副本 | 旧结构 DDL **不得** import 生产 DDL（改了生产迁移仍应能测出旧库升级）；只有迁移 / 旧库用例用，常规库走 `tempDb` |
| db `entityDataOf(db, id)` / `entityUpdatedAtOf(db, id)` / `rawEntityRow(db, id)`（`row-readers.ts`） | 读实体 `data` 列（缺行或坏 JSON → `null`）、`updated_at` 与原始行 | 只读查询，断言留在用例内 |
| db `tempDb(prefix)` / schema-shape | `tempDb` 按需建临时目录、`open` 打开数据库并注册 `afterEach` 关闭与清理；`tableStructure` / `columnNames` / `tableNames` / `entityCount` 读取结构快照与计数 | `open` 可传文件名；只读结构，断言留在用例内 |
| agent `tempDir(prefix)` / `fauxModelEnv()` / `offlineRuntime(prefix)` / `assistantMessage()` / `sessionEvent()` / `EMPTY_USAGE` | 临时目录注册 `afterEach` 清理；`fauxModelEnv` 注册 faux provider 到 `ModelRuntime`（不触网）；`offlineRuntime` 组装 faux 环境 + `projectRoot` + `agentDir`；`assistantMessage` / `sessionEvent` 构造消息与事件 fixture；`EMPTY_USAGE` 零值 usage | faux 仅用内存凭据与 faux provider；断言留在用例内 |
| server `outlineSeed(t0, roots)` / `outlineTree(children)` / `emptyOutline()` | 大纲 fixture 数据化构造（支持 `summary` / `data` / `deleted` / `deletedAt` / `extra` 透传与省略 `children`），`outlineTree` 包装已有文件树节点，`emptyOutline()` 为空树；`standardOutline()` 由 `outlineSeed` 实现 | 节点时间戳缺省用 `t0`；`schema_version` 取当前 `SCHEMA_VERSION`；只构造数据，断言仍保留在用例内 |
| `projectCycle()` | 非 HTTP 用例的 `initProject` / `setCurrentProject` + `afterEach` 置 `null`；**server 模块级单例重置（含 `defaultProposalStore.clear()`、`resetModelRuntime()`）的唯一实现**，`bootTestServer` 复用它 | 直连 store 的用例不 boot，单例不重置会串到下一个文件 |
| `bootTestServer(book)` | `startServer({ port: 0 })` + teardown（`handle.close` → `projectCycle` 的同一份重置） | teardown 顺序错会让「中止在途流」类用例隔一个文件才红 |
| `createTestApp`（server） | 手搭 Hono app，**故意不装配 `index.ts`**（只挂被测路由组）+ `errorHandler` + 来源校验 | 适用边界：只测单个路由组用它；**守卫挂载点 / SPA 兜底 / 启动与待命流程必须用 `bootTestServer`**（手搭 Hono 会漏掉「少挂一组 / 顺序挂错」，而那正是那些用例要咬的缺陷） |
| `readEnvelope(res)` / `apiRequest` / `api(target)` / `jsonResponse(body, status?)` / `HOST_HEADERS` / `JSON_HEADERS` / `T0` / `TEST_AUTH` / `hangingFetch` | 公共 `Host` / JSON 头、`T0`、请求拼装（`apiRequest(method, body?)`）与信封解析；`api(target)` 接受 `ServerHandle` 或 `Hono`，返回 `.get/.post/.put/.patch/.delete(path, body?)`（结果 `ApiResult` = `{ status, success, data, error? }`，路由测试首选）；`jsonResponse` 构造 JSON 响应；`TEST_AUTH` 固定 pi 凭据解析结果；`hangingFetch` 是返回挂起 Promise 的 fetch 桩（`signal` 中止时 reject，用 `vi.stubGlobal` 挂载） | 只做拼装 / 解析，不做断言 |
| `readSseFrames(res, timeoutMs = 5000)` / `waitFor(check)` | SSE 帧读取与条件轮询（`readSseFrames` 默认超时 5000ms 可传参；`waitFor` 固定 400×5ms 轮询 `check`，超时抛错） | 帧解析在模块内收口 |
| `standardOutline()` / `startNovelWorkspace(outline)` / `dbOf(handle)` | 标准大纲树 fixture、启动 novel 工作区、取服务端 db 句柄 | 服务生命周期走既有 `ServerHandle` 关闭语义 |
| `makeConfig(id, name)` / `writeChapterText(chapterId, text)` / `threeFileSha256(dir)` / `trySymlink(target, path)` / `T1` | 测试项目配置、章正文写入、三文件哈希、软链接探测、章正文固定时间戳 | `T1` 与 `T0` 分开（`T0` 为错误信封/通用时间）；`trySymlink` 返回是否成功（Windows 权限差异） |
| `createFauxEnv()` / `createFauxModel()` | faux 模型环境与模型工厂（`FauxEnv` / `FauxModel` 类型） | 用例保留各自 `beforeEach` / `beforeAll` 时序，不把调用点提升到共享初始化 |
| `stubFakeDav(base)`（server） | WebDAV 内存假实现：`store` / `calls` 记录 + `deleteFailure` / `moveFailure` 注入；用 `vi.stubGlobal("fetch", ...)` 挂载；`configureCloud()` 提供默认 WebDAV 凭据配置 | 只覆盖归档所需 PROPFIND / MKCOL / PUT / GET / MOVE / DELETE |
| `stubStoreDav(options?)`（server `dav.ts`） | 与 `stubFakeDav` 并存的 WebDAV 内存假实现：`StoreDav`（`dirs` / `files` / `calls` / `failPut` / `failDelete` / `spy`）；传 `localBookDir` 时每次调用记录 `localDirExists` / `backupCount` / `depth`；用 `vi.stubGlobal("fetch", dav.spy)` 挂载 | 覆盖 PROPFIND（207 列直接子项）/ MKCOL / PUT / GET / MOVE / DELETE；用于断言云端推拉与备份时序 |
| `onCleanup(fn)`（server `lifecycle.ts`） | 注册 teardown 回调到 LIFO 栈；本目录唯一注册 `afterEach` 的地方 | 句柄先关、目录后删除；多回调按 LIFO 执行 |
| `http-error-table`（server） | 「只断言错误信封」的 `it` 块收成端点表 + `expectHttpError`；`status` / `code` / `message` / `fields` 四字段必填（`message` 支持字符串 / 正则 / `null`） | `fields` 三态：数组 = 精确键集、`null` = 断言**没有**该键、`"any"` = 原块未断言；`CASE_DIR` 占位为每行新建一个空临时目录 |
| `test-fixtures.tsx`（client，单文件） | 纯数据夹具、渲染 / 存储 stub 与无副作用断言 helper：`renderHtml`（`renderToString` 后剥 `<!--…-->` 注释）、`stubRailStorage`（按 key 写入 rail 布局偏好，key 由调用点传）、`projectConfigFixture`（`ProjectConfig` 基础对象 + 覆盖项）、`minutesAgo`、`textareas` / `buttonHtml`（HTML 切片）、`expectContains` / `expectMissing`、`outlineChapter` / `outlineVolume` / `outlineTree`（含 `OutlineNodeOptions` / `OutlineVolumeOptions` 选项类型） | ≤160 行、零注释；不建目录、不放装配逻辑、不碰 fs、不注册 vitest 钩子；名字不得以 `use` 开头；断言 helper 只读值，不得吞断言失败；到位后被 typecheck 收进 program |

**测试文件归并**：只合并**同目录**、**被合并源文件** ≤100 行的测试文件（合并结果为该目录的桶文件，不限行数），且不得含 `vi.mock` / 顶层 `vi.stubGlobal` / 依赖执行顺序的用例；合并后保留原 `describe` 名称与全部用例断言，源码扫描用例的相对定位路径须逐文件核对。

**边界（DAMP，不是 DRY）**：只搬「装配不变量」。文档逐字键集表、端点点位清单、用例内断言顺序**留在文件里**——它们是断言本体，搬走会让「改字段名」这类回归变成改常量后全绿（口径出处：SWE at Google ch12「测试要 DAMP」）。**teardown 唯一注册点 = `test-support/lifecycle.ts`**（本目录唯一注册 `afterEach` 的地方，LIFO 栈：**句柄先关、目录后删除**）——各模块各注册会把顺序交给 import 顺序（vitest 按注册逆序跑），一旦有人调 import 就变成「偶发 EPERM / 偶发连接泄漏」（Windows 上 `-wal` / `-shm` 还占着目录，`rmSync` 报 EPERM）。**硬规则**：harness 每个导出最多 2 个参数；出现由布尔 / 枚举决定走哪条路的共享函数，即视为抽错（Sandi Metz 的退化判据）。**导出名不得以 `use` 开头**——它们注册的是 vitest 钩子、不是 React Hook，而 ESLint 只开了 `react-hooks/rules-of-hooks`，会把顶层调用判成「Hook 必须在组件/自定义 Hook 内调用」（server 与 db 两个基座已各踩一次，现名 = `sandboxHome` / `projectCycle` / `tempDirs` / `tempDb`）。

### 度量

改动以 `git diff --numstat` 按**文件清单**汇总（删 / 增两栏分开，净减 = 删 − 增；`--stat` 的 `+/−` 混排会把新建 harness 的新增与库外在途改动一起算进去）。**计量面** = `packages/*/src` 与 `scripts` 下的 `*.ts` / `*.tsx` / `*.cts` / `*.mjs` / `*.js` / `*.css`（含测试与 `test-support`，不含 `docs/` / `AGENTS.md` / `README.md` / `CHANGELOG.md` 等非代码文件）；单卡核对命令 = `git diff --numstat <card-base>..<card-commit> -- 'packages/*/src' 'scripts'` 后按扩展名过滤。并核对「同一 `it` 的 `expect` 序列等价」：无损整理卡（helper / fixture / 表化）须保持原断言集合与语义等价；跨层重复行为测试删除卡须提供覆盖矩阵验收（每模块保留至少一层代表性断言、独立 oracle 逐块签核），不得借整理/表化弱化断言。验收命令固定为 `pnpm -r build && pnpm typecheck && pnpm --filter <包名> test && pnpm lint`（跨包测试读上游 `dist`，见上「跨包测试的 dist 陷阱」），收口卡再跑全量 `pnpm -r --workspace-concurrency=1 test`（Windows 并行全仓会把既有基线红从 12 条抬到 18 条，不得当基线）。重复率基线用 `npx --yes jscpd@5.4.3 --min-tokens 70 --min-lines 10`（不写入 `package.json`）与 `pnpm knip` **分别**记录，不合成单一百分比。

## 启动流程（生产态 / 单命令部署）

```
node packages/server/dist/index.js [projectRoot]   # 或安装态 npx ai-editor <目录>
```

- `projectRoot` = 创作根（优先级：argv 第 2 参 > `process.cwd()`；开发态的 `AI_EDITOR_PROJECT_ROOT` 见上，生产 / 桌面不读）。
- `detectProject`：根自身有 `project.json` → 打开（旧单项目部署兼容）；**无 → 读 `<创作根>/.ai-editor/config.json` 的 `lastProject`**（上次 open 成功的目录绝对路径）→ 该目录仍含 `project.json` 则直接打开（「开机回到上次那本书」）；路径已被删除/移动、`project.json` 损坏不可读 → **静默回待命**（书架页）。**打开/迁移失败（含未来版本库、data.db 损坏）→ 记日志 + 回待命**（与「宁回书架也不让坏数据把服务起不起来」语义一致；未来版本另有明确文案）——**绝不静默重建/删库**。开始/显式 open 均走**同一条开放管道**（迁移前快照、无路径删库重建、未来版本拒绝三态一致）。两者皆空 → 待命（不初始化、不建任何文件，前端引导 create/open）。
- 书架模式：创建书 = `创作根/books/<书名>/` 子目录（三数据文件）；`GET /api/v1/project/list` 扫描列书（待命态可用）。练习工作区（`kind = "practice"`）= `创作根/practice/<作家名>/`（`project.json` 带 `author_id`），三文件结构同构，`list` 一并列出（带 `kind` 与 `authorId`）。
- **端口策略 = 分段隔离**：分段唯一定义 = shared `PORT_RANGES`（守卫测试 = shared `constants.test.ts`，断言窗口两两不相交且落在合法端口区间）；三形态各自独占窗口，任何形态被占用后的 +1 兜底都出不了自己窗口：

| 形态 | 分段 | 被占时 |
| :--- | :--- | :--- |
| 桌面端（`packages/desktop` 显式传入） | `PORT_RANGES.desktop` | 窗口内 +1 |
| web 生产（bin / `npx ai-editor`） | `PORT_RANGES.web` | 窗口内 +1；实际端口由终端打印 |
| web 开发态（`pnpm dev` 的 server） | `PORT_RANGES.dev` | **严格单端口**（报错；Vite proxy 固定指向它） |

  - 为什么分段：三形态共用同一份 server 代码，兜底若跨形态游走会出现「Vite proxy 打到别的形态的 server」的**静默串数据**（dev proxy 是固定目标，无法跟随 +1）。桌面端分段刻意不动——已发布用户的 `localStorage` 偏好锚在其起点上。
  - 窗口选址（2026-09 核对 IANA 注册表）：三段都落在 IANA 已废弃登记项区间（`vat` / `rtmp-port` 一类无实现的遗留协议），真实数据库与中间件端口（MySQL 3306 / PostgreSQL 5432 / Redis 6379 / MongoDB 27017…）与系统临时端口区（Linux ≥ 32768 / Windows·macOS ≥ 49152）均在外；邻近**真在用**的协议（NVIDIA nppmp 3476 / STUN·TURN 3478 / NUT 3493）都落在桌面端窗口之外。服务只绑 `127.0.0.1`，跨机服务不构成冲突。
  - 环境变量 `AI_EDITOR_PORT` 仍可覆盖默认端口（仅 bin 直接执行入口读取，测试/多实例场景用）——**覆盖即绕过分段隔离**（有意保留的逃生口）。
- **绑定与访问**：默认绑定 `127.0.0.1`（不对外网开放）；启动提示的 URL 一律用 `127.0.0.1` 而非 `localhost`（IPv6 优先系统上 localhost 可能解析为 `::1` 导致连接被拒）。**不再自动打开浏览器**（服务启动只打印地址，由用户自己贴进浏览器）。
- SPA：`defaultClientDist` 双路径（monorepo 开发态 `../../client/dist` / 打包安装态包内 `client-dist`）挂载为 fallback；单进程 Hono 同时服务 `/api/v1` 与静态文件。
- 本地看界面：`pnpm start:test-project`（= `pnpm -r build` + 生产态启动 test-project；启动后终端打印实际端口，需手动在浏览器打开）。
- 调试日志：创作根 `.ai-editor/config.json` 的 `debug` 段（chat/request/usage/http 四类别；纯配置文件无 env 开关），见 config.md。
- 客户端首帧：服务端已代为先打开了上次的书 → 前端首帧若落在书架路由（`#/`）则直接进该书概览（`#/overview`）；点左栏顶部「书架」本身不弹回（仅首帧判定一次）。

## 构建与打包

```
pnpm -r build       # 按依赖序：shared → db → tools → agent → server → client（vite build，独立）
pnpm pack:test      # 构建 + 5 包 pack + npm 安装到 /tmp 测试目录（AI_EDITOR_PACKS_DIR / AI_EDITOR_TEST_DIR 可覆盖）
pnpm start:test     # 启动安装态服务
pnpm test:packed    # 一键串联（打包安装测试：tarball 安装态冒烟）
```

- **各包 `build` 先清自己的 `dist`**（`shared` / `tools` / `server` / `agent` / `db` / `desktop`，单行 `node -e "require('fs').rmSync('dist',{recursive:true,force:true})"`，不引 `rimraf`）：`tsc` 只覆盖不清理，源文件改名 / 删除后会留旧产物（如 `server/dist/decompose`），打进 `pnpm deploy` 的桌面包里变成幽灵模块。`client` 不需要——vite 的 `emptyOutDir` 已负责。
- **client 构建读仓库根 `CHANGELOG.md`**（「关于」的更新要点在构建期内联，见 `50-desktop.md` §4.2）：`packages/client` 的构建配置在加载时切片最后 `ABOUT_RELEASE_NOTE_LIMIT` 段 → 注入 `__RELEASE_NOTES__`。因此 client **只能在 monorepo 内构建**（它是 private 包、本就不发布）；构建机必须检出仓库根（CI 与 `pnpm -r build` 天然满足）。文件缺失即构建失败是**有意**的——沉默产出空列表会让「关于」变成空白页而无人发现。

### 桌面版（electron-builder）

```
pnpm --filter ai-editor-desktop build   # tsc：主进程 ESM + preload CJS（一个 tsconfig，.cts）
pnpm --filter ai-editor-desktop start   # 开发：构建后 electron .（in-process 起 server）
pnpm desktop:dist                                      # 全仓构建 + pnpm deploy + electron-builder（**当前平台**）
```

- **本地出 Windows 包必卡在文件锁（2026-11 实测）**：`pnpm desktop:dist` 能走完 deploy、拉齐 electron 与 builder 工具集（需**同时**给 `ELECTRON_MIRROR` 与 `ELECTRON_BUILDER_BINARIES_MIRROR`），但最后卡在 `EPERM: rename release/win-unpacked.tmp → win-unpacked`——`.tmp` 里的 `default_app.asar` 被某个句柄占住（`tasklist` 无 electron、`Get-Process` 无对应路径，`rm` / `rmdir` 都报「另一个程序正在使用」）。⇒ **Windows 包仍只由 CI 出**，本机不把本地出包当受支持路径。
- **离线拿 Electron 二进制**：`~/AppData/Local/electron/Cache/<hash>/electron-v<ver>-win32-x64.zip` 已在缓存里时，直接解压到 `node_modules/electron/dist` 并写 `path.txt`（内容 `electron.exe`）即可；镜像安装只用于「缓存里也没有」。
- **改主进程后要核桌面行为**：用开发态 `electron . --user-data-dir=<临时目录> --remote-debugging-port=<端口>`（界面缩放、窗口几何两轮都是此法验到 CDP 读数）。⚠ **CDP 驱动窗口几何走不通**：Electron 没有 `Browser.getWindowForTarget`（`-32601`），主进程是 ESM、inspector 里既无 `require` 也无动态 import（`ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING`）⇒ 可靠做法 = **注入 `desktop.json` 后重启，读启动日志 + PowerShell `GetWindowRect`**；**不要用 `SetWindowPos` 驱动尺寸**（实测它把高度写成 `0xAAAA` 垃圾值，应用会忠实落盘，反倒证明了采集链路准确）。

## 只能人工验的清单

自动化环境覆盖不到的部分（真实云盘、真实安装包、真实操作系统对话框、像素观感）。每条 = 验什么 + 判据；验完当场删掉对应条目，**不要**改写为「已验证」。

| 项 | 怎么验 | 判据 |
| :--- | :--- | :--- |
| Windows 安装全链路 | 下载 Release 的 `.exe` → 安装 → 启动 | 直达书架 → 新建一本 → 导入一个备份（书名应取自备份内文件，而非 zip 文件名） |
| 卸载器「清除使用数据」 | 卸载时选「是」，事先手工建一个**无签名**的同名目录 `<文档>\AI Editor` | 带签名文件的书库与 `%APPDATA%\AI Editor` 被清；**无签名同名目录必须仍在**（防误删负向用例）；选「否」则全部保留 |
| 安装器缓存副本 | 卸载后看 `%LOCALAPPDATA%` | `ai-editor-desktop-updater\` 不应再存在（安装时会新建；带 scope 的旧名残留也应被清） |
| Windows / macOS 品牌图标 | 从 Release 取回 exe / dmg，看安装器与任务栏（Dock）图标 | 不是 Electron 默认图；对照哈希可解 `node_modules/.pnpm/app-builder-lib@*/templates/icons/`（Linux 面已用该目录做过负控制） |
| 「关于」入口 | 真实菜单点「帮助 → 关于」，并在 200% 界面缩放下看宽度 | 弹窗出现；打包态菜单 / 推送通道 / preload 都正常加载；`2xl` 宽度档未被压窄 |
| 「新版本已下载」三按钮 | 真机升级到新版时看对话框 | 按钮排列与默认焦点符合设计；选「查看更新说明」后外链打开且**未**触发安装 |
| 更新闭环的两个小项 | 真机升级时顺手看 | 升级不弹 UAC（预期）；安装对话框 Esc / Enter 都走「稍后」 |
| 手动检查的负向用例 | 临时撤掉 Release 的 `latest.yml` 后点「检查更新」 | 弹「检查更新失败」，而不是假「已是最新」 |
| 原生文件对话框 | 首次启动选目录 / 书架「浏览…」 / 设置页「更改书库位置」 | 对话框可见可交互；选完重启能直达该书库 |
| macOS 菜单与 `shell.openPath` | 有 mac 环境时 | Edit 角色菜单（Cmd+C/V）正常；「打开书库 / 日志目录」能打开 |
| 浏览器形态的失败态像素 | 用 CDP 拦单个请求改 500（其余放行），逐页看一眼错误条 | 错误条不挤不散、按钮位正确（含 `character-rail` / `chapter-rail` 的重试钮 24px 在染色盒内） |
| 弹窗叠层 `Esc` | 画布打开连线抽屉 → 点删除 → 按一次 `Esc` | 只关最顶层（抽屉仍在、确认框已关） |
| Word / WPS 排版 | 打开一份实际导出的 `.docx` | A4 / 宋体小四 / 行距 / 分页 / 页码正确 |
| 聊天旁支按钮 | 配好模型后发一条长回答，生成中看「旁支」 | 流式态为 disabled 且有 `title` |

### 真实云盘（坚果云）验收

自动化只到「本地 WebDAV + mock fetch」；认证 / 配额 / 时区三项无法在 CI 覆盖。

1. 网页端 → 安全选项 → **添加应用密码**（不是账号主密码）；设置页「备份 → 云端备份」填云盘根 `https://dav.jianguoyun.com/dav` + 注册邮箱 + 应用密码 → 保存 → 测试连接（toast「连接成功，已写入并删除测试文件」；应用会在其下自动建立并使用 `ai-editor/` 工作目录）。
2. 立即备份 → 推送到云端：网页端应出现 `ai-editor/书名-<完整 projectId>/…-手动-<设备>-人物N-设定N-章N.zip`（书目录名带 id；名字过长被拒时回退为 `ai-editor-<id>` 或纯 `<id>`）。
3. 另一台机器（或换创作根）：同样配置 + 同一本书 → 打开项目 → 左栏「同步云端」：云端有份而本机无记录 ⇒ 弹**裁决框**；选「保留云端」后本机三文件被覆盖（覆盖前状态进 `.backups/`），**本机 `sessions/` 不动**。
4. 把自动备份频率设为「关闭」但保持自动推送开启 → 改一处数据 → 等过一个备份 tick：**云端不变**，面板只显示「有改动未进最新备份」与「自动推送不会触发」（自动推送随备份频率生效，见 `40-cloud-sync.md` §5）；把频率改回 10 分钟后手动备份一次，下一次有改动时 tick 应真的推。
5. 制造失败：WebDAV 地址改成不可达 → 点「同步云端」：只 toast「云端不可达（…），本地功能不受影响」、**角标不亮**；恢复地址后推一次 → 面板失败行消失（`lastAutoPushError` 的唯一清除点 = 任何一次推送成功）。
6. 配额 / 时区：坚果云免费账户 1GB/月上传流量；跨时区两台机器的份按**文件集合**判定（不看时间戳），不应误报「已同步」；超 500MB 的包被拒（`CLOUD_BACKUP_TOO_LARGE`）。
7. 凭据：`<创作根>/.ai-editor/cloud.json` 权限为 `600`；`project.json` / 备份 zip / 任何 API 响应里都不应出现密码。

- **本地拿 Windows 包验**（不推 tag、不碰 Release）：手动触发 workflow → 下载 CI artifact：

  ```bash
  gh workflow run desktop.yml --ref main -f release_tag=vX.Y.Z   # 手动触发（release_tag 仅决定资产挂到哪个 Release）
  gh run download <run-id> -n desktop-windows-latest -D /tmp/win-pkg
  ```

- **CI 出包范围（2026-09 起）**：只出 **Windows** 包；macOS/Linux 的 matrix 项**注释保留**，将来有真实用户需求再取消注释恢复三平台（GitHub runner 侧无额外成本，只是每次发版多跑两个 job）。`workflow_dispatch`（输入 `release_tag`）既是补包入口、也是手动出包入口。**每版的 Windows 资产 = 三件套**：`.exe` + `latest.yml` + `.exe.blockmap`（自动更新用；三样的各自作用见下一条）。

- **打包三段**：`pnpm -r build` → `pnpm --filter <desktop> deploy --prod packages/desktop/.deploy/app` → `electron-builder --config electron-builder.yml`（封装在 `packages/desktop/scripts/pack.mjs`）。`electron-builder.yml` 里 `npmRebuild: false` + `linux.executableName` 不可省（原因见 `50-desktop.md` §5 实测栏）。
- **自动更新的元数据（三资产缺一不可，2026-09）**：`electron-builder.yml` 的 `publish` 段（provider github + owner/repo）是两份元数据的前提——包内 `resources/app-update.yml`（更新器读它定位更新源，本地 `pnpm desktop:dist` 后可断言存在）与 Release 资产 `latest.yml`（版本 + sha512，**旧版靠它才知道有新版本**）；`.exe.blockmap` 供差分下载。`pack.mjs` 对 electron-builder 显式传 `--publish never`：**上传唯一路径 = `softprops/action-gh-release`**（两条上传路径会打架，且 CI 没有 GH_TOKEN 可交给 electron-builder）。验收口径：本地打包断言 `app-update.yml` 存在且含 owner/repo 与 `updaterCacheDirName: ai-editor-desktop-updater`；CI 包断言三资产齐全且 **`latest.yml` 里的 `url` 与上传后的资产名逐字一致**。⚠ **资产名不得含空格**（含空格时 GitHub 上传换成**点**（v0.0.43 实测 `AI.Editor-0.0.43-win-x64.exe`），而 electron-builder 在 latest.yml 里把空格换成**短横**，更新器按 yml 的 url 直拼 `/releases/download/<tag>/<名>`（`GitHubProvider.resolveFiles`，无资产清单回退）⇒ 404、更新全断）。因此 `artifactName` 固定为无空格的 `AI-Editor-<v>-win-x64.exe`（linux / mac 同规则；macOS 暂不出包，配置同步去空格，恢复出包时不用再修；故本地 `latest-linux.yml` 的 `url` 恒等于磁盘文件名，可当不变式断言）。
- **打包态启动冒烟不可省（2026-09 实测）**：`typecheck` / `lint` / 单测**全绿 ≠ 打包态能起**。v0.0.44 的 `updater.ts` 用 `import { autoUpdater } from "electron-updater"`（该包是 CJS），`tsc` 不报、开发态也看不出来，打包启动直接 `SyntaxError: The requested module 'electron-updater' does not provide an export named 'autoUpdater'`（Electron 的 ESM loader 与 Node 的 CJS 具名导出探测不一致）——现改为默认导入 + 解构。**改主进程依赖/import 后必跑，唯一实现 = `node packages/desktop/scripts/smoke.mjs`**（先 `pnpm --filter ai-editor-desktop build && node packages/desktop/scripts/pack.mjs`）：判据 = 90s 内日志出现「菜单已就绪」（退路 = server 启动行，命中打 `::warning::`；`SyntaxError` / `Uncaught Exception` 即失败），CI 在 `desktop.yml` 出包后跑同一条命令，失败即红、坏包不上传。
  - 脚注（手工自查，2026-09 实测；只用于**本地无 Windows 产物时验 win32 分支**）：本地只有 Linux 产物可先跑 `smoke.mjs` 过 linux 分支；win32 分支的互验只能这么跑——临时把 `isUpdateSupported()` 改成 `return true`，重打包后 `APPIMAGE=/tmp/fake.AppImage node packages/desktop/scripts/smoke.mjs`（环境变量直接透传给它 spawn 的产物），期望日志出现 `[info] Checking for update` / `[error] Cannot find latest-linux.yml … 404`（网络与错误路径都真跑）；随后 `git checkout -- packages/desktop/src/updater.ts` 并重新 build+pack，别把变异产物当成品。

- **真机更新验证（两版闭环，只能人工）**：发 vX（首个带更新能力的版本）→ 真机装 `AI-Editor-vX-win-x64.exe` → 发 vX+1（确认三资产已挂在 Release）→ 启动 vX：应弹「新版本 vX+1 已下载」→ 点「立即重启安装」→ 重启后 菜单 → 帮助 里的版本号应为 vX+1。⚠ **老版本（无更新器）不可能自动升上来**，这一跳必须手动装一次；日志看 `<userData>\logs\ai-editor.log`。
- **Electron 二进制不再随 install 下载**（Electron 42+ 移除 postinstall，改懒下载）：`pnpm install` 不碰二进制；开发态首次 `pnpm --filter <desktop> start` 会打印 `Downloading Electron binary...` 并下载（此时才需要 `ELECTRON_MIRROR`）；打包时 electron-builder 自行下载所需二进制。`ELECTRON_SKIP_BINARY_DOWNLOAD` 已失效，手动预下载用 `pnpm --filter <desktop> exec install-electron --no`。
- **首次装 electron 二进制可能很慢**（从 GitHub 下载 ~100MB）：可临时给环境变量 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ ELECTRON_CUSTOM_DIR='{{ version }}'`（**不写进仓库配置**——CI 与其他开发者的拉取源不应被改写）；该变量只在开发态首次启动（懒下载）与 `install-electron` 手动预下载时生效。**打包时还会拉第三方的工具集**（winCodeSign / nsis / 图标转换），GitHub 不可达时需**同时**给 `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`，否则 electron-builder 在下载阶段就 `TLS` 报错。
- **原生模块**：`asarUnpack` 放 `**/*.node`，产物在 `release/linux-unpacked/resources/app.asar.unpacked/`。
- **平台矩阵**：win-x64（nsis，`oneClick: false` 让用户能选安装目录）/ mac-{arm64,x64}（dmg）/ linux-x64（AppImage）。**不签名**（macOS 首次需右键打开、Windows 有 SmartScreen 提示——README 写明）：`mac.identity: null` 显式关签名，否则 CI 在 macOS runner 上会尝试签名而失败。**Windows 自动更新不受此影响**（更新器在 `publisherName` 为空时跳过 Authenticode 校验，见 `50-desktop.md` §5.2）；macOS 自动更新才以签名/公证为硬前置。
- **本地占用**：`.deploy/`（依赖部署，约 220MB）与 `release/`（含 AppImage ~158MB）均不入库（gitignore）；`pack.mjs` **在 finally 里清 `.deploy`**——留在 workspace 内会让 pnpm 的依赖状态检查误判（`.deploy/app` 是 workspace 外的 package.json + node_modules，之后任何 `pnpm` 脚本都会报「需重建 modules 目录」而中止）。
- **CI 影响**：`publish.yml` 的 `pnpm install --frozen-lockfile` 现会连带拉 electron 二进制（~100MB，仅 tag 触发，不阻塞日常）；桌面安装包由独立的 `desktop.yml` 出（见下）。
- **验收硬判据**（K0 已过，回归时重跑）：① 主进程能 load better-sqlite3 并建库；② 产物含 `*.node` 且能起服务；③ 打包体启得起窗口（CDP 可读 `window.aiEditorDesktop`）。

发布脚本链：`scripts/sync-version.mjs`（`pnpm release:version X.Y.Z` 同步版本，只改 version 字段）、`scripts/publish-packages.mjs`、`scripts/verify-installed.mjs`（发布后冒烟：先 `npm view` 轮询 5 包 registry 可见，再 mkdtemp 安装并断言 version/`.bin/ai-editor`/短时启动输出「服务已启动」）。

## 正式发布链路

**发布形态**：5 个包（shared/db/tools/agent/server）全部发布 npm；用户只装 `@whispering233/ai-editor-server`（bin `ai-editor`），其余 4 个包由 npm 自动拉取；`client` 保持 private 不发布（SPA 构建产物随 server 包分发）。发布链路是本仓唯一的 CI（`.github/workflows/`，仅 push `v*` tag 触发）。

**桌面版与 npm 同一 tag 发布**：`.github/workflows/desktop.yml` 与 `publish.yml` / `release.yml` 同触发（push `v*` tag），**当前只跑 windows-latest**（`pnpm -r build` + `node packages/desktop/scripts/pack.mjs --win nsis`），产物经 `softprops/action-gh-release` 挂到该 tag 的 Release（Release 通常已由 `release.yml` 建好，此 action 只挂资产），并额外上传 CI artifact（`desktop-windows-latest`）供本地下载验。**挂资产前先跑一次启动冒烟**（`scripts/smoke.mjs`，失败即 job 红、坏包不挂）——挂的资产是**三件套**（`.exe` + `latest.yml` + `.exe.blockmap`）——**缺 `latest.yml` ⇒ 所有旧版的检查更新直接失败**，缺 blockmap 只损失差分带宽；用 `workflow_dispatch` 手动补包时同样必须补齐三样（同名资产会覆盖）。**workflow 一律不写 pnpm `version`**——版本从根 `package.json` 的 `packageManager` 读（单一事实源；写死会在升级时静默漂移：2026-09 升 pnpm 12.4.2 时 `publish.yml` 实际残留 `11.22.0`，已改）。⚠ tag 纪律同下（一次只推一个 tag）。

```
0. gh auth status（多账号环境先 gh auth switch——发布/推送用的账号必须是仓库 owner）
1. 更新根 CHANGELOG.md：把 Unreleased 条目搬运为新版本段（`## [vX.Y.Z] - <日期>`，不带主题后缀；只写条目、不写引用块摘要段——格式口径见该文件头）
2. pnpm release:version X.Y.Z（--dry-run 预览）——同步 5 个发布包 + client + desktop + 根 package.json 版本
3. git add -A && git commit -m "chore(release): 发布 vX.Y.Z"
4. git tag -a vX.Y.Z -m "vX.Y.Z"（手动 annotated tag，轻量 tag 不触发发布规范）
5. git push origin main
   git push origin vX.Y.Z
   ⤷ 纪律：tag 永远单独一条 push 命令，**不要攒着补推**（`--tags` / `--follow-tags` 一次新建 >3 个 tag
     时 GitHub 丢弃 tag 事件 → workflow 静默不跑，tag 本身却推上去了；详见「发布管道坑记录」）
   ⤷ 自检（列出命中该 commit 的 run 名；**空** = 事件被吞，按「发布管道坑记录」删 tag 后再单独推恢复）：
     gh api "repos/whispering233/ai-editor/actions/runs?per_page=10" \
       --jq ".workflow_runs[] | select(.head_sha==\"$(git rev-parse vX.Y.Z^{commit})\") | .name"
     ⤷ 必须带 `^{commit}` 做比较值：annotated tag 的 `git rev-parse vX.Y.Z` 返回的是 **tag 对象 SHA**，
       与 run 的 `head_sha`（= 提交 SHA）永不相同（2026-09-20 实测）。
     ⤷ **不要用 `?head_sha=` 过滤参数代替上句**：2026-12-03 实测 v0.0.80 三个 run 已在跑
       （`per_page=10` 列表里 `head_sha` 逐字等于 `v0.0.80^{commit}`），而带 `?head_sha=<同一 SHA>`
       查询返回 `total_count: 0`——该过滤对 tag push 事件不可靠，照它判断会去删/重推已触发的 tag。
→ CI（.github/workflows/）：release.yml 从 CHANGELOG.md 按 tag 建 GitHub Release；
  publish.yml 5 包 npm 发布（OIDC Trusted Publisher）+ verify-installed 安装态冒烟
```

**prepack / postpack 的中断自愈**：`prepare-package-for-publish.mjs` 在替换前把原 `package.json` 备份为 `.package.json.publish-backup`。正常路径有两条：`pnpm pack` / `pnpm pack:test` 由 `postpack` 恢复；正式发布由 `publish-packages.mjs` 的 `--ignore-scripts` + `finally` 主动恢复（不走 postpack）。进程被中断（Ctrl-C / 崩溃）时两条恢复都不会跑，包内 `package.json` 停在「真实版本号」——下一次 `pnpm install` 会把同仓兄弟包按 registry 解析，表现为「改了代码没生效 / 装不上」，且没有任何提示。修复：脚本 `main()` 开头先检测残留备份并恢复，**必须早于 `workspace:` 扫描**（残留包已无 `workspace:`，否则会走「跳过」分支永久停坏）；`exit` / `SIGINT` / `SIGTERM` 同步兜底**只在未正常收尾时回滚**——正常收尾必须把备份留在盘上交给 `postpack` / `finally`，否则一退出就把替换结果写回去（registry manifest 会带 `workspace:*`，即 `EUNSUPPORTEDPROTOCOL`）。守卫 = `packages/server/src/publish-scripts.test.ts`（自包含假 workspace 根 + 真实进程；脚本没有自己的包，挂 server 包随 `pnpm -r test` 进 CI；两例分别咬「残留备份恢复」与「正常收尾备份仍在」）。

脚本约束（`scripts/publish-packages.mjs`）：**运行平台 = Linux**（CI 跑 `ubuntu-latest`）——它调 `npm` / `tar` / `node` 时**不经 shell**，而 Windows 上 `npm` 是 `.cmd`、Node 20+（CVE-2024-27980 修补）禁止直接 spawn ⇒ **Windows 本机不跑发布脚本（含 `--dry-run`）**，要演练用 WSL 或直接跑 CI；这与 `pack.mjs` 按命令选 shell 的口径**有意分歧**（后者必须在 Windows 打包机上跑）；`scripts/verify-installed.mjs` 同理。依赖序硬编码 shared → db → tools → agent → server；每包先 `npm view <name>@<version>` 判重（**仅 E404 视为未发布**，网络错误直接中止）——重跑幂等安全；`npm pack` 后 `tar -xOf` 断言包内 package.json 无 `workspace:` 残留；`GITHUB_REF=refs/tags/vX.Y.Z` 时校验 tag 与包版本一致（不一致中止，防漂移误发）。本地验证链路（pack 安装冒烟）见上节 `pnpm pack:test` / `pnpm test:packed`。

前置（一次性，npmjs）：账号开 2FA；5 个发布包各配置 Trusted Publisher（GitHub Actions / whispering233/ai-editor 仓库 / publish.yml 工作流）。**token 能力边界（2026-09-11 实测修订）**：本仓 granular token **可以执行 `npm deprecate`**（实测 10 条成功、无需 OTP）；被拒的是账号/组织/设置类操作（`npm profile get` → 403，npm 2026-07-31 起限制 bypass-2FA token 的设置类操作）。`unpublish` 未实测（不可逆）——官方文档仍列为需 2FA 的敏感操作，真要 unpublish 请备好 `--otp`。2027-01 起 bypass-2FA token 将失去直接发布能力，本仓已用 OIDC Trusted Publisher 不受影响。

## 变异/探针验证的安全姿势（2026-09 实测踩坑）

验证代理（oracle）常需“改坏代码看测试是否咬人”，**禁止在仓库内做硬链接副本后用就地截断写**：

- `/tmp` 与仓库常不在同一文件系统 → `cp -al` 会产生**空副本**；
- 改用同文件系统的硬链接副本后，Python `open(path,"w")` / 多数脚本的**就地截断写会写穿 hardlink**（同一 inode）→ **污染源仓库**（真实发生：一次变异把 `if (false && …)` 写进了 `packages/tools/src/proposal/delta.ts`，靠 `git checkout --` 恢复）。

**安全姿势（择一）**：① `cp -r` 真副本 + 软链 `node_modules`；② `git worktree add /tmp/... <ref>`（然后装依赖/软链）；③ 只把待变异文件复制到 `/tmp` 后用 `git stash` 手段对照。变异后恢复必须**复跑全量回归**再报告结论。

## 发布管道坑记录（供后续发布参考）

- **GitHub Actions 的 Node 20 弃用告警（2026-09 首现，仅告警）**：`actions/upload-artifact@v4` 与 `softprops/action-gh-release@v2` 被强制跑在 Node 24（`Node.js 20 is deprecated`），任务仍成功。触发条件 = 上游改成硬报错，或两个 action 各抬一个 major（`upload-artifact@v5` / `action-gh-release@v3`）；届时三个 workflow 共用到的 `actions/*` 一并核对。

- **传递依赖的上游破坏只能靠「无锁安装」发现**（2026-10 实录）：`pi-coding-agent@1.0.4` 对 `pi-codemode` 声明 `^1.0.4`，而上游 `1.2.0` 移除了 `MCP_TYPESCRIPT_PREAMBLE` 导出 ⇒ 消费者全新 `npm install` 解到 `1.3.0`，server 启动即 `SyntaxError`。本仓 `pnpm-lock.yaml` 锁在 1.0.4（`pnpm test` / `typecheck` 全绿），**根本看不到**。当时的修法 = 把该包写成发布包的直接依赖 + 精确版本（解析锁）——【**必须声明在消费者安装的那个包**：`server`（`agent` 也写上，便于单独消费 agent 时同理安全）】；**只写中间层会失效**：实测 npm 把范围最大值挂安装根、把精确版本嵌回中间层 ⇒ `pi-coding-agent` 仍拿到不兼容版本（v0.0.59 首发因此白费一次）。**现状（pi 1.3.0 起）**：上游自己把内部 pi 依赖全部写成精确版本（`chord` 依赖已删）⇒ 那两个 `pi-codemode` 解析锁已随之移除，lockfile 里只剩单一 pi 版本；**验收口径不变** = `pnpm pack:test` + `pnpm start:test`（或 CI `verify-installed`）——**改 pi 版本时与发布前必须跑一次**。
- **`verify-installed.mjs` 的等待子进程退出有竞态**（2026-10）：裸 `await once("exit")` 在子进程**已退出**时永不 settle ⇒ Node 退出码 13，把「包已发布成功」误报成 Publish 失败。修法 = 先判 `exitCode`/`signalCode`，再加 SIGKILL 兜底超时。
- npm 12 publish 在 postpack 恢复后生成 registry manifest → prepack 替换只影响 tarball（manifest 残留 `workspace:*`，`npm install` 报 EUNSUPPORTEDPROTOCOL）→ 发布前主动替换 + `--ignore-scripts`
- CI node 22 自带 npm 10.9.8 **不支持 OIDC 发布认证** → CI `npm install -g npm@latest`
- npm 12 发布自动生成 sigstore provenance，npmjs 校验 manifest `repository.url` 一致（E422）→ 各包补 `repository` 字段
- setup-node 注入占位 `NODE_AUTH_TOKEN` 优先于 OIDC → 发布前 `delete process.env.NODE_AUTH_TOKEN`
- registry 文档缓存传播延迟（dist-tags 即时、`npm view`/install 短暂 404/ETARGET）→ verify-installed 先 `npm view` 轮询 5 包可见（20×30s = 10 分钟窗口）再 install
- **一次 push 新建 tag >3 个 → GitHub 丢弃 tag 事件**（官方文档 push 事件：「Events will not be created for tags when more than three tags are pushed at once.」；`create` / `delete` 事件同限）。2026-09-15 实证：`git push --tags` 补推积压的 4 个 tag → 远端 tag 全在、Actions 零 run、npm 无版本（删除其中 v0.0.38 后单独重推，Publish + Release 立即触发并发布成功）。**纪律**：发布只走 `git push origin main && git push origin vX.Y.Z`，tag 不积压、不用 `--tags`/`--follow-tags` 批量补。**恢复**：远端已有的 tag 重推是 no-op（不产生事件），必须先删再推，且一个 tag 一条命令——删 tag 不占「新建」额度、只删不建也不会触发：

  ```bash
  git push origin :refs/tags/vX.Y.Z && git push origin vX.Y.Z   # 分两条命令最稳
  gh api "repos/whispering233/ai-editor/actions/runs?head_sha=$(git rev-parse vX.Y.Z^{commit})" --jq .total_count  # >0 = 已触发（`^{commit}` 不可省，见上）
  ```

- 发布方式细节：发布前主动执行 copy-client-dist（server 的 SPA 随包）+ prepare 替换 workspace:*，然后 `npm publish --access public --ignore-scripts`（跳过 prepack/postpack 钩子），发布后 finally 主动 restore 恢复

## 桌面版打包坑记录（v0.0.40 起实测）

- **`updaterCacheDirName` 派生自包名且不可配置**（`app-builder-lib/out/appInfo.js` 只有 getter：`sanitizeFileName(name).toLowerCase() + "-updater"`）：带 scope 的包名会在 `%LOCALAPPDATA%` 下生成 `@whispering233ai-editor-desktop-updater\` 这种拼音式目录名——要名字干净只能改 package.json 的 `name`（desktop 包因此**有意不带 scope**）。另：NSIS 默认卸载器**不删**这个目录（electron-builder#9505，约 130MB 安装包副本），本项目在 `installer.nsh` 里无条件清理（属程序文件，非用户数据）。
- **`nsis.include` 路径相对 buildResources 目录**（默认 `<projectDir>/build`），**不是**相对 projectDir：`app-builder-lib` 的 `getResource()` 先查 build 目录的文件清单、再 `path.resolve(buildResourcesDir, custom)`。写 `include: build/installer.nsh` 会被解析成 `build/build/installer.nsh` 而报错——**正确写法 = `installer.nsh`**（`50-desktop.md` §5.1 的自定义卸载脚本靠它加载）。
- **`gh release upload` 按「本地文件名」命名资产（2026-09-16 实测踩三次）**：想覆盖 Release 上的 `latest.yml`，必须让**本地文件就叫 `latest.yml`**（放到专用目录里再传）——传 `backup/latest.yml.bak` 或 `/tmp/orig-latest.yml` 只会**新建**一个同名资产而**原 `latest.yml` 不会被覆盖**（`--clobber` 只覆盖同名）。验收方式：传完必须重新 `gh release download` 一次并比对 `sha256` 与资产清单（多出杂项资产就是没传对）。
- **NSIS 脚本可本地先验证语法**（不必推 CI 才发现）：`apt install nsis` 后用 `makensis` 编译一个最小包装工程（`Unicode true` + `!include "installer.nsh"` + 在 Uninstall section 里 `!insertmacro customUnInstall`）即可；只有一个 `WriteUninstaller` 的预期警告。
- **桌面包缺 SPA ⇒ 能启动但界面是 404 JSON**。server 的 SPA 走「`<server>/client-dist`」兜底路径（`server/src/index.ts` 的 `resolveClientDist`），而该目录**只在 server 包 prepack 时生成**（`scripts/copy-client-dist.mjs`）；桌面打包走 `pnpm deploy`，**CI 上那个目录从未生成** → 包内无 SPA，窗口只显示 `client/dist 未构建` 的 JSON。⚠ **本机测试会骗你**：开发机常常残留着旧日 `packages/server/client-dist`，于是本地包能跑、CI 包不能——v0.0.40 的 Windows 包就是这样发出去的。现 `pack.mjs` 在 deploy **之前**先跑同一个 copy 脚本，并在 deploy **之后**断言 `client-dist/index.html` 存在（宁可在打包阶段红）。
- **Windows：只有 `pnpm` / `npm` 必须经 shell，node 一律不过 shell（2026-11 修正）**。Windows 上 pnpm 是 `.cmd` 包装脚本，而 Node 20+（CVE-2024-27980 修补）**禁止直接 spawn `.bat`/`.cmd`**：不带 shell 是 `spawnSync pnpm ENOENT`，指定 `pnpm.cmd` 是 `spawnSync pnpm.cmd EINVAL`（两种写法各失败一次）；正解 = 对这类命令 `execFileSync(..., { shell: true })`（仅 Windows 开，官方解法见 nodejs/node#52681）。**反方向同样致命**：`pack.mjs` 用 `process.execPath` 跑 `copy-client-dist.mjs`，`shell: true` 会把它包成 `cmd /c "C:\Program Files\nodejs\node.exe …"`，cmd 在空格处截断 ⇒ `'C:\Program' 不是内部或外部命令`（Node 装在默认路径就必现，v0.0.72 期间实测）。现判定 = `process.platform === "win32" && SHELL_COMMANDS.has(cmd)`（集合只有 `pnpm` / `npm`）。参数本身仍不得含空格（将来若出现含空格路径，改用 cross-spawn 或显式引号）。
- **Windows：`executableName` 必须显式设**，与 linux 同因——不设会用含 scope 的包名推导出非法可执行名（`@`）。
- **补包入口（不要重推 tag）**：某平台在 tag 运行时失败（如 v0.0.40 的 Windows），**不要** `git push :refs/tags/X && git push origin X`（会把 tag 指向改到修复后的 commit）；`desktop.yml` 有 `workflow_dispatch`（输入 `release_tag`）——从当前 ref 构建、资产挂到指定 Release（同名资产覆盖）。npm 包的对应处理：`publish-packages.mjs` 本身幂等（已存在版本跳过）。
- **同一个 tag 的三个 workflow 互不阻塞**：`release.yml`（建 Release）→ `publish.yml`（npm 5 包）+ `desktop.yml`（Windows 安装包）；`release.yml` 通常是第一个完成的（十几秒）。
