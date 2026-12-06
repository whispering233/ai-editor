# AGENTS.md

面向编码 agent 的协作入口。**设计文档是单一事实来源**：本文件只回答「读什么」「怎么协作」，并登记设计文档不承载的**代码级硬约束**——凡能在 `docs/` 里查到的内容，这里不复述。

## 文档即契约

**文档地图与阅读顺序 = `docs/docs-map.md`**（唯一索引来源，本文件不复述）。

- 改动前先读对应文档；发现文档之间或文档与代码矛盾，**先停下提问**，不要自行发明。
- pi 的行为以 `node_modules` 里实际安装的 `@earendil-works/*` 代码 / 类型为准，禁止凭记忆写接口。

## 协作流程

- 任务以 `docs/design/tasks.md` 为清单：垂直切片、一次一张、一卡一 commit、独立验证；卡内不做卡外顺手改动，完成后清卡并汇报。
- 每卡「实现 fixer + 独立验证 oracle」双代理；并行卡片用临时分支 + `git worktree`（**一 cwd / 一 worktree 只允许一个写者**）。**worktree 里可以直接跑验证，但必须先 `pnpm -r build`**：pnpm 12 首次 `exec` 会在 store 命中时自动 install（不再报 `ERR_PNPM_UNSAFE_TASK_RUN_STATE_PATH`），而未 build 时下游只读上游 `dist` ⇒ 得到 `Cannot find module` 假红（2026-12 实测：`pnpm -r build` ≈27s，随后 client typecheck 通过）；验证结论仍以 main 复跑为准（两处 `dist` 口径可能不一致），验证后合回 main 并删临时分支。
- 并行派工硬要求：子代理必须显式 `context: "fresh"`（默认 fork 会把父会话的编排叙事当成自己的进度）；任务卡必须带硬完成判据（`git log` 含新 commit + `git status` 干净，无 commit 不许报 PASS），并要求汇报附 commit hash / 命令输出。
- 验证命令：`pnpm typecheck` / `pnpm lint` / `pnpm -r test`。**单包测试的 filter 必须与 package.json 的 `name` 逐字一致**（桌面包名无 scope = `ai-editor-desktop`），写错会打印 `Scope: 0 of 8 workspace projects` 并静默空跑；fresh clone 先 `pnpm -r build` 再 typecheck；UI 改动额外用浏览器核一次像素（**核前必须整页重载**：`#/` 之间的 `goto` 是同文档导航，不会重新拉 bundle，曾因此得出一轮「功能没生效」的假阴性；**重载前必须 `pnpm -r build`**：服务端发的是 `packages/client/dist`，不重建就是对着上一版 bundle 验收——已实测过一次（`dist` 里还留着源码早删掉的字样），半条链路白验）；改桌面版主进程（依赖 / import）后必须跑打包态启动冒烟 `node packages/desktop/scripts/smoke.mjs`（先 `pack.mjs`）。**Windows 本机这两步当前不可用**（Electron 二进制懒下载需镜像、本地出包会撞文件锁），等价走法见 `backlog.md`「开发环境」。
- 提交信息用中文、遵循 conventional commits；文档里的日期用真实日期（`date +%F`）。
- **代码注释不写行号引用**（`第 N 行` 已实证 3/3 全烂）：要指路就写函数名、文件名或文档章节名（守卫 = `packages/client/src/comment-ledger.test.ts`：扫 `packages/*/src` 的注释（`*.test.ts(x)` 与本文件自身除外）+ `docs/design/backlog.md` 全文）。`d07b382f` 那批「标识符被抹掉」的悬空从句已按「整括号 / 整句删」清完，新增注释不要留半句。**合同文档（`docs/api` / `docs/db` / `docs/ui` / `docs/design` 正文）不写任务卡编号**——卡清空后编号即成悬空引用；`backlog.md` 保留登记来源，代码注释里的历史阶段编号按 provenance 保留。**冲突合并的提交要带 `GIT_MERGE_AUTOEDIT=no`**（或 `--no-edit`）：merge 状态下 `git commit` 会为了编辑 `MERGE_MSG` 开编辑器，自动化会直接挂住。
- 日常不 push、不建 PR、不新增 CI；远端与 CI 只服务发布链路（push `v*` tag 触发 `.github/workflows/`）。

## 版本发布

按 `docs/design/build.md`「正式发布链路」执行（发布面清单以该节为准，不在此复述）。

## 代码级硬约束

设计文档不承载实现约定，只在此登记；改了对应代码就同步改这里。

### 依赖与运行时

- **精确版本（禁 `^` / `~`）** = 与我们代码咬合的第三方包：`@earendil-works/*`、`@blocknote/core|react|ariakit`、`@ant-design/x`、`@ant-design/x-markdown`（我们依赖其内部结构——`ThoughtChain` 标题字重 / `footer` 槽位 / `div onClick` 折叠头，patch 漂移会静默改掉这些前提）、`@xyflow/react`、`d3-cloud`（v2 才发布一个月，布局输出直接决定词云几何）、`drizzle-orm`、`undici`、`electron`、`electron-updater`；其余运行时库（`react` / `antd` / `hono` / `zod` / `better-sqlite3` 等）沿用 `^`。升级 = 一个显式 commit 齐抬版本 + 全量测试 + **无锁安装冒烟**（`pnpm pack:test` + `pnpm start:test`；`pnpm test` 绿不代表装得上）+ 该包的浏览器 / 打包态核对。
- typebox 的 `Type` / `Static` 经 `pi-ai` 重导出，不单独装 typebox。传递依赖不需要自建解析锁（上游内部 pi 依赖均为精确版本）。**声明位置按 import 性质**：运行时 import 进 `dependencies`。
- 升级 pi 后复查四处「与 pi 同构」断言：`packages/server/src/http-dispatcher.ts` 与 pi `core/http-dispatcher.ts` 的差异只允许「不跟踪 `installedGlobalFetch`」；pi-ai 凭据解析顺序；会话文件类型（`session-manager.d.ts`）；模型 / 运行参数表单字段源 = pi `schemas/{models,settings}.schema.json`（字段增减要同步表单，否则静默少字段）。
- 升级后复核模型目录：provider 家集合有增删改名要同步 `PROVIDER_ICONS`；`resolveDefaultModel` 对取不到的已选模型静默回落首个可用模型（不是缺陷）。
- 凡调 LLM 一律走 pi 的 Agent 路径（`createAgentSessionServices` + `createAgentSessionFromServices` + `SessionManager`）；禁止直连 `completeSimple`、禁止自建 fetch / agent / 请求头——provider 特化头、重试 / 超时、思考档位只在 pi 的包装层生效。
- pi 配置与凭据的唯一读写入口 = `packages/server/src/model-runtime.ts` 的 `getModelRuntime()` / `getSettingsManager()`；业务代码不得直读 pi 配置目录的 `auth.json` / `settings.json`（唯一例外 = 设置页「高级」的配置文件编辑器：整份文本透传、不解析语义）。
- **pi 配置目录**唯一来源 = `~/.ai-editor/pi.json` 的 `agentDir`（缺失 / 非绝对路径 → 缺省 `~/.ai-editor/pi-agent`）；`process.env.PI_CODING_AGENT_DIR` 是**输出不是输入**（不读父进程值），只在 `packages/server/src/pi-agent-dir.ts` 里写、模块顶层零副作用（测试隔离靠这点）；改目录与改配置文件后统一走 `applyPiConfigChange()`（重设 env → 重建单例 → 释放项目运行时 → 重挂 dispatcher），否则读到的还是旧目录。编辑器可编的文件白名单 = shared `CONFIG_FILE_NAMES`（`name → 绝对路径`映射唯一，永不拼接客户端值），校验口径必须跟 pi 的**读**一致（`models.json` 宽容注释、`auth/settings` 严格、`search.json` 只认 `apiKey`）；明文凭据只在这一个本机回环端点回传，不进日志 / 备份 / 导出 / 云端 / 项目文件。`models.json` 写入前必须滚动备份为同目录 `models.json.bak`（唯一实现 = `pi-agent-dir.ts` 的 `backupModelsConfig`，备份失败中止保存、主文件不动；`.bak` 不进白名单、不参与 `applyPiConfigChange`）。
- 搜索 / 抓取（`web_search` / `fetch_content`）的凭据唯一来源 = `~/.ai-editor/search.json` 的 `apiKey`：**不复用模型凭据、不读环境变量、无回退**；未配置就抛可读错误（指向「设置 → 高级」）。
- 出站 HTTP 走服务启动时安装的全局 undici dispatcher（`packages/server/src/http-dispatcher.ts`：连接族退避 + 环境代理 + 空闲超时）；业务代码不要另建 fetch / agent（云端 WebDAV 同样走它）。

### pi 会话侧口径

