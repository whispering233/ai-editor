# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡，完成后清卡（历史见 `CHANGELOG.md`）；未排期项进 `backlog.md`；执行纪律见 `AGENTS.md`「协作流程」。

## 当前：工具阻塞项治理（4 张卡）

**背景（已取证）**：`feature/server` 合入后 pi-lens 对本仓报 10 个 `blocking`，逐条核对**全部是既有代码**——`relation.ts` 的 4 处 `as unknown as` 与 `migration.ts` 的 SQL 插值在合并前的 `main` 上逐字存在；`http-dispatcher.ts` 的两处 `object` 参数是 undici 6.28.1 的 `factory` / `clientFactory` 签名原样。本轮只做「就地注明不变量」，**不改运行时行为、不重构**，也不动已登记的 Windows 本机测试红（`backlog.md` §开发环境）。

**口径（已核实，非待定）**：

- `relation.ts` 的断言是 drizzle `.all()` / `.get()` 与行映射器 `rowToRelationRow` 之间的等价性声明，同族先例 = `db/src/queries/entity.ts`（8 处）、`document-snapshots.ts`（2 处）、`document.ts`（1 处）的 `SAFETY:` 措辞 → 照同族写法。
- 三处 SQL 插值**不可能参数化**：`inPlaceholders()` 只产出 `?` 占位符（值仍经 `.run(...)` 绑定）；`migration.ts` 的表名来自 `currentSchemaSnapshot()`（内存库按本仓 DDL 现建后读 `sqlite_master`），不是请求输入；测试辅助的 `table` 是 `"relation_records" | "delta_records"` 字面量联合。⇒ 照 `server/src/routes/outline.ts` 的既有先例写「来源一句 + `// pi-lens-ignore: sql-injection`」。
- `http-dispatcher.ts` 的 `options: object` **不得收窄**：undici 6.28.1 自己就是 `pool.d.ts:33 factory?(origin: URL, opts: object)`、`agent.d.ts:20 factory?(origin: string | URL, opts: Object)`、`proxy-agent.d.ts:26 clientFactory?(origin: URL, opts: object)`；收窄成 `Pool.Options` 会因参数逆变赋不进 `factory` / `clientFactory` 字段。

**执行前提**：

- 改动全在 `db` / `server` / `AGENTS.md`，**不触 `shared`** ⇒ 无需 `pnpm -r build`。
- 单包测试 filter 必须与 `package.json` 的 `name` 逐字一致：db = `@whispering233/ai-editor-db`、server = `@whispering233/ai-editor-server`。
- 本机 `git worktree` 跑不了验证（缺 `node_modules` / `dist`，`pnpm -r exec` 直接拒跑）⇒ 卡在主 worktree 单写者执行，一卡一 commit。
- 每卡完成判据统一：`git log` 含新 commit + `git status` 干净 + 卡面「验证」栏全绿 + `lens_diagnostics source=lsp scope=paths` 对该卡所列文件、该规则 **0 命中**。

| # | 卡片 | 依赖 | 范围 |
| :--- | :--- | :--- | :--- |
| 1 | db：`as unknown as` 补不变量声明 | — | `db/src/queries/relation.ts`（4 处） |
| 2 | SQL 插值：注明来源 + 抑制 | — | `db/src/queries/migration.ts`、`server/src/consistency.ts`、`server/src/consistency.test.ts` |
| 3 | undici factory 参数的 `object` | — | `server/src/http-dispatcher.ts`（2 处） |
| 4 | AGENTS.md 登记抑制口径 | 1,2,3 | `AGENTS.md`「代码级硬约束」 |

### 1. db：`as unknown as` 补不变量声明

- **范围**：`packages/db/src/queries/relation.ts` 中 `grep -n 'as unknown as'` 的四处——`listRelations` 的无投影 `.all()`、`getRelation` 的无投影 `.get()`、`listDanglingRelations` 的关系全列 `.all()` 与 `entities` 投影 `.all()`。**只动注释；表达式逐字不变**，除非满足下面第二条判据。
- **判据**：
  1. 无投影三处用同族措辞：「`SAFETY:` 无投影 select() 返回 relation_records 全部列，widen 成列名映射的记录类型与 `rowToRelationRow` 的假设一致」。
  2. `entities` 投影那处**先验证断言是否多余**：删掉 `as unknown as …` 后若 `pnpm typecheck` 仍绿（drizzle 投影 select 的返回类型本就与 `{ id, deleted_at }` 同形），则**删断言**（比加注释更强）；若 typecheck 变红，加一句只描述该投影的等价性（禁止复用全列措辞）。
  3. `SAFETY:` 必须紧贴 cast 所在语句上方（`require-safety-comment-for-as-unknown-as` 只认直接相邻的注释块；中间夹空行或第二条注释即失效）。
