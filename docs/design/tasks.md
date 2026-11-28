# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡，完成后清卡（历史见 `CHANGELOG.md`）；未排期项进 `backlog.md`；执行纪律见 `AGENTS.md`「协作流程」。

## 当前：剧情推演（v1）

设计契约：`docs/design/70-deduction.md` · 端点 `docs/api/140-api-deduction.md` · 表 `docs/db/schema.md`「剧情推演三表」· 页面 `docs/ui/DESIGN.md` `deduction-page`。

**通用完成判据（每张卡都要满足）**：`git log` 含本卡的新 commit、`git status` 干净；回到 main 后 `pnpm -r build`（改了 shared/db/tools 的 src 时）+ `pnpm typecheck` + `pnpm lint` + `pnpm -r test` 全绿。**worktree 里不跑 pnpm/tsc**（新检出没有 `node_modules` 与 `dist`，只会得假绿）。

---

### K1 · 契约层（shared） ✅

**状态**：已完成（97a59be6 + 19d1c7f7）

**目标**：把推演的所有对外形状一次性定死，后面每张卡只消费。

**范围**：`packages/shared/src/constants/deduction.ts`（新）、`constants/tool.ts`、`types/api.ts`、`types/index.ts`、`constants/index.ts`。

- 常量：`MAX_DEDUCTION_NAME_CHARS` / `MAX_DEDUCTION_LABEL_CHARS` / `DEDUCTION_CANDIDATES_PER_ROUND` / `DEDUCTION_CHAPTER_COUNT_MIN` / `DEDUCTION_CHAPTER_COUNT_MAX` / `DEDUCTION_COLUMN_MIN_WIDTH`。**候选章摘要复用 `MAX_NODE_SUMMARY_CHARS`**（同值同概念，不新建常量）。
- 类型：`DeductionAnchor`（判别联合 `outline` / `draft`）、`DeductionParams`、`DeductionChapter`、`DeductionCandidate`、`DeductionRound`、`DeductionSession`、`DeductionDraft` + 各端点的请求 / 响应 zod schema（`.strict()`）。
- `chatSendReqSchema` 的 `context` 加 `deduction?`（形状见 `80-api-chat.md`）。
- `TOOL_DETAILS_TO_CLIENT` 加 `submit_deduction_round`；`TOOL_NAMES` 分组同步。
- `ERROR_CODES` 加四个推演码（`DEDUCTION_SESSION_NOT_FOUND` / `DEDUCTION_DRAFT_NOT_FOUND` / `DEDUCTION_ANCHOR_BROKEN` / `DEDUCTION_DRAFT_PROMOTED`）。

**验证**：`constants.test.ts` 的 `TOOL_NAMES` / `TOOL_DETAILS_TO_CLIENT` 字面量断言同步更新；新增 `schema` 的 `.strict()` 未知键拒绝用例。

---

### K2 · 存储层（db） ✅

**状态**：已完成（39345165 + 3237c9aa）

**目标**：三张表 + 查询函数，独立于任何上层。

**范围**：`packages/db/src/migrations/016_deduction.ts`（新）+ `migrations/index.ts`、`packages/db/src/tables.ts`（`sqliteTable` 与 `CREATE_TABLES_SQL` 双份）、`packages/db/src/schema.ts`（`SCHEMA_VERSION = 16`）、`packages/db/src/queries/deduction.ts`（新）+ `queries/index.ts`。

- 三表形状严格照 `docs/db/schema.md`；`anchor` / `params` / `candidates` / `chapters` 全部 **text 模式 + 行映射防御解析**（禁 drizzle `mode:'json'`）。
- 查询函数：session CRUD、round 追加 / 按 session 全读 / 删除叶子轮、select 更新、draft CRUD、按 id 取 draft 与章。
- 迁移必须**幂等**（`IF NOT EXISTS`）。

**验证**：`schema.test.ts` 的建表 SQL 双向比对与 `SCHEMA_VERSION` 断言；新增 `queries/deduction.test.ts`（含坏 JSON 行不得打挂列表）。

---

### K3 · 提交工具（tools） ✅

**状态**：已完成（420e9304 + 49632600）

**范围**：`packages/tools/src/index.ts`（注册）、`packages/tools/src/schemas/index.ts`、`packages/tools/src/deduction/*.ts`（新）。

- `submit_deduction_round`：TypeBox schema（`DEDUCTION_CANDIDATES_PER_ROUND` 条候选、章数 ≤ 本轮上界、`function` / `tension` 枚举、标签与摘要长度、**不接受 `id` / `ord`**）——**这是工具入参的唯一事实源**（shared 里不放工具 schema），`run` 里校验 + 写库 + **`details` 携带全量候选**，`content` 只给一句 ack。
- **ack/details 信封 + 适配层拆分一并落地**（已实测：AUTO 分支的 `content`/`details` 恒等，分离原本只存在于 PROPOSAL 分支）：tools 包导出 `ToolAckResult` + `isToolAckResult`，`agent/src/runtime/tools.ts` 的 `toPiTool` 认信封；同时把 `deductionExclusive` 的**门控**落在这里（`toolContext.deduction === undefined` 时不注册）。
- `replace_round_id`：校验「属本推演 + 叶子轮」，同事务删旧写新；不满足 → 抛错（不写）。
- 工具上加「仅推演可见」标记（K4 消费）。