- 模型请求入参是 `TranscriptContext`：提示词与工具声明在 `messages` 首条 system 消息里，**顶层 `systemPrompt` 不存在**；断言提示词用 pi-ai 的 `getCurrentSystemPrompt(messages)`。
- 会话列表 `messageCount` 必须是可见消息数（`projectSessionMessages(entries).length`），禁用 pi `SessionInfo.messageCount`（它含首条 system 条目）；会话文件在**首条 user 消息**落盘 ⇒ `SessionManager.create()` 之后盘上暂无文件，首轮中止会留只含 user 消息的会话（历史面板照常列出，不是缺陷）。
- 会话 id 是**不透明值**：服务端只能经「磁盘发现 + header id 映射」解析路径，禁止用客户端传入值拼接路径；旧 v1 扁平文件留盘但不读取。
- **内核提示词覆盖是书级的**：载体 = 可选项目文件 `<工作区>/prompts.json`（随包、严格镜像、进变更判定），生效链只有两层**本书覆盖 > 内置**；解析 / 归一 / 上限 / 越界键忽略的**唯一实现点 = `packages/server/src/prompts-config.ts`**，适用键集单源 = shared `PROMPT_KEYS_BY_KIND`。写入口 = `PUT /project/prompts`（无项目 409、越界键 400、在途 409，**写后释放运行时**）；**本机级 `~/.ai-editor/prompts.json` 已退役**，只作一次性导入来源（不参与装配、不可写）。恢复 / 导入 / 云拉取覆盖当前书后必须释放运行时，否则复用中的旧提示词会继续生效；这些覆盖类入口在有对话在途时直接 409（不许静默中止一轮回复）。零覆盖（归一后 `prompts` 为空）→ 删除该文件，不留空文件进包。语义见 `docs/design/20-context.md` §1.1。

### 数据库

- 查询层统一经 `queryDb` 取 drizzle 实例，禁止绕过直接 `prepare`（迁移管线除外）；JSON 列（data / changes / metadata）一律 text 模式 + 行映射防御解析，**禁用 drizzle `mode:'json'`**；解析机制单源 = `db/src/queries/json-columns.ts` 的 `parseJsonObjectColumn` / `parseJsonArrayColumn`（调用点只钉本列兜底值：对象列 `?? {}` 或 `?? null`、数组列 `?? []`；不要在查询文件里再写 try/catch + JSON.parse）。
- db 打开只有一条管道 = `packages/server/src/project-context.ts` 的 `openProjectDatabase`（开机 `detectProject` 与 `POST /project/open` 共用；**该文件不是中间件**——来源校验在 `src/origin-check.ts`，项目单例/生命周期在 `src/project-context.ts`）；缺 `data.db` 的全新空库直接写 `SCHEMA_VERSION`（不重置 `outline.json`）。
- 写文件类迁移（`up(db, ctx)`）必须幂等（整文件重写）；JSON 提取查询必须带 `json_valid` 守卫（裸 `json_extract` 遇坏 JSON 会打挂整表查询）。
- 表结构声明单源（建表 SQL 与迁移 DDL 逐字同形，不按 `kind` 建表）；语义不同的数据各用**专属表**，禁止塞进 `entities` 或通用 kv 表。
- 批量计数 / 守卫查询归 `db/queries`：大纲 metadata 三项计数 = `getOutlineNodeCounts`（三条 GROUP BY，**不要退回逐节点点查**）；伏笔幂等查询 = `db/queries/hook.ts`；回收站 purge 状态 = `getEntityPurgeState`（db 只报 missing/active/deleted，404/400 留在路由）；软删级联（大纲子树 → 关系）= `trash.ts` 的 `cascadeSoftDeleteRelations`（路由与启动补标共用，**不许**再内联裸 `db.prepare`）。
- practice 五处「单列写 + 版本戳」唯一实现 = 同文件私有 `writeWithVersionStamp`（存在性检查**必须在事务内**）。备份条目形状单源 = shared `types/backup.ts` 的 `BackupEntry`，投影唯一实现 = `utils/backup.ts` 的 `toBackupEntry`（`size` 由调用点给；`override` 是整体替换而非合并——改名清空标签不能回退旧值）。
- Delta 字段白名单单一定义 = `shared/src/constants/delta.ts`（`SET_ONLY_FIELDS` / `REMOVED_CHARACTER_FIELDS` / `IMMUTABLE_FIELDS`），client / tools 禁止手抄。

### 章级正文历史

- 快照记的是**被覆盖的旧内容**（保存钩子里把 `existing.content` 压入），当前内容永不进历史；节流（同一章最小间隔）与去重（内容未变跳过）**只在服务端**判定——客户端零改动，跨标签页天然一致。唯一执行点 = `packages/db/src/queries/document-snapshots.ts` 的 `insertSnapshotIfDue`。
- **恢复必须复用保存核心**（`routes/manuscript.ts` 的 `saveChapterContent`），且恢复前**强制**压当前内容（绕过节流但不去重）；禁止为恢复复制第二份保存逻辑——那会让码字统计、`base_updated_at` 冲突保护、投影派生三处逐渐分叉。
- 保留由**三段分桶 + 两个上限**共同决定：`SNAPSHOT_RECENT_KEEP`（最近份数）/ `SNAPSHOT_DAILY_BUCKET_MS` + `SNAPSHOT_DAILY_BUCKETS`（每日滚动桶）/ `SNAPSHOT_WEEKLY_BUCKET_MS` + `SNAPSHOT_WEEKLY_BUCKETS`（每周滚动桶）定义分桶；`MAX_SNAPSHOTS_PER_DOCUMENT` 必须等于三段之和（防单章独占预算），`SNAPSHOT_BUDGET_MULTIPLIER` 必须与它同值（预算 = 该书正文总量 × 倍数）。**改任一项都要同步断言三者关系**——只抬上限或只抬预算会被另一个静默压回，表现为「历史莫名很短」且不报错。分桶按保存时刻滚动计算，不按日历日；`created_at` 坏值按「保留」防御（不因坏时间戳删历史）。
- 快照表随 `data.db` 进备份 / 云端 / 导入导出（零额外代码）；**不做自动 `VACUUM`**（独占锁会撞备份 tick）。

### 小说分析（纯本地统计）

- **页面 = 四个 tab（词云 / 词频 / 关键词 / 配置，配置恒末位）；`Tabs` 恒渲染**：加载骨架与空书空态只落在三个数据 tab 内——配置 tab 在任何状态下都可进（空书也要能先调参数）。显示参数改动只重排词云（零请求），口径参数改动防抖后重算一次。
- **口径单源 = `docs/design/80-text-analysis.md`**：文本源只含未软删章的 `content_text`；不调 LLM、不落库、不缓存、不建派生表；端点**只读、无副作用**（`POST /api/v1/analysis/text`，body 全可选；空 body = 缺省），挂 `requireKind("novel")`。
- **分词唯一实现 = 服务端分析内核**（`Intl.Segmenter` + 本书实体词典最长匹配覆盖：`character` / `setting` / `location` 的 name + `character.alias`）；客户端不得复刻分词 / 计数，只消费响应；**不得**为此引入中文分词原生依赖（理由见 `docs/research/10-novel-analysis.md` §1）。
- **清洗判据只落在整词上**：自定义保留词 → 自定义停用词 → 实体豁免 → 内置保留词白名单（`了解 / 目的 / 的确 / 着火 / 过道 / 地牢 / 得手 / 白发 / 门把手 / 似的 / 行李`）→ 单字丢弃 → 停用词整词命中 → 首尾功能字（`的了着过地得`）→ 全功能字 / 数词（顺序与判定唯一实现在 `packages/server/src/analysis/tokenize.ts`）；**禁止字符级替换**（会毁掉「了解 / 着火 / 过道」）。停用词表 = 百度表（只留 CJK）+ 自建三表，合并处单源，provenance 在 `docs/research/10-novel-analysis.md` §3.4。
- **关键词 = 覆盖率排序**（`chapters / 章数` 主序、次数次序、实体豁免门槛），**不得**改用章级 IDF 算全书主题词（语义相反：主角 `df = 章数` 会归零）；章级特征词属后续版本。
- **词云 = `d3-cloud@2.0.1` 精确 pin + 自绘 SVG**（布局算法而非图表库，唯一例外登记在 `DESIGN.md` `text-analysis-page`；只进 `packages/client`）；精灵图与渲染必须共用 `WORD_CLOUD_FONT_FAMILY`（不一致会压字）；只用 `overflow(false)` + 「已展示 K / 共 N 词」披露，不做横向滚动。
- **排序键平台无关**：词表与主题榜同分一律码元比较（`a < b ? -1 : a > b ? 1 : 0`），禁 `localeCompare`（Windows 与 CI 的 ICU 不同）。

### 剧情推演（沙盘）

写入口单一：`deduction_rounds` 的唯一写入点 = `submit_deduction_round`（AI 写自己的产出，同练习提交工具族，**不是提案**）；`deduction_sessions` / `deduction_drafts` 只由 GUI 端点写。