- **验证**：`pnpm typecheck`、`pnpm lint`、`pnpm --filter @whispering233/ai-editor-db test`；lens 该规则对 `relation.ts` 0 命中。
- **不做**：不改 `rowToRelationRow` 入参类型、不新建 `RelationDbRow` 类型、不重构 drizzle 查询（属另一个卡，收益未验证）。

### 2. SQL 插值：注明来源 + 抑制

- **范围**（三处生产代码 + 一处测试辅助）：
  - `db/src/queries/migration.ts`：`SELECT COUNT(*) AS c FROM "${table}"`；
  - `server/src/consistency.ts`：`relation_records` 与 `delta_records` 两条 `UPDATE … IN ${inPlaceholders(...)}`；
  - `server/src/consistency.test.ts`：`deletedAtOf` 辅助的 `SELECT deleted_at FROM ${table} WHERE id = ?`。
- **判据**：四处各写「一句来源说明 + `// pi-lens-ignore: sql-injection`」，与 `server/src/routes/outline.ts` 的 `cascadeSoftDelete` 同形；**SQL 文本与 `.run(...)` / `.get(...)` 的绑定参数逐字不变**；`pi-lens-ignore` 只写 `sql-injection` 一个规则 id，不夹带其它规则。
- **验证**：`pnpm typecheck`、`pnpm lint`、`pnpm --filter @whispering233/ai-editor-db test`、`pnpm --filter @whispering233/ai-editor-server test`（既有红见 `backlog.md` §开发环境）；lens 该规则对上述文件 0 命中。
- **不做**：不改用 `PRAGMA table_info` 绕过；不给 SQLite 表名做「字符串白名单拼接」包装（新增一层假安全面，收益为零）。

### 3. undici factory 参数的 `object`

- **范围**：`packages/server/src/http-dispatcher.ts` 的 `createUndiciClient` 与 `createUndiciOriginDispatcher` 两个 `options: object`。
- **判据**：各写一句「与 undici 的 `factory` / `clientFactory` 签名对齐（`pool.d.ts` / `agent.d.ts` / `proxy-agent.d.ts` 均为 `opts: object`），收窄会因参数逆变赋不进该字段」+ `// pi-lens-ignore: no-bare-object-param`；**参数类型注解逐字不改**。
- **验证**：`pnpm typecheck`、`pnpm lint`、`pnpm --filter @whispering233/ai-editor-server test`；lens `no-bare-object-param` 对该文件 0 命中。
- **不做**：不换 `Record<string, unknown>`（同样不是上游签名，只是换一种不匹配）、不改函数返回值 / 不删 `withUndiciErrorListener` 包装。

### 4. AGENTS.md 登记抑制口径

- **范围**：`AGENTS.md`「代码级硬约束」新增一条（≤ 5 行）。
- **判据**：写明三件事——①`pi-lens-ignore: <rule>` 只允许用于「结构已保证、工具无法验证」的两类固定形状（占位符插值 / schema 快照表名），且必须同级写明来源；②undici `factory` / `clientFactory` 的 `opts: object` 是与上游 d.ts 对齐，禁为过 lint 收窄；③`SAFETY:` 措辞沿用 `relation.ts` / `entity.ts` 同族写法，不得新起第二种说法。
- **验证**：`AGENTS.md` 行数 ≤ 200（当前 165）；`pnpm lint`（markdown 不参与，但确认无副作用）；卡 1~3 的 commit 已存在（依赖判据）。
- **不做**：不把口径写进 `docs/design/`（它属代码级实现约定，不进合同文档）。

## 上一轮

上一轮两批并行完成：服务端第二轮工程治理（13 张卡，逐卡验证）与前端补漏 + 清账（五张卡：人物详情离开守卫 / 切章卸载 flush 可见 / 样式账本清零 / 失败不伪装成空态 / 错误文案收尾）。变更事实见 `CHANGELOG.md`；契约见 `docs/ui/DESIGN.md`，新增的代码级硬约束（项目上下文正名、聚焦上下文与迁移模块的归属、响应自检与单例自愈单源、备份条目形状、批量计数查询、数值常量单源、注释不写行号）已登记进 `AGENTS.md`。

- 未排期项见 `backlog.md`：§前端/UI（含三条「需要真实失败才能看到」的验证残留）、§服务端工程（`serveStatic` 换芯、对外口径三项、`knip`、软删级联两份、大纲 `summary` 无服务端上限等）。
- 本轮明确不做、已登记能力项：键盘可达性族 / 定位入口族 / 首访外观三件 / 画布右键菜单 / 红淡底与 `bg-muted` 状态标记的对比度。