**验证**：`tools/src/index.test.ts` 的 `toolCount()` 断言与文件头口径注释同步；新增 `deduction.test.ts` 覆盖 3 条/非 3 条候选、候选给 `id`/`ord` 被拒、章数越界、标签空串、叶子轮守卫、`content` 不含候选正文。

---

### K4 · 推演会话装配（agent） ✅

**状态**：已完成（131327f3）

**范围**：`packages/agent/src/runtime/system-prompt.ts`（`DEDUCTION_KERNEL_PROMPT`）、`runtime/tools.ts`（`purpose` 轴）、`runtime/project-runtime.ts`、`runtime/resources.ts`、`runtime/paths.ts`（推演会话子目录）。

- `purpose: "chat" | "deduction"` 只做两件事：选 `DEDUCTION_KERNEL_PROMPT`、把工具面收窄到 `permission === "auto"`。**「仅推演可见」的门控已在 K3 落地**（判 `toolContext.deduction`），不要在这里再写第二份判据。
- 推演会话的文件落 `<项目根>/sessions/deduction/`。
- **前缀稳定性测试**：`createCustomTools` 调两次 → `JSON.stringify([name, description, parameters])` 全等；`systemPrompt` 两次全等。

**验证**：新增 `deduction-runtime.test.ts`；`project-runtime.test.ts` 的小说工具名单断言**保持不变**（证明 `purpose` 轴没污染既有装配）。

---

### K5a · 推演会话 REST（server） ✅

**状态**：已完成（fc84c3b2 + 6e9cc5df）

**范围**：`packages/server/src/routes/deduction.ts`（新）、`src/chat-context.ts`（推演注入段）、`src/index.ts`（路由挂载 + `requireKind("novel")`）。

- `GET/POST /deduction/sessions`、`GET/PATCH/DELETE /deduction/sessions/:id`、`POST .../select`。
- `context.deduction` 展开为注入段（起点 / 邻近骨架 / 标记边界 / 参数 / 上游链），**客户端只发 id 与结构化参数**。
- 推演会话走 `purpose: "deduction"` 的独立装配，与聊天运行时分开。

**验证**：新增 `routes/deduction.test.ts`（沙箱须同时设 `HOME` 与 `USERPROFILE` + `expect(homedir()).toBe(tmp)` 三行守卫）。

---

### K5b · 生成接线与注入（server） ✅

**状态**：已完成（a04ac871）

**范围**：`src/chat-runtime.ts`、`src/routes/chat.ts`、`src/chat-context.ts`。

- `context.deduction` 校验（shared schema）→ 装配时**同时**给 `purpose: "deduction"` 与 `toolContext.deduction`（K4 的不变式：缺一即抛错）。
- **每轮一个全新 `sessionFile`**（`acquireProjectRuntime` 按 `(projectRoot, sessionFile)` 复用 ⇒ 复用即同一会话），落在 `sessions/deduction`。
- 注入段：起点章（章号 · 标题 · 计划摘要）、起点所在卷的邻近骨架、标记边界（数量与相邻区间章数）、本轮参数、上游链（起点在副大纲里时）。**上限走常量，不注入正文**。
- 已知副作用照 `70-deduction.md` §3.1：切运行时清提案仓，不修（backlog 已登记）。

**验证**：`chat.test.ts` 增 `context.deduction` 注入断言（注入段包含起点章标题、不含正文）+ `purpose`/sessionFile 接线断言。

---

### K6 · 副大纲与提升（server · 下半） ✅

**状态**：已完成（fde5ee78 + 7166f87b）

**范围**：`packages/server/src/routes/deduction-drafts.ts`（新）、`packages/db/src/storage/outline.ts`（若需追加批量的纯函数）。

- `drafts` 五个端点 + `promote`。
- **提升的顺序不变式**：一次读树 → 内存里按「链首 → 链尾」追加整条链 → 一次原子写 → 再置 `promoted_at`；重试按章 id 幂等（树里已有则跳过），不靠 409。
- 已提升的 draft：`PATCH` → 400 `DEDUCTION_DRAFT_PROMOTED`；`promote` 再调 → `alreadyPromoted: true` 且不写。
- `anchor` 解析失败 → 400 `DEDUCTION_ANCHOR_BROKEN`，**不写半截**。

**验证**：新增 `routes/deduction-drafts.test.ts`：正常追加、上游连带、上游已删中止、中断后重试不重复插章、已提升再调幂等。