- **起点与边界是两个阶段**：`DeductionAnchor` = 生成起点（章 / 卷末 / 副大纲生成章）；`project.json.deduction_nodes` = 讨论阶段的**推演边界**（UI 文案「推演边界」）。边界**不决定起点、不自动进沙盘注入**；作者要约束生成就写进 `params.goal` / `params.forbidden`。`get_deduction_marks` 仍只读；`DEDUCTION_KERNEL_PROMPT` 同步删「在边界内」措辞。
- **章 id 出生即最终**：draft 的生成章在创建时分配 `ch-*`（与大纲节点同一 id 空间），提升时**原样写入** `outline.json`——重新分配会让正文 / 关系 / Delta 全部断掉。候选的章则**没有 id**（只有候选内序号）。
- `anchor` 必须显式带 `kind`（`outline` | `draft` | `volume`），**禁止裸 id**；`volume` = 该卷卷末（空卷 = 卷首），提升只追加到该卷；卷在提升前新增章时追加到当时的卷末（UI 提示），**不前插、不软删**。章 / draft 锚点沿用递归提升，上游已删 → **中止**，不许跳段落地。提升 = 纯追加（不软删任何既有节点）；**跨存储没有共同事务**——固定顺序「一次读树 → 内存里追加整条链 → 一次原子写 → 再置 `promoted_at`」，重试按**章 id 幂等**（树里已有则跳过），不靠 409 拦截。
- **故事前提**：`DeductionParams.premise`（可选，上限 = shared `MAX_DEDUCTION_PREMISE_CHARS`）只用于「根轮 + 卷锚点 + 该卷无可见章」，随轮落档；**不是 DB 列**；判据唯一实现 = shared `deductionPremiseApplies`（客户端显示字段 / 禁用生成与根轮重跑，服务端决定注入）；空卷首轮默认章数 = `DEDUCTION_OPENING_CHAPTER_COUNT`，非根轮发送前用 `withoutDeductionPremise` 剥掉前提；前提为空时内容区给可见「填写故事前提」入口（不只靠 disabled 按钮的 title）。
- 推演会话**工具面 = 自动权限全量 + 提交工具**，**不注册任何提案工具**（推演不改创作数据）。**门控判据只有一个 = `toolContext.deduction !== undefined`**（`createCustomTools` 里判 `deductionExclusive` 的那层 filter）——该字段只在这个运行时为某一轮推演装配时存在。**不要**为此给 `ToolScope` 塞第四个值（撞 shared 三值断言与「小说工作区工具名单」测试）；`purpose` 只服务两件事：换 `DEDUCTION_KERNEL_PROMPT`、收窄到 AUTO 全量。同一判据不要写两份，装配时保证 `purpose === "deduction"` ⟺ 该字段存在。
- **工具返回值的 ack/details 信封**：AUTO 工具默认 `content = stringify(result)` / `details = result` **恒等**，拆分责任在 **agent 适配层**（`toPiTool` 认 `ToolAckResult` + `isToolAckResult`），不在 tools 包。要「content 只给一句话、全量走 details」就用这个信封，**不要**在 tools 里拼字符串去骗适配层。
- **讨论走聊天**：`context.deduction_prep` 是普通聊天会话（进聊天列表），不写推演三表；生成仍是一次性会话（不进列表）。筹备焦点生命周期 = 推演页零大纲空态页内常驻，出现可见卷 / 章、离开推演页、关闭 focus 小条即撤销；从页面打开右栏唯一请求 = ui store `requestOpenChat()`（外壳消费序号并聚焦输入），不要再造第二套打开逻辑。
- 一次性会话落 `<项目根>/sessions/<类型>/`（推演 = `deduction`、行内补全 = `completion`）：pi 的会话发现只读该目录下一层 `*.jsonl`（`listSessionsFromDir` 不递归）⇒ 自动不进聊天面板列表，不需过滤字段、也不需用完即删。
- **前缀稳定性是成本约束**：同一模型的 `system prompt + tools 声明` 必须逐字节可复现（工具顺序固定、提示词不含日期/随机量），由装配快照测试守——一处漂移就是每轮缓存 miss。
- 契约见 `docs/design/70-deduction.md` / `docs/api/140-api-deduction.md` / `docs/db/30-db-deduction.md`「剧情推演三表」/ `docs/ui/DESIGN.md` `deduction-page`。

### 云端存档

契约、协议与实测口径见 `docs/design/40-cloud-sync.md`、`docs/api/100-api-cloud.md`；实现侧单点：

- 凭据与同步状态唯一载体 = `<创作根>/.ai-editor/cloud.json`（不进项目文件 / 备份 zip / 任何 API 响应），读写唯一入口 = `packages/server/src/cloud/state.ts`。
- 变更判定只有一把尺子 `hasFileChangesSince`（备份 tick / 云端 `dirty` / 自动推送共用）；自动推送复用备份 tick 链，**不得新增第二套定时器**（`AUTO_PUSH_THROTTLE_MS` 是节流窗口，不是排程间隔）。
- 备份命名写入 = 解析，唯一实现 = `shared/utils/backup.ts`。**凭据不得进文件名段**：新增任何「用户文本进文件名」的入口都要挂同一守卫（写侧 `writeCloudConfig` / `writeBackup` / `renameBackup`，读侧 `configuredDeviceName` 把坏值当未配置）。
- 删书前若 `cloud.json` 有该书 book state → 先推送一份最新状态，失败默认中止（`force` 才继续）；不得绕过这套口径直接 `rm -rf` 书目录。

### API / 工具 / SSE

- 导出出口契约见 `docs/api/10-api-project.md`。实现侧单源：卷号 / 章号 / 文件名 / TXT 组装一律消费 shared（`outline-numbering.ts` 的 `numberVisibleOutline`、`orderVisibleChapters`、`sanitizeDocumentFileName`、`novel-export.ts`），服务端与客户端不得复刻；与服务端 `deriveChapterOrder`（含软删、保引用稳定）不是同一口径，不得互为替代。**软删判定同样单源 = shared `utils/outline-visibility.ts` 的 `stripDeletedNodes` / `filterDeletedTree` / `isVisibleNode`**（server 查询层与 tools 查询层共用；新增查询不要再手写「递归跳 deleted」或 `x === undefined || x.deleted === true`；`isVisibleNode` **不含 type 校验**——`x.type !== "chapter"` 兼管判别联合收窄，留在调用点）。
- 关系端点适用性与说明的单源：`RELATION_TYPE_META[*].endpoints`（成对 `{from,to}`，缺省 = 通配，`"*"` 只在声明侧生效）与 shared `relationTypeAllowedFor` / `allowedRelationTypes`；它只收窄 UI 选单与 AI 提案，**服务端不新增端点校验**。`metadata` 归一一处 = shared `normalizeRelationMetadata`（POST / PUT / 工具执行侧共用，客户端不得手抄 trim / 删键）；客户端提交判定单源 = `lib/relation-types.ts` 的 `dialogRelationTypeAllowed` / `relationSubmitError`（`relation-submit-wiring.test.ts` 守接线）。**两条写入不变式（`occurs_at` 1:n / 设定 `belongs_to` 自指防环）唯一实现 = `db/src/queries/relation.ts` 的 `createRelation`**（REST 与 AI 执行器都经它落库；勿在路由或 executor 再写一份，后者直写 db 绕得了路由但绕不了它）。
- 工具参数 schema 用 TypeBox，放 `packages/tools`（**不放 `shared`**：client 不打包 schema）；`execute` 抛错即失败；`propose_*` 的预览细节**只走 `details`**（随 `tool_execution_end` 帧下发），`content` 只给 `proposal_id` + 一句话摘要。**返回值类型单源 = `registry.ts` 的 `ToolRunResult`**（`ack+details` 信封 / 数组 / 对象 / 标量的具名联合，不收成 `unknown`——漏写 `return` 或返回不可序列化值要在编译期就被拦）；`validateToolArgs` 按 schema 返回 `Static<>`（pi 侧签名是 `any`，校验通过即该形状），调用方不得再自己 `as` 成 `Record<string, unknown>`。
- 工作区类型（`kind`）的能力收窄与覆盖类写包入口校验见 `docs/design/60-practice.md` / `architecture.md`；实现上是 `ToolDefinition.scope` + 装配过滤（结构性边界，不靠提示词）。
- SSE 帧集与字段以 `docs/api/80-api-chat.md` 为准；唯一实现点 = `packages/agent/src/runtime/events.ts`，不得回退旧事件名。
- 小说分析端点是**只读 POST**（`POST /api/v1/analysis/text`）：body 只带可选统计参数（`keywords` / `entityExempt` / `stopwords` / `keepWords`），无副作用、可重放；废弃 `GET` 形态的唯一原因是数组入参不进 URL。配置只存本机，**不要**为了省掉 body 把口径参数搬进书的目录（那要同步改备份清单 / 云端变更判定 / 恢复三处）。
- **人物正文提及 / 通用 diff**：`GET /api/v1/entity/character/:id/mentions` 只读、仅人物；文本源只含未软删章的 `content_text`；匹配唯一实现 = `server/src/mentions.ts`（全书人物词典最长优先 + ASCII 边界 + shared `MIN_ENTITY_WORD_LENGTH`）；分页只切列表、不降低扫描成本；客户端页头与第五 tab 共用一次响应；不建索引表 / 不跨请求缓存。diff 渲染唯一实现 = `components/ui/text-diff.tsx`（`components/debug/prompt-diff.tsx` 薄壳 + 章历史共用），`maxChars` / `maxRows` 只定义在 `client/src/lib/text-diff.ts`；不得再写第二套逐行渲染。
- **请求解析唯一入口 = `packages/server/src/json-body.ts`**（`parseJsonBody` / `parseQuery`）：读 body、空 body 回落（`emptyAs: "null" | "object"`，显式传，不许靠 `?? {}` 事后补）、失败抛 `ZodError`（交给 `errorHandler` 出 400 + fields）三件事只此一处。**坏 JSON 必须抛 `ZodRealError` 而不是 `new ZodError(issues)`**：Zod 4 里前者是 `Error`、后者不是，Hono compose 只在 `err instanceof Error` 时才交给 `onError`（否则直接重抛，400 会变成未处理异常）。路由里不得再手写 `c.req.json().catch(...)` + `safeParse` + `throw parsed.error`。两处**刻意例外**：`POST /project/backup/restore` 与 `POST /rename` 的手写字段探测（中文 400 文案）。`PUT /cloud/config` 已收编（空 body = 不修改 200、坏 JSON = 400）。**已落库 JSON 列**的坏值兜底是另一件事 = `src/json-column.ts` 的 `requireJsonColumn`（500，文案 `<label> 损坏（非 JSON 对象）: <id>`），别再混回 `json-body.ts`。
- **上下文报告（调试页）的唯一实现点 = `agent` 的 `runtime/context-report.ts`**：`buildSessionProjection` 重放 + `getCurrentSystemMessage` / `getCurrentTools` 取解析后的段与工具声明，**不得自建装配或估算**；prompt 规模单源 = `usage.ts` 的 `promptTokensOf`（是 `input+cacheRead+cacheWrite`，不是 pi 含 output 的 `totalTokens`）；`/context` 路由组**不挂 kind 守卫**，会话类型进路径（短 uuid 不保证跨目录唯一）；会话清单字段单源 = agent `sessionSummaryFields`（聊天列表与调试页共用一个函数）。
- **项目上下文没有按请求中间件**：业务一律读 `getCurrentProject()` / `requireCurrentProject()` 单例（`c.set("project")` 那套已删，不要重新引入；服务端不再有 `projectMiddleware`）。
- 单例与 `openProjectDatabase` 的唯一归属 = `src/project-context.ts`（**不是中间件**），来源校验 = `src/origin-check.ts`；覆盖类入口失败后的单例自愈唯一实现 = `project-context.ts` 的 `rethrowGuardingDanglingProject`（返回 `never`，调用点不可能吞错）。**移动项目目录前必须先 `closeProject`**（Windows 上 sqlite 句柄锁目录 ⇒ `renameSync` 报 EPERM，POSIX 不报，CI 永远绿），移动后统一经 `routes/project.ts` 的 `reopenDatabaseAt` 用 `openProjectDatabase` 重开；回滚分支同样要把连接接回原目录。rename 成功后必须 `writeLastProject(root, targetDir)`（否则启动恢复仍指向旧目录，退回书架）。
- 聊天聚焦上下文（注入文本纯函数）= `src/chat-context.ts`，**不要塞回路由文件**。
- 响应自检（schema.parse 失败 → 500）唯一实现 = `middleware/error.ts` 的 `okParsed`，不要再手写 try/catch 包 `c.json(ok(schema.parse(…)))`；守卫 = `packages/server/src/response-contract.test.ts`（禁路由层 `*ResSchema.parse/safeParse`，`okParsed` 内部与 `*.test.ts` 除外）。
- API 路径前缀 = shared `API_BASE_PATH`（**不加 `: string` 注解**——会让 Hono 的 `MergePath` 推导退化）；`src/index.ts` 有源码守卫禁止再写字面量，`path.startsWith("/api/")` 是根前缀例外。**路由挂载与工作区守卫的唯一来源 = `src/mounts.ts`**（`ROUTE_MOUNTS` 顺序即注册序；`kind-guard.test.ts` 的探针从同一张表派生并断言全覆盖，新增组漏挂探针即红）。

### 数值单源

- 行内补全的六个数值 = shared `constants/inline-suggestion.ts`（单次字面上限 / 光标前上限 / 上章结尾 / 实体名录 / 空闲阈值 / 自动冷却），**两端共用同一把截断尺子** = shared `utils/inline-suggestion.ts`（服务端流中 abort 省 token、客户端按同一函数显示）；本机偏好 `ai-editor:inline-suggestion`（默认两个都关，不进项目文件 / 备份 / 云端）。任何上限 / 缺省 / 阈值 / 档位常量**只在定义处出现**：散文与注释引用常量名，不复述数字；模型需要看到的数字必须由常量**插值**进工具 `description`，并有测试断言两者同值；`INLINE_SUGGESTION_IDLE_MS` **不得**借 `AUTOSAVE_DELAY_MS`（同值不同概念，也不应同值）。
- 客户端派生（格式化 / 阈值 / 段优先级 / 热力档位 / 日历固定周数 `MONTH_CALENDAR_WEEKS` / 目标缺省 / 范围 / 步进 `DEFAULT_WRITING_GOAL` / `WRITING_GOAL_MIN` / `WRITING_GOAL_MAX` / `WRITING_GOAL_STEP`、今日目标网格 `GOAL_GRID_*` / `goalGridFilled` / `GOAL_CARD_TWO_COLUMN_MIN_WIDTH` 与连续天数）同样单源：`client/src/lib/session-status.ts`、`client/src/lib/writing-stats.ts`、`client/src/lib/writing-goal.ts`；`--heat-*` 等 CSS 变量只定义在 `client/src/index.css`。
- 文本上限 = shared `MAX_ENTITY_NAME_CHARS`（实体 name）/ `MAX_NODE_TITLE_CHARS`（大纲 title）/ `MAX_NODE_SUMMARY_CHARS`（大纲 summary，**服务端 zod 尚未约束**，见 `backlog.md`）；同值不同概念不得合并（场景 `value_from` / `value_to` 的 200 仍独立）。
- 云端保留份数与自动推送节流 = shared `MAX_CLOUD_BACKUPS` / `AUTO_PUSH_THROTTLE_MS`（客户端列表截断与设置页文案都派生自它们）；client UI 时长 = `client/src/lib/ui-timing.ts`（`HIGHLIGHT_CLEAR_MS` / `SEARCH_DEBOUNCE_MS`，与 `TOAST_DURATION_MS` 同值不同概念）。
- 小说分析的配置缺省值与范围 = shared `constants/analysis.ts` 的 `ANALYSIS_DEFAULTS` / `ANALYSIS_LIMITS`：**显示参数**（候选数 / 字号档 / 画布高）只进客户端、**不进 body**；**口径参数**才进 body，其 zod 校验与服务端分析内核同源。**越界只在客户端夹逼，服务端只校验不夹逼**（越界即 400）。**body 键用 snake_case**（`min_doc_freq` / `min_doc_ratio` / `min_count` / `entity_exempt` / `keep_words`，符合 `docs/api/api-public.md` 命名约定），本机 `localStorage` 里存 camelCase，两者只在 `client/src/lib/analysis-config.ts` 的 `toAnalysisRequestBody` 一处转换。两个本机 key = `ai-editor:analysis-display`（全局显示）/ `ai-editor:analysis:{projectId}`（按书口径），形状与读侧宽容口径见 `config.md`。**清洗与豁免的优先级单源 = 服务端 `analysis/tokenize.ts`**（自定义保留词 > 自定义停用词 > 实体豁免 > 内置白名单），客户端与文档不得复刻一份判定。
- **服务端路径派生的两个单源**：工作区目录 = `packages/server/src/workspace-dirs.ts` 的 `workspaceDirOf(root, kind)`（`kind` 收 `unknown`，非法值兜底交给 shared `resolveWorkspaceKind`；参数顺序 **root 在前**，与 `workspace.ts` 的 `listWorkspaceDir(kind, root)` 相反；`listWorkspaceDir` 返回 `{books, unreadable}`，坏 `project.json` 收进 `unreadable` 不抛错（open / `findBookDirById` 仍抛，`projectListResSchema.unreadable` 必填）；创作根配置文件相对路径 = `packages/server/src/root-config.ts` 的 `ROOT_CONFIG_RELATIVE_PATH`（`debug` / `lastProject` 是同一文件的不同键，只共享路径、不合并读写）。

### 前端