---

### K7 · 页面骨架（client · 上半） ✅

**状态**：已完成（6c55ed80 + d6d36ede）

**范围**：`packages/client/src/pages/Deduction.tsx`（新）、`components/nav/nav-items.tsx`、`hooks/use-route.ts`、`main.tsx`、`hooks/use-deduction-rail.ts`（新）、`lib/api.ts`。

- 路由 `#/deduction` / `#/deduction/session/:id` / `#/deduction/draft/:id`（三段路径按 `references` / `writing` 同款归一）。
- 左栏十二项、「剧情推演」夹在 `"/canvas"` 与 `"/characters"` 之间。
- rail 两段（推演 / 副大纲）+ 宽度与收起持久化 `ai-editor:deduction-rail`。

**验证**：`nav-items.test.ts` 的小说项集与 `KNOWN_ROUTE_SEGMENTS` 断言同步；`use-route.test.ts` 加三段路径用例。

---

### K8 · 三列对照与生成（client · 中） ✅

**状态**：已完成（b7dd7eb7 + 0f01b502）

**范围**：`components/deduction/deduction-columns.tsx`、`deduction-breadcrumb.tsx`、`Deduction.tsx` 接线。

- `auto-fit` + `minmax(DEDUCTION_COLUMN_MIN_WIDTH)` 三列；末轮才有「选这条」，历史轮只读。
- 面包屑 = 选中路径；点任一级回看。
- 生成 = `POST /chat` + `context.deduction`，走 `use-sse`；生成中禁用 + 已用时；从 `tool_execution_end.details` 取结果后重拉详情。
- 重跑本轮（`replace_round_id`）。

**验证**：新增 `deduction-columns.test.tsx`（末轮/历史轮按钮差、面包屑级数）；浏览器像素核对一次（整页重载后再看）。

---

### K9 · 参数与副大纲（client · 下） ✅

**状态**：已完成（776f677d + 20590aa8）

**范围**：`components/deduction/deduction-params-dialog.tsx`、`deduction-draft-detail.tsx`、`Deduction.tsx`。

- 参数面板三段 + 三格标签（可留空）+ `canCloseConfirm` 在途不可关。
- 存为副大纲（Dialog）→ 跳 `draft/:id`。
- 副大纲详情：继承段只读（破损换 `error-banner`）、生成章可编辑、**已提升转只读**、`useUnsavedGuard` 注册。

**验证**：新增两个组件测试；`design-discipline.test.ts` 相关条目（错误文案用 `text-error-text` / `ErrorBanner` / `DialogContent` 宽度档 / 未保存守卫不得直用旧 hook）全绿。

---

### K10 · 提升与错误面（client · 收口） ✅

**状态**：已完成（881f4528）

**范围**：`Deduction.tsx` + draft 详情的提升动作。

- 提升成功 → 结果条（整条链 + 落地章清单，可点跳 `#/outline/:id`），**不自动跳转**。
- 失败（`DEDUCTION_ANCHOR_BROKEN` / `OUTLINE_ANCESTOR_DELETED`）→ `ErrorBanner` + 指路大纲页。

**验证**：新增提升成功 / 失败 / 幂等三态用例。

---

### K11 · 文档同步与守卫

**状态**：进行中——文档对账已做（K11a）、浏览器走查进行中（K11b）；`CHANGELOG.md` 版本段与清卡由收尾负责。

**范围**：`docs/api/00-api-index.md` 校对、`docs/docs-map.md`、`CHANGELOG.md`（版本段，**不 bump 版本**）、`docs/design/tasks.md` 清卡。

- 校对文档与实现的每一处偏差（尤其 `anchor` 形状、`replace_round_id`、`alreadyPromoted`）。
- 补一条源码守卫：`submit_deduction_round` 不得出现在 `chat` 用途的工具集里（防回归成"聊天里也能提交推演"）。

**验证**：全量 `pnpm -r test` + 一次浏览器走查（新建推演 → 生成 → 选一条 → 继续 → 存为副大纲 → 提升）。

---

## 依赖与并行

```text
K1 → K2 → K3 → K4 ─┬→ K5a → K5b ─┬→ K6 ────┐
                   │               └→ K7 → K8 ┴→ K9 → K10 → K11
```

- **必须串行**：K1→K2→K3→K4（契约与装配是其余一切的前置）。
- **可并行**：K6（server 下半）与 K7/K8（client 上半）互不触碰；但**同一 cwd 只允许一个写者**，并行须各开临时 worktree。
- K5 已拆为 K5a（纯 CRUD 路由）与 K5b（chat 接线与注入）：前者机械、后者是 server 侧风险点，分开验。
- K9 需要 K6（副大纲端点）与 K8（三列）都在，故串行。

未排期项与有意不做的能力（跨卷、替换式提升、丢下游改选、重跑单条、串行独立会话生成）见 `backlog.md`。