- **`Dialog` 已换芯 antd `Modal`（2026-11）**：`components/ui/dialog.tsx` 只保留 API 壳 + 几何钉子（内边距 16 / 原 `grid gap-4` 搬到 `styles.body` / 浮层阴影 / 浅遮罩，后两个色值变量在 `index.css`），焦点陷阱与叠层 `Esc` 由 rc-dialog 提供——**不要自己再挂 `window keydown`**；但**焦点归还必须留在这一个文件里**（antd 的 `focusTriggerAfterClose` 在本仓拿不到触发器：模态内聚焦早于它保存 `activeElement`，实测关闭后焦点落回 `body`）。**弹窗宽度只能用 `DialogContent` 的 `width` prop（`DIALOG_WIDTHS` 档位）**：antd 无层 CSS 的 `.ant-modal { max-width }` 会压掉 `@layer utilities` 的 `max-w-*`。**确认框在途不可关**：`ConfirmDialog` 的 `submitting` 期间 `onOpenChange` 必须早退（判定单源 = 纯函数 `canCloseConfirm`），否则框没了、请求还在跑、失败文案无处落（正确写法先例 = `export-book-dialog.tsx` 的 `if (exporting) return`）。
- **错误条单源 = `components/ui/error-banner.tsx`**（`row` / `stack` 两布局；`onRetry` 缺省时不渲染按钮，非重试动作走 `actions`；**外边距一律由调用点 `className` 传**）。`lib/styles.ts` 的 `errorBannerClass` 已随收口删除，不得再起第二份手写错误条；`ErrorBoundary` 整页兜底 / `FeedbackHost` 全局横幅 / `compute-preview` 的「状态冲突」警示块不属本控件。
- **保存态文案单源 = `components/ui/save-status.tsx`**（`编辑中… / 保存中… / 已保存 · HH:MM` 四态；输入即 pending）：**九处**（章正文 / 参考资料 / 练习 / 自由练习 + 地点·伏笔·时间点·事件·人物五类详情，`EntityDetail` 一组件服务前三类）只传状态与时刻，不各写一份 span。详情页的 `pending` 必须复用**守卫那一份 dirty**（不另算一套）、进页恒 `idle`、`saved` 只用本地时刻（不得拿服务端 `updated_at` 冒充）。手动保存（按钮 / `Ctrl/Cmd+S`）成功 `showToast("已保存", "success", "save")`，自动保存**不弹**；存档三条提示用**同一个 `key: "save"`** 升级同一条（`stores/ui.ts` 的第三参 → `message.open`），否则一次快捷键会叠两条。**注册的保存动作返回 `false` = 本次不存档**（在途保存 / 未就绪 / 保存失败三种都算；`undefined` 会被当成成功）——键盘判定单源 = `lib/save-shortcut.ts` 的 `resolveSaveKeydown`：重复帧每帧都拦默认行为（否则按住会弹浏览器「保存网页」），但只有首帧触发保存 / 存档。
- **样式 primitive 单源（2026-11）**：区块卡一律 `components/ui/section-card.tsx`（`card` = 8px 圆角 + `section-title` 16px，别手写 `rounded-md border border-border p-4` + `<h2 className="text-sm font-semibold">`）；可点内联引用 = `components/ui/ref-chip.tsx`（第三种 chip：`TagChip` = 用户数据 / `TypeChip` = 枚举结构 / `RefChip` = 可点，`to` 渲染 `<a>`、`onClick` 渲染 `<button>`、两者可共存以表达「先过守卫再跳」）；卡形加载占位 = `components/ui/skeleton-block.tsx`（**圆角必须与 `SectionCard` 同档**——两者不同改就是「加载完成瞬间跳一档」，而测试与类型全绿）；只读长文本 = `components/ui/text-block.tsx`（行号 + 换行开关 + 复制；**`TextArea` 只出现在编辑态**——调试页的只读长文本不得再写裸 `<pre>`，提示词「原文」与上下文全文共用它；聊天里三处限高兜底面不算此列）。UI 文案里的行内链接走 `inline-link`（墨字 + `hover:underline`，**不建组件**；`Link`/`colorLink` 只服务正文/富文本）。**错误文案两个 primitive**：字段级（可就地指明哪个字段）= `components/ui/field-error.tsx`（12px，挂在字段下、提交时聚焦该字段）；保存失败（只能说明没存上）= `components/ui/save-error.tsx`（14px，区块 / 弹窗底部）。两者只差字号档与落点，语义不得互换；归并按语义走，字号随落点档位，不为了凑档位改观感。**错误文案色单源 = `text-error-text`**（`index.css` 的 `--error-text`，深浅两态每个底都 ≥ 4.5:1，`antd-tokens.test.ts` 直读 CSS 断言）：`colorError` 只管危险按钮 / 警告图标等**面与图标**，**不要**再拿 `text-destructive` 写错误文案（测得浅色灰底 4.14:1、深容器 3.61:1；裸底豁免只剩红淡底 / 危险操作字 / 图标 / 状态轴，`design-discipline.test.ts` 的 `error-text-shell` 锁住：前三类走文件级白名单，**状态轴按行豁免**（文件级会把整个 1600 行的 `ChatPanel` 放过）；红底只认**静止态** `bg-destructive`，`hover:` 等变体不算）。家族类串由 `design-discipline.test.ts` 的 `ref-chip-shell` / `skeleton-block-shell` 锁在唯一实现里（后者正则与圆角无关，换档后新抄的同样会被拦）。**表单字段标签一律 `components/ui/field.tsx`**（`id: string | null`，`null` 只给没有单一可关联输入的复合控件，判据单源 = `lib/entity-detail.ts` 的 `isLabelableFieldControl`）。
- **能力面板叶子值判定单源 = shared `coerceAbilityValue`**（`utils/ability-panel.ts`）：面板编辑器行内输入（`lib/panel-tree.ts`）与「+ 新建变更」的叶子值输入（`lib/delta-create.ts`）都消费它，**禁止各写一套数字/文本判定**——两条写入路径对 `"007"` / 空白 / 非数字文本的落库值必须一致；无值叶子同样按这一份判定。
- **每日目标与连续天数**：口径单源 = `client/src/lib/writing-goal.ts`（严格连续 / 写作日集合 / **今天未达标不算断签** / 空集合按全勾 / 10×10 网格的 `goalGridFilled`），组件不得另写一遍；目标与写作日是**本机偏好**（`ai-editor:writing-goal:{projectId}`，按书隔离，不进备份 / 云端 / 项目文件），`goal` = 正整数（范围 / 缺省 = 同文件 `WRITING_GOAL_MIN` / `WRITING_GOAL_MAX` / `DEFAULT_WRITING_GOAL`，**不再有档位表**），**不新增表与端点**。`GET /writing-stats` 有三个客户端消费点：统计页（进页一次）、写作页卷章栏（进页 + 保存后按 `WRITING_PROGRESS_REFRESH_MS` 节流，基准必须是「保存触发的刷新时刻」）、悬浮面板（仅开关开启、可见且目标开启时；打开面板 + 章节保存后按同一窗口节流，**无定时器**）。达成反馈只做内联（数字主色 + `✓`），不弹 toast / 不发系统通知。悬浮面板开关 = 独立全局偏好 `ai-editor:stats-hud`（`{ enabled }`，缺省开）：关闭 = 面板与入口都不渲染、不再自动弹；与「每日目标」的 `enabled` 不是同一个开关。目标偏好有三个读取面（统计页 `GoalCard` / 写作页元信息行 / 悬浮面板），`useWritingGoal` 写回后必须通知同 tab 的其他实例（模块级订阅），悬浮面板不得另起一份状态。统计页「悬浮面板」开关卡固定为内容顶部第一张卡（摘要之前；加载 / 错误态也渲染），默认右下高约 493px 的面板不得压住它。
- **本机配置文件表单写入只有一条路** = `PUT /settings/config-file/:name`（表单只负责拼文本，不自建写入 / 不新增 typed 端点）；jsonc 解析与注释计数单源 = shared `utils/jsonc.ts`（与 pi 读口径同语义，`"disabled"` 等 pi 合法但表单不表达的写法一律判解析失败并指路 JSON，不静默改写）。**表单保存前必须比对快照**：单源 = `client/src/lib/config-file.ts` 的 `configFileChanged` / `CONFIG_STALE_MESSAGE`（现行覆盖 `models.json` / `settings.json` 两张表单；保存成功后把实际写出的文本回写为快照）。`~/.ai-editor/prompts.json` 不进 `CONFIG_FILE_NAMES`（书级提示词走 `PUT /project/prompts`，见「pi 会话侧口径」）。
- **离开守卫（2026-11 收口，全站）**：任一草稿源 dirty 时，离开页面（页内切换 / 左栏导航 / 浏览器后退）先确认。机制单源 = `lib/leave-guard.ts`（模块级单槽 + **同一时刻只允许一个在途确认**）+ `hooks/use-unsaved-guard.ts` 的 `useUnsavedGuard(dirty, confirm)`（内部注册模块槽，**后退 handler 一律走 `confirmLeave()`** ⇒ 调用点不可能漏掉共享在途槽；旧 `useLeaveGuard` / `useBackGuard` 降为内部实现，调用点禁用）。**注册者恒为 1 = 持有脏表单的叶子组件**（`EntityDetail` / `OutlineDetail` / `TimelineDetail` / `CharacterDetail` / `ReferenceDetail`（仅元信息）/ 设置页）；壳（`Outline` / `SettingWorkbench` / `CharacterWorkbench`）**不得注册**，页内动作改调 `confirmLeave()`，`onDirtyChange` 只上报供宿主行为（如 `notifyDataChanged` 抑制）。**`navigate()` 不查守卫**——只有「左栏导航」与「浏览器后退」两路天然经过它 ⇒ 页内一切切换（rail 选中 / 窄屏返回条 / 新建后跳转）**必须先过一次 `confirmLeave`（同一动作内只问一次）**；先 `await` 后跳、或先跳再补问，都算实现细节，不算契约。参考资料详情：正文自动保存（切路由 flush）、元信息由 `metadataDirty` 判脏并注册守卫（只有元信息脏才拦；新建态 `#/references/new` 不拦）。`LeaveGuardContext` / `useRegisterDirty` 仍服务设置页七处草稿源（新增草稿源必须报到，漏一处 = 静默丢稿，`settings-leave-guard.test.ts` 有源码守卫）；`config-file-editor` 按**四个文件槽全量**判脏，不是当前槽位。普通左键判定单源 = `lib/click.ts` 的 `isPlainLeftClick`（修饰键 / 中键早退；`EntityDetail` chip / `SettingWorkbench` 返回条 / `OutlineDetail` 写正文 / `NavRail` 书架 logo 共用）。关窗 / 刷新**分形态**（2026-12）：桌面版走 flush 握手（不挂 `beforeunload`），浏览器形态挂 `beforeunload`（**仅在有未落盘改动时**；判定单源 = `lib/unsaved-changes.ts` 的 `hasUnsavedChanges()`，登记来源 = `useUnsavedGuard` 的注册者 + 章正文 `saveState ∈ {pending, saving}`）；「更改书库位置」（直接重启）仍不在范围内。
- **在途读计数单源 = `lib/inflight.ts`**（`beginRead` / `endRead` + `useSyncExternalStore` 订阅；生产方唯一 = `apiFetch` 的 `GET`，消费方唯一 = `MainToolbar` 刷新按钮）。**只数读**——写操作（保存 / 导出 / 备份 / 云推拉）另有 `saving` / `busy`，混进来会让刷新按钮在保存时也转圈；**也不要再在各页上报 `loading`**（GET 就是「读」的唯一定义，页面级布尔必然漂移）。长任务反馈口径见 `DESIGN.md` §Components `long-task`（真信号 + 已用时，**不做假进度**）。

- **搜索的两种语义（2026-12）**：**定位型**（大纲树 / 写作 rail / 画布）判据单源 = `lib/outline-search.ts` 的 `matchOutlineNodes`（匹配 title + summary，**不搜正文**——正文检索归 AI 的 `search_manuscript`；**绝不隐藏 / 重排 / 改折叠基线**，点选只做最小必要展开）；命中列表**内联在搜索框下方**（rail 与画布面板的 `overflow` 会裁掉浮层，portal 又脱离焦点顺序）；写作 rail **逐字不 navigate**（否则每敲一字切章 + flush），点卷只展开、点章才跳；画布 `fitView` 与手动平移等价（经 `handleMoveEnd` 记视口）。**过滤型**（列表页 / 时间轴）才隐藏未命中：时间轴 = `filterEventsByName` 与 `filterEventsByTag` **AND 叠加**（先标签后名），空态文案覆盖两者。
- **客户端镜像与形态状态**：任何切换当前项目的端点之后必须收敛项目镜像（重拉 config + outline + 书架）——服务端 `currentProject` 是单例事实源，客户端只是镜像；同一路由组件的「形态」状态也是状态（`Dashboard` 的 `mode` 在 `#/` ↔ `#/overview` 之间不重挂载，凡 `if (mode !== "overview") return` 的 effect 必须把 `mode` 写进依赖数组）；开机直达书籍只在 `hooks/use-enter-last-book.ts` 做首帧一次，勿在 Dashboard / AppShell 加常驻重定向（会把「回书架」弹回去）。
- **改色唯一入口** = `AntdProvider.tsx`（同步 `DESIGN.md` 登记表）；块编辑器 `--bn-*` 映射唯一入口 = `components/blocknote/blocknote.css`；守卫 = `design-discipline.test.ts` + `components/antd-tokens.test.ts`，新增 antd 组件先扩 token 守卫。
- **窗口 / 标签标题与首访主题的单源**：`document.title` 派生唯一实现 = `client/src/lib/document-title.ts`（`AppShell` 是唯一设置点；书架不挂书名）；首访主题判定唯一实现 = `lib/theme.ts` 的 `resolveInitialTheme`（`index.html` 的 FOUC 脚本同口径，`theme.test.ts` 有源码断言）。页面组件不得各自写 `document.title`，也不得自己读 `prefers-color-scheme`。
- antd 组件会给 `.ant-btn` 注入 `position: relative`（与 Tailwind `.absolute` 同特异性、antd 注入更晚）⇒ 定位一律挂外层包装 `div`，不写在 antd 组件 `className` 上；危险色图标按钮写 `color="danger" variant="text"`。
- antd `Input` 会给 `.ant-input-affix-wrapper` 注入 `min-width: 0`（同样后注入、覆盖 Tailwind `min-w-*`）⇒ 弹性最小宽一律挂外层包装 `div`，直接写在 `Input` 的 `className` 上会被压成 0 宽。`InputNumber` 再进一步：根元素被注入 `width: 90px` ⇒ `w-full` / `w-32` 静默失效，外层容器也拉不动它（`inline-flex` + 定宽），满宽只能 `style={{ width: "100%" }}`（已登记 `DESIGN.md` §Known Gaps）。`antd-root-override` 守卫的组件名单 = `Button` / `Input` / `InputNumber`，**逐组件额外禁项**表在同一测试里（`Input` 上 `w-full` 冗余但无害，不得合入公共集）。
- 缩进列几何依赖 antd `controlHeightSM`：占位 / 摘要 / 标签 / 就地新建行复用同一条占位链（不手写 `pl-*` 像素），折叠箭头恒 `RightOutlined` + `!collapsed && "rotate-90"`（`antd-tokens.test.ts` 有该值断言）。
- 块编辑器升级 = 显式 commit + 全量测 + 浏览器像素核对；禁 `@blocknote/xl-*`；`server` / `tools` / `db` / `agent` 不得依赖 `@blocknote/*`（服务端不解析块结构）。
- `Ctrl/Cmd + S` = 保存当前内容 + 生成本地存档：键位常量 = `client/src/lib/save-shortcut.ts`；动作走 `registerSaveHandler` 注册栈（后注册者优先）；存档唯一注册者 = `AppShell` 的 `useSaveArchive`；页面保存失败必须 `return false`（阻断存档）。
- 整栏快捷键 = `Ctrl/Cmd+B` / `Ctrl/Cmd+Shift+B`：判定单源 = `client/src/lib/panel-shortcuts.ts`（可编辑区不抢键，块编辑器保留 `Mod+B` 加粗），接线在 `AppShell`；设置页「快捷键」清单与顶带两角开关同源，不得各写一份键位。
- **大纲页（master-detail）实现侧**：大纲只拉一次（页面壳持有 `useOutlineLoader`，`OutlineDetail` 不自拉，`node` 由壳 `findNode` 派生传入）；选中唯一来源 = URL `#/outline/:nodeId`（`#/outline` 无选中）；detail 的 `useDataRefresh` 只刷关系 / 变更记录，**不得再 `reload()` 整树**；未保存守卫 = rail / 空白区 / 窄屏返回条 / 详情页头「写正文」外链（普通左键走 `onNavigate` → 壳 `confirmDiscard`；修饰键 / 中键保留浏览器原生新标签页），**浏览器后退也拦**（哨兵历史条目，单源 `lib/back-guard.ts` + `hooks/use-back-guard.ts`）；拖拽落点单源 = `lib/outline-tree.ts` 的 `resolveDropPlan`（目标行父合法 → 同级前后；父不合法但目标行自身可承载 → `inside` + 子级末尾，覆盖空 / 折叠 / 非空卷章；卷 → 卷仍同级），页面不得另起判定；树筛选（状态 / 剧情线）判定单源 = 同文件 `filterOutlineNodes`，**组件态不持久化**，生效时必须「整树强制展开 + 禁拖拽 + 编号恒按全树」（三条缺一就会出现「筛了像没筛」/ 落点歧义 / 编号前移）；rail 宽度 / 收起态 key `ai-editor:outline-rail`。**首屏只展开卷的判定单源 = 同一文件的 `initialCollapsedNodes` / `OUTLINE_AUTO_COLLAPSE_NODE_LIMIT`，且必须在渲染期派生（`userCollapsed ?? autoCollapsed`）——用 state + effect 事后收起会先把整棵树挂上再收回（千章书实测白渲染 ≈1.3s）**。契约见 `DESIGN.md` `outline-page`。
- **大纲画布实现侧**：拖动只改坐标，不改父子 / 章序 / 卷归属（结构编辑唯一入口仍是大纲树）；坐标与视口只存本机 `ai-editor:canvas:{projectId}`（展示层偏好，不进项目文件 / 备份 / 云端，key 与形状见 `config.md`）；缺失坐标的补位布局单源 = `lib/outline-canvas-layout.ts`（页面不得另起摆位；**卡片高度 `canvasCardHeight()` 与行距都在这一个文件里派生**，页面不得写死 68 / 92 / 116）；LOD 只有两档、阈值与 `canvasLodLevel()` 同源（不新增中间档；far 档 = 章名 + 左上角纯数字章号，第N章徽标 / 第三行 / 伏笔徽标隐藏）；筛选是组件态（`lib/outline-canvas-filter.ts` 的 `matchCanvasChapterFilter` / `applyCanvasFilter`，三维同一对象：卷 / 状态 / 剧情线，同维 OR、跨维 AND）——不写 localStorage、不进 URL、不重排卡片、不删节点（跨卷连线与位置记忆都依赖节点仍在）；只引 `@xyflow/react/dist/base.css`，`--xy-*` 唯一映射 = `components/outline-canvas/canvas-theme.css`。契约见 `DESIGN.md` `outline-canvas`。
- **剧情推演页（master-detail）实现侧**：壳 = `pages/Deduction.tsx`（rail 不自持选中，**选中唯一来源 = URL**：`#/deduction` 无选中 / `session/:id` 工作台 / `draft/:id` 副大纲详情）；**推演生成没有专用端点**——一律走既有 `POST /chat` 带 `context.deduction`，客户端从 `tool_execution_end` 的 `details` 取三条候选（`lib/deduction-generation.ts` 单源，非推演帧的 details 必须忽略）；候选的走向标签是**候选属性**，不是节点的 `data.tags`；面包屑路径派生单源 = `lib/deduction-path.ts`（不裁到当前级）；提升两个入口（页头图标 / 页底按钮）同一判据 = `lib/deduction-promote.ts` 的 `promoteBlockedReason`，结果条只读 promote 响应与大纲树，**不拿 id 拼标题 / 不复刻服务端插入位置**；卷锚点的页头 / 继承文案判据单源 = `lib/deduction-path.ts` 的 volume 分支与 `lib/deduction-draft.ts` 的 `anchor.kind === "draft"`（不得用 outline 反推）；空态 onboarding / 新建弹窗选项派生 = `lib/outline-tree.ts` 的 `visibleVolumeOptions` / `volumeChapterOptions`；`promotedAt` 非空 = 整页只读（服务端也会以 `DEDUCTION_DRAFT_PROMOTED` 拒写）。**弹窗内的下拉一律用 antd `Select`**（公共 `SearchableSelect` 是 `fixed` + portal，会被 Modal 的 `zIndexPopupBase` 压住）。契约见 `DESIGN.md` `deduction-page`。
- **章的结构化字段**：枚举与文案单源 = `shared/src/constants/outline.ts`（`OUTLINE_STATUS` / `CHAPTER_FUNCTIONS` / `CHAPTER_TENSIONS`），标签校验 = `shared` 的 `nodeTagsSchema`（章与场景共用，`trim` / ≤24 字 / ≤5 条）；表单控件单源 = `components/ui/tags-editor.tsx`（实体页与章详情共用，不要再抄一份）；保存前标签归一 = `lib/outline-detail.ts` 的 `normalizeOutlineDataForm`（`TagsEditor` 允许末行留空以便续输，空串直接提交会被服务端 400），dirty 判定也走同一归一；缺省 `status = "draft"` 与缺省等价（表单不得因默认值立刻判 dirty）；章行标签预览与画布卡片共用取数单源 = `lib/outline-tags.ts` 的 `outlineTagsFromData` / `previewOutlineTags` / `OUTLINE_TAG_PREVIEW_LIMIT`，树行只读、不新增交互。
- **设定页（master-detail）实现侧**：壳 = `pages/SettingWorkbench`，`SettingRail` 不自持选中（`nodeId` prop + `onSelect`，**选中唯一来源 = URL**）；树内写操作成功后经 `onMutated` 通知宿主走 `notifyDataChanged()`，**详情 dirty 时不发**（不得静默重置表单）；详情收起 = 整列不渲染且不改存宽度、点行不自动展开；rail 默认宽 / 边界 / 持久化 key 只在 `hooks/use-setting-rail.ts` 定义（窄屏两级互斥）。契约见 `DESIGN.md` `setting-page`。
- **工作台子栏页头单源 = `components/ui/panel-header.tsx`**（仅写作 / 大纲 / 设定的两列）：标题行 40 + 元信息行 24 + 分割线（`PageDivider` 必须是 header 直接子节点、横向内距挂 `insetClassName`，否则线两端内缩）；rail 头 `mb-0`、详情头 `-mx-6` + `insetClassName="px-6"`；操作一律 24px 图标、保存是唯一 `primary`（**已登记例外 = 写作页页头 `actions` 组最左的两个行内补全开关**——它们是文字型 `Switch`，因为开关不是页头动作；见 `DESIGN.md` `inline-suggestion`）；子栏面板开关唯一实现 = `components/ui/panel-toggle-button.tsx`（外端锚定：最左可见列 `leading` / 最右可见列 `actions` 末尾；rail 头承载开关时同样 `px-6`）。契约见 `DESIGN.md` §Layout「工作台子栏页头」。
- 聊天链路：SSE 解析唯一实现 = `hooks/use-sse.ts`；store 的 loadSeq / msgSeq 竞态、事件级流身份守卫、中止在途 SSE 的约定不得回退；工具行归一唯一入口 = `ChatPanel` 的 `asToolCall`。**剪贴板写入唯一实现 = `client/src/lib/clipboard.ts` 的 `copyText`**（聊天「复制正文」与调试页复制共用；不得再裸调 `navigator.clipboard`），同槽位 toast key = `chat-copy` / `prompts-copy`。**停止生成 = store 的 `stopStreaming()`**（与断连同一条取消链路，本轮**不会收到 `agent_end`**）：必须**先折叠思考块再作废流身份**（顺序反了 patch 会被自己的身份守卫挡掉，思考块永久展开）；半截正文保留，运行态工具表 / 未确认提案清空。
- **工具行 = 每条 assistant 消息一条 `@ant-design/x` `ThoughtChain`**（`items` 顺序 = 调用顺序）：状态轴**只标进行中 / 失败**（成功回落序号，不整轮染绿）；**不用 x 的 `collapsible`**（它的折叠头是 `div onClick`，无键盘语义）——折叠头是我们自己的 `<button aria-expanded>` + 条件 `content`；来源卡片进**恒显的 `footer`**（不新增第二处挂载点），无卡片时不传 `footer`（空槽位白占一行高）。契约见 `DESIGN.md` `tool-row`。
- **正文 markdown 流式口径单源 = `ChatPanel` 的 `MARKDOWN_STREAMING` / `MARKDOWN_DONE`**（`hasNextChunk` 跟随尾条流式 + `incompleteMarkdown: 'complete'`）；**不用 `streaming={true}` 布尔预设**（会一并打开 `typewriter` / `incremental`，与 delta 到达叠成双动画）。
- 提案 UI：`PROPOSAL_TYPE_LABELS` 必须覆盖 `PROPOSAL_TOOLS` 全集；历史只读卡从 `toolCalls` 重建并按 `toolCallId` 与 live 去重，不新增表 / API。
- **提案预览有两种 args 形状**：live 卡 = 服务端载荷 `{name, data:{…}}`，历史只读卡 = LLM 原始扁平参数；`TOOL_DISPLAY_SPECS` 的 `render` **必须两种都读**（`data.x ?? x`）——只按顶层键渲染曾让「分类」整列消失。预览是**展示投影**：服务端 preview 一旦给出就**整体替换**默认 `{type,args}`，因此它必须自带 `args`，且正文可只下发首行截断（执行仍用提案里的完整 `args`）。
- **来源卡不是纯展示（2026-11）**：来源卡行尾「存为参考资料」= 一次判重 `GET /entity/reference?url=` + 一次写入（在途禁用、命中弹 `confirm`、`toast` + `notifyDataChanged`；**不跳转、不加常驻「已存」态**）；正文 = 摘要经 shared `plainTextToParagraphBlocks` 成块数组 JSON（**无摘要不发 `content`**，空串必 400），名称走 shared `truncate` 到 `MAX_ENTITY_NAME_CHARS`；**不要**复用「md → 块」那条隐藏 BlockNote 路径。
- **参考资料落库的单源**：`plainTextToParagraphBlocks` / `normalizeSourceUrl` / `DEFAULT_REFERENCE_TYPE` / `REFERENCE_EXCERPT_PREVIEW_CHARS` 全在 shared，客户端与服务端不得各写一份；来源判重**没有** url 唯一约束、不建索引，口径 = `trim` → 去 `#fragment` → 去尾 `/`（顺序固定、**两侧都归一**），**只告知不拦截**（同一来源允许不同摘录）；详情页元信息判脏单源 = `lib/reference.ts` 的 `referenceMetadataDirty`（两侧按提交口径归一，正文不在判据内）。
- 推演边界提交基底必须用可见标记（`lib/deduction.ts` 的 `toggledDeductionNodes`）——拿 raw `config.deductionNodes` 回传会把失效 id 送回服务端，严格 400 会让该书标记操作永久锁死。
- 写作面：行内补全的灰字是 ProseMirror `Decoration.widget`（`contenteditable="false"`，**不进文档 / 不落盘 / 不计字数**），`Tab` 采纳是**一个事务**（一次撤销整段退掉）且**不计入码字统计**（章字数照常含）；工具条不得自任滚动容器（`sticky` 已是库 tooltip / 下拉的包含块）；高度链三处接通，中间不得用 `items-start` / `self-start` 截断（下游 `flex: 1` 拿不到剩余高度）。
- 新增练习页 = 三处同改：`components/nav/nav-items.tsx` 项集 / `lib/workspace-route-guard.ts` 的练习首段常量 / 「练习区无回收站、无概览」前提。
- 文本文件导入（范文等）必须走 `readTextFile`（UTF-8 → GB18030 回落，禁 `file.text()`）。 - 桌面能力检测唯一入口 = `client/src/lib/desktop.ts` 的 `desktopBridge()`（浏览器形态 / SSR 返回 null）；禁止在组件里直接摸 `window.aiEditorDesktop`。
- 泛型 `EntityList` / `EntityDetail` **已冻结**：不再承载新能力——列表只服务 location / relations，详情只服务 location / hook / timepoint 详情段与设定详情（由 `SettingWorkbench` 壳承载）；人物 / 设定 / 大纲页是自有工作台，见 `DESIGN.md`。
- 品牌与图标资产：`packages/client/public/provider-icons.svg`（供应商 logo）与 `client/public/brand-icon.svg`（系统面负形版，兼 favicon 与桌面图标源）的用法见 `DESIGN.md` / `50-desktop.md` §5.3；不要引入 `@lobehub/icons`，也不要另存图标副本。

### 桌面版

设计契约见 `docs/design/50-desktop.md`；实现侧不可省：

- preload 必须 CJS（源文件 `preload.cts`，`sandbox: true` 是既定基线），主进程 ESM；服务走主进程 in-process `startServer()`（不开子进程），退出复用 `ServerHandle.close()`；窗口加载 `http://127.0.0.1:<实际端口>`，**端口分段单源 = shared `constants/ports.ts`**（server / `vite.config` / desktop 全部派生，禁止复述字面量）。
- 应用级配置唯一载体 = `<userData>/desktop.json`；桌面包不得依赖 `process.cwd()` / 命令行参数；日志落 `<userData>/logs/ai-editor.log`；**preload 能力面 = `pickDirectory()` / `getLibraryRoot()` / `changeLibraryRoot()` / 关窗落盘的 `onFlushRequest()` / 缩放的 `getZoomState()` + `setZoom()` + `onZoomChanged()` / 关于的 `getAboutInfo()` + `onOpenAbout()`**（不暴露 fs / shell / ipcRenderer 原语）。**`AboutInfo` 在三处各自声明也必须同形**（主进程 `about-info.ts` / 沙箱 preload / client `lib/desktop.ts` 的 `DesktopBridge`）：preload 不能 import 主进程模块，加字段时漏一处不报错，只会让那一侧静默拿到 `undefined`。
- 「帮助 → 关于」的更新要点**只能构建期从仓库根 `CHANGELOG.md` 抽**（唯一实现 = shared `extractReleaseNotes`，client 构建配置注入 `__RELEASE_NOTES__`）；**禁止**运行时请求 GitHub / 读 asar 内副本，也**不注入版本号**（版本号唯一来源 = `app.getVersion()`，与菜单 disabled 版本行同源）。该段的文案口径在 `CHANGELOG.md` 头部（`### Highlights`，每版必写、纯文本）。
- **退出必须经 flush 通道**：关窗先拦一次、请渲染侧落盘（`desktop:flush-request` / `desktop:flush-done`，成败判定单源 = `client/src/lib/desktop-flush.ts` 的 `flushSucceeded`），**不得在 `before-quit` 里抢跑 `closeServer()`**——落盘要打 HTTP，服务端得活到那时（菜单「退出」下 `before-quit` 先于窗口 close）；因此 `before-quit` **只在无窗口时**才关服务端，判定单源 = `quit-sequence.ts` 的 `shouldCloseServerOnBeforeQuit`。
- 打包不可省：`pnpm deploy --prod` + `npmRebuild: false` + 显式 `linux.executableName`（scope 名里的 `@` 会被 AppImage 工具链拒收）；Electron 42+ 无 postinstall（懒下载，install 阶段不要依赖它存在）。
- `electron-updater` 是 CJS ⇒ 必须默认导入 + 解构（具名导入在打包态直接崩、typecheck 不报）；只在 Windows 安装态、用户确认后先 `await closeServer()` 再 `quitAndInstall(true, true)`。
- 升级路径守卫不可回退：`installer.nsh` 的 `customUnInstall` 开头保留 `${If} ${isUpdated}` / `${If} ${Silent}` 早退（漏掉会在升级时弹「清除使用数据」）。卸载清理删目录前**必须先验签名文件** `<书库>/.ai-editor/library.json`——书库目录名是通用名，按名 `RMDir /r` 会误删用户自建的同名目录；`<userData>` 存在性检查用 `desktop.json`。
- 打包分工：本地只打 Linux 包自查，Windows 包只由 CI 出（本地交叉需 Wine）；workflow 不写 pnpm `version`（从根 `packageManager` 读）。
- **界面缩放的写入口只在主进程**：键位（`Ctrl/Cmd + = / - / 0`，`before-input-event` + 纯函数 `zoomKeyIntent`）、应用菜单、设置页「通用 → 界面缩放」卡三者都落到 `applyZoom`；档位阶梯单源 = `desktop/src/zoom.ts` 的 `ZOOM_FACTORS`（菜单与卡片都不得写百分比字面量）。渲染层只经三个 preload 能力接触缩放：`getZoomState()` / `setZoom("in"|"out"|"reset")`（**只收意图、不收数字**；端点由主进程下发 `atMin` / `atMax` / `atDefault`）/ `onZoomChanged(handler)`；**三个 handler 的注册点必须在 `loadURL` 之前**（`AppShell` 开机即订阅）。比例显示面**只两个**（卡片常驻 + 变化 toast，同 `key: "zoom"`；「快捷键」tab 不显示）；**client 禁止拦这三组键**（浏览器形态交给原生缩放，设置页清单只是 `desktopOnly` 展示）。缩放**只能在 `did-finish-load` 里设**（`loadURL` 前是空操作、每次导航都会重置），窗口 `show: false` 到那次重放之后再显示；`desktop.json` 只有一条写入管道 = `writeDesktopConfig`，入参只写调用方拥有的键（`projectRoot` 必填，`zoom` / `window` 可省），**省略的键由 writer 从盘上读回携带**——禁止再拼全量对象（漏带一个键就是那个键静默重置，且不报错）。窗口几何（尺寸 / 位置 / 最大化）的唯一实现 = `desktop/src/window-state.ts` 的纯函数 + `main.ts` 接线：几何一律取 `getNormalBounds()`、只在 `isNormal()` 时更新、恢复次序「设缩放 → 最大化 → show」（`maximize()` 会显示窗口）；落盘时机与越界兜底见 `50-desktop.md` §4.3。

### 测试与验证

- 各包 `test` script = `vitest run`；各包 tsconfig 已 `exclude: ["src/**/*.test.ts"]`，不要改回——**`*.test.ts` 不进 `pnpm typecheck`**，编译期断言（`satisfies` / 穷尽性检查）必须写在 src 模块里；`.test.tsx` 仍会被 typecheck（有意保留）。
- 改 shared / db / tools 的 `src` 后先 `pnpm -r build` 再 typecheck / 下游测试（下游读上游 **dist**，不重建会给假绿）。server dev script 用 `cross-env`（Windows 可跑）；ESLint 只开 `react-hooks/rules-of-hooks`（不引 exhaustive-deps）。
- **排序键必须平台无关**：`localeCompare` 的结果取决于 ICU（Windows zh-CN）与 C locale（Linux/CI）——
  凡进入**断言**或**接口契约**（列表返回顺序）的排序一律用码元比较（`a < b ? -1 : a > b ? 1 : 0`）或 ASCII 键；
  中文名排序只允许出现在纯展示层，且不得被测试固定。已因此红过两次 CI（v0.0.66 前后各一次）。
- 变异 / 探针验证只能用 `cp -r` 真副本或 `git worktree`，禁止硬链接副本 + 就地截断写（会写穿 inode 污染源仓库）；恢复后复跑全量回归；worktree 验证的前置条件见「协作流程」。
- **测试沙箱必须同时设 `HOME` 与 `USERPROFILE`**（Windows 的 `os.homedir()` 只读后者；只改 `HOME` 会让用例静默读写真实 `~/.pi/agent` / `~/.ai-editor/pi-agent`）。已内置 `expect(homedir()).toBe(tmp)` 守卫的 6 个文件：`routes/{chat,settings,kind-guard,practice,smoke}.test.ts`、`web-search.test.ts`；新建靠家目录隔离的用例照抄该三行。Windows 本机剩余的既有红只剩「权限位 / 外部服务」两类（`0600` 断言 / 本地 WebDAV 403），清单见 `backlog.md`「开发环境」；临时目录清理的约定（`maxRetries` 与「为什么 `force` 不管用」）见 `build.md`——**不能当基线**。
- **工具阻塞项的注释口径**（2026-11）：`pi-lens-ignore: <rule>` 只允许用于「结构已保证、工具无法验证」的两类固定形状——SQL 占位符插值（如 `IN (?,?,?)` 的拼接）、schema 快照 / 字面量联合表名；抑制必须同级写一句真实来源，禁当兜底。`SAFETY:` 沿用 `relation.ts` / `entity.ts` 同族措辞（无投影 `select()` 返回全列 ↔ 行映射器假设足够），不新起第二种说法。undici `factory` / `clientFactory` 的 `opts: object` 是上游签名（`pool.d.ts` / `agent.d.ts` / `proxy-agent.d.ts`），禁为过 lint 收窄成 `Pool.Options`（参数逆变会赋不进该字段）。无投影 `select()` 需要 widen 断言、投影 `select()` 不需要——差别以 `pnpm typecheck` 实断为准，不靠记忆。

## 产品非目标与延期项

- 非目标（理由见 `docs/design/00-master-design.md`「批量导入边界」）：不做超长小说正文生成、不做批量拆解导入——重新引入前必须先改设计文档；延期项与有意口径见 `docs/design/backlog.md`（多标签页、undo、token 聚合面、跨书参考资料导入等）。

## 仓库与目录

`docs/`、`scripts/`、`test-project/` 在仓库根；包内路径相对 `packages/`。`test-project/` 整体不入库（含运行时生成的 `.ai-editor/config.json`）；创作根 `.ai-editor/config.json` 只属服务端（`debug` 用户手编、`lastProject` 服务端在 open / rename 成功后合并写入，见 `config.md`）。
