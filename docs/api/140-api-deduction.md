# 剧情推演（140）

> 设计语义与不变式见 [`../design/70-deduction.md`](../design/70-deduction.md)；表结构见 [`../db/30-db-deduction.md`](../db/30-db-deduction.md)「剧情推演三表」；页面契约见 [`../ui/DESIGN.md`](../ui/DESIGN.md) `deduction-page`。
> 公共约定 / 错误包裹见 [api-public.md](./api-public.md)，错误码见 [error-code.md](./error-code.md)。请求 / 响应 schema 单一来源 = `@whispering233/ai-editor-shared` `types/api.ts`。

推演只在**小说工作区**（`kind = "novel"`）可用：整组路由挂 `requireKind("novel")`，handler 内另有一处 `assertWorkspaceKind` 兜底（与练习端点同款）。

## 生成（复用 POST /chat）

推演**没有专用生成端点**：客户端在既有对话请求的 `context` 里带上推演参数。

```typescript
// POST /api/v1/chat —— context 增补
{
  message: string,                 // 客户端给一句固定指令即可（真正的指令在推演内核提示词里）
  context: {
    deduction?: {
      session_id: string,          // 目标推演
      parent_candidate_id?: string,// 从哪个候选继续（缺省 = 根轮）
      replace_round_id?: string,   // 重跑：要替换掉的旧轮 id（必须是**叶子轮**；见「重跑」）
      params: DeductionParams      // 本轮参数；服务端校验后作为轮次快照落库
    }
  }
}
```

- **服务端按 id 现读展开**：起点章（来自主大纲或上游 draft）、邻近骨架、标记边界、上游链——**客户端只发 id 与结构化参数，不发送任何展开后的文本**（同 `focus_deduction` / 练习注入口径）。
- **重跑**：带 `replace_round_id` 时，提交工具在同一事务里**删旧轮 + 写新轮**；`replace_round_id` 不是本推演的轮次、或该轮已有下游轮次（`parent_candidate_id` 指向它的候选）→ 工具失败（不产生半截状态）。**不支持只重跑三条中的某一条**（三条必须同刻同构），但支持「只改一格标签再重跑整轮」。
- **写入由提交工具完成**：agent 调用 `submit_deduction_round`（自动权限，非提案），服务端校验后写入轮次与三家候选；结果经 `tool_execution_end` 的 `details` 下发（工具须登记进 shared `TOOL_DETAILS_TO_CLIENT`）。
- **推演会话的工具面 = 自动权限全量 + 该提交工具**；不注册任何提案工具。
- **每轮 = 一个一次性会话**：不续聊、**不列进 `GET /chat/sessions` 的会话列表**（`turn_end` / `agent_end` 的 `usage` 照常可用）。
- 失败语义沿用聊天：`409 CHAT_BUSY`（同项目单在途流）/ `400 LLM_API_KEY_MISSING` / `409 NO_PROJECT_OPEN`。

### 提交工具 `submit_deduction_round`

```typescript
// 入参（TypeBox schema 在 packages/tools）
{
  candidates: [              // 恰好 DEDUCTION_CANDIDATES_PER_ROUND 条；不等于即工具报错（模型自纠）
    {
      label: string,         // 走向标签，≤ shared MAX_DEDUCTION_LABEL_CHARS
      chapters: [            // 条数须落在本轮 params.chapter_count 的上界内
        { title, summary, function?, tension?, tags? }
      ]
    }
  ]
}
```

- **章字段复用大纲章的既有字段集**：`title` / `summary` / `function` / `tension` / `tags`（枚举与标签校验单源 = shared `CHAPTER_FUNCTIONS` / `CHAPTER_TENSIONS` / `nodeTagsSchema`）。
- **模型不得提供 id / 序号**：`ord` 由服务端按数组序归一，id 服务端生成。
- `content` **只给一句 ack**（「已提交三条候选」），全量候选只走 `details`（登记进 shared `TOOL_DETAILS_TO_CLIENT`）——与 `propose_*` 同一口径，避免三条候选被回灌进模型上下文。
- 校验失败 = 工具失败（结构化错误喂回，pi 转 error tool result），不写库。

## 推演会话（sessions）

### GET /api/v1/deduction/sessions

```typescript
// Res data
{ sessions: [{ id, name, anchor, roundCount, createdAt, updatedAt }] }
```

`anchor` 是**联合类型**（与 draft 的 `anchor` 同一形状，单源 = shared `DeductionAnchor`）：

```typescript
type DeductionAnchor =
  | { kind: "outline", chapter_id: string }                     // 起点 = 主大纲的章
  | { kind: "draft", draft_id: string, chapter_id: string }     // 起点 = 某份副大纲的生成章
```

**推演可以从副大纲继续**（起点 = 该 draft 的某个生成章），这正是 `kind: "draft"` 存在的原因；下游 draft 提升时要沿这条链把上游一起落地（见 `promote`）。起点已失效的推演**照常列出**（历史可回看），只在详情里标破损。

### POST /api/v1/deduction/sessions

```typescript
// Req
{ name: string, anchor: DeductionAnchor }
// Res data
{ session: {...} }
// 400 OUTLINE_NODE_NOT_FOUND —— kind="outline" 时：起点不存在 / 已软删 / 祖先链软删 / 不是章
// 404 DEDUCTION_DRAFT_NOT_FOUND —— kind="draft" 时：该 draft 不存在
// 400 VALIDATION_ERROR —— kind="draft" 时：chapter_id 不在该 draft 的生成章里
```

`name` 取 shared `MAX_DEDUCTION_NAME_CHARS`；空串 → 400。**起点一旦创建不可改**（改起点等于换一棵树，请新建推演）。

### GET /api/v1/deduction/sessions/:id

```typescript
// Res data
{
  session: { id, name, anchor, createdAt, updatedAt },
  rounds: [                       // 按 created_at 升序；树由 parentCandidateId 重建
    { id, parentCandidateId, params, selectedCandidateId, createdAt,
      candidates: [{ id, ord, label, chapters: [...] }] }
  ]
}
// 404 DEDUCTION_SESSION_NOT_FOUND
```

**一次返回整棵树**（不做分页）：单次推演的轮次是几十条量级，分页只会让前端多一轮状态。

### PATCH /api/v1/deduction/sessions/:id

```typescript
// Req：{ name?: string }（空对象 = 幂等）
// Res data：{ session }
```

### DELETE /api/v1/deduction/sessions/:id

物理删（连同轮次）。**不让 draft 级联**：draft 与树在创建时即脱钩（`70-deduction.md` §2），删树不影响已存的副大纲；但 draft 的 `anchor` 若指向本树某章，那条 draft 会变成「锚点破损」——读取时如实呈现，提升时报错（见 `DEDUCTION_ANCHOR_BROKEN`）。

### POST /api/v1/deduction/sessions/:id/select

```typescript
// Req：{ round_id: string, candidate_id: string }（须属于本推演；round 必须是**末轮**）
// Res data：{ round: { id, selectedCandidateId } }
// 404 DEDUCTION_SESSION_NOT_FOUND —— 推演不存在
// 400 VALIDATION_ERROR —— 该轮不是末轮（已有下游轮次）/ 轮次不属于本推演 / candidate_id 不属于该轮
```

记录「当前轮选中哪条」——树渲染与「从这里继续 / 存为副大纲」都读它。同一轮的多次选中只保留最后一次。

**只允许改末轮**：非末轮的选中被下游轮次依赖，改它会让下游变成树上不可达的分支（面包屑只走选中路径）。要看历史轮的候选，用工作台面包屑回看（只读，不提供「选这条」）。把「丢弃下游后改选」登记在 `../design/backlog.md`。

## 副大纲（drafts）

### POST /api/v1/deduction/drafts

```typescript
// Req
{ session_id: string, candidate_id: string, name: string }
// Res data
{ draft: {...} }
// 404 DEDUCTION_SESSION_NOT_FOUND —— 推演不存在
// 400 VALIDATION_ERROR —— 候选不属于该推演 / 路径父子链成环
```

**存为副大纲 = 把「起点到该候选」的整条路径冻结**成一份 draft：

- `chapters` = 路径上每一轮被选中的候选的章，按顺序拼接；
- `anchor` = **该推演的 `anchor` 原样拷贝**（`70-deduction.md` §5.1）。推演从主大纲起 ⇒ draft 锚主大纲的章；推演从某份副大纲起 ⇒ draft 锚那份副大纲的生成章。**不引入第三种锚点，也不需要推测「上游 draft」是谁**——上游就是推演的起点。

- **draft 创建即与树脱钩**：后续在树上继续推演不改已存 draft；要更新就再存一份。
- 生成章在这里**分配 `ch-*` id**（`generateId("ch-")`，与大纲节点同一 id 空间）。
- 重名允许（不同 draft 可以同名），不做唯一约束。

### GET /api/v1/deduction/drafts

```typescript
// Res data
{ drafts: [{ id, name, chapterCount, anchor, promotedAt, createdAt, updatedAt }] }
```

### GET /api/v1/deduction/drafts/:id

```typescript
// Res data
{
  draft: { id, name, anchor, chapters: [{ id, title, summary, function?, tension?, tags? }], promotedAt, createdAt, updatedAt },
  inherited: {                  // 起点之前的只读上下文（服务端现读，draft 不存内容）
    kind: "outline" | "draft",
    nodes: [{ id, title, type }],   // 只到起点章为止（含）
    broken?: boolean                // 锚点解析失败（上游 draft 已删 / 章已 purge）
  }
}
// 404 DEDUCTION_DRAFT_NOT_FOUND
```

`inherited.broken = true` 时 `nodes` 为空数组，`promote` 会拒绝（见下）。

### PATCH /api/v1/deduction/drafts/:id

```typescript
// Req：{ name?: string, chapters?: [{ id, title?, summary?, function?, tension?, tags? }] }
```

- **已提升的 draft 变只读**：`promoted_at` 非空 → 400 `DEDUCTION_DRAFT_PROMOTED`（否则改了生成章会与 `outline.json` 里同 id 的副本静默分叉）。
- **只能编辑生成章**（`chapters` 里出现未知 id → 400 `VALIDATION_ERROR`）；继承段不可编辑（`70-deduction.md` §2）。
- 编辑是**部分合并**：未传的章原样保留，未传的字段保留原值；`chapters` 里**缺省的章 = 删除**（生成章可删，这是 draft 的自由度）。
- 章 id 不允许改（id 是提升时的落地身份，改了等于换了一个章）。

### DELETE /api/v1/deduction/drafts/:id

物理删。**下游 draft 不级联删**，但它们的 `anchor` 会变成破损——读取时如实呈现，提升时报错。

### POST /api/v1/deduction/drafts/:id/promote

```typescript
// Req：{}（空 body）
// Res data
{
  alreadyPromoted: boolean,                                            // true = 幂等命中，本次未写任何东西
  promoted: [{ draftId, name, createdNodeIds: string[], volumeId }],  // 从链首到本 draft（含上游连带）
  nodes: [...]                                                         // 落地后的节点投影
}
// 400 DEDUCTION_ANCHOR_BROKEN —— 链上任一环锚点解析失败（上游 draft 已删 / 起点章已 purge），
//   或起点章不属于任何卷（存量直挂 root）、所属卷已不存在（v1 不跨卷，必须能确定落点卷）
// 409 OUTLINE_ANCESTOR_DELETED —— 起点所在卷已软删
```

语义（`70-deduction.md` §5.3 / §5.4）：

1. 沿 `anchor` 向上解析，**未提升的上游 draft 先递归提升**（纯追加）；
2. 落地 = 在起点章之后按序插入本 draft 的生成章（**章 id 原样写入**），更新父卷排序；
3. **不软删任何既有节点**；
4. **跨存储的顺序不变式（不是事务）**：`outline.json` 只能「整树读 → 内存改 → 原子写」，SQLite 的 `promoted_at` 在另一个存储，**两者没有共同事务**。因此口径是：
   - **一次读树 → 在内存里按「链首 → 链尾」把整条链的生成章一次追加 → 一次原子写**（这是唯一的「全有全无」边界）；
   - **先写树、后置 `promoted_at`**（顺序固定，不可反）；
   - 两步之间的中断是必然存在的窗口 ⇒ **重试靠按章 id 幂等**：树里已存在同 id 的章就跳过、只为缺的部分追加，然后补置 `promoted_at`；**不靠 409 守卫**；
5. **幂等**：`promoted_at` 已非空 → 直接返回 `alreadyPromoted: true` + 上次的落地清单，**本次不写任何东西**（不是 409——同一个动作重复点不该报错，同一个动作的结果必须可重放）；
6. **已提升的 draft 只读**（`PATCH` 拒绝），所以「本 draft 的生成章已在树里」之后不会再变，幂等判据成立。

`volumeId` = 起点章所属卷（v1 不跨卷；跨卷落地见 `../design/backlog.md`）。

## 请求 / 响应 schema 说明

- 所有 `params` 字段由 shared 的 zod schema 校验；缺省键 = 不约束（不是空值语义）。
- **本轮新增错误码**（须同步 `error-code.md`）：`DEDUCTION_SESSION_NOT_FOUND`（404）、`DEDUCTION_DRAFT_NOT_FOUND`（404）、`DEDUCTION_ANCHOR_BROKEN`（400）、`DEDUCTION_DRAFT_PROMOTED`（400，已提升的 draft 禁止编辑）。
- 章骨架的 `tags` 与大纲节点同 schema（`nodeTagsSchema`：trim / 单值长度 / 条数上限），服务端归一后落库。
- 文本上限常量全部在 shared：`MAX_DEDUCTION_NAME_CHARS` / `MAX_DEDUCTION_LABEL_CHARS` / `MAX_DEDUCTION_FORBIDDEN_CHARS` / `DEDUCTION_CANDIDATES_PER_ROUND` / `DEDUCTION_CHAPTER_COUNT_MIN` / `DEDUCTION_CHAPTER_COUNT_MAX`；注入段与列宽的上限不在本模块：`DEDUCTION_NEARBY_CHAPTERS_MAX`（邻近骨架列章数）与 `DEDUCTION_COLUMN_MIN_WIDTH`（三列对照列宽下限）；**候选章摘要不另设常量**，复用大纲节点的 `MAX_NODE_SUMMARY_CHARS`（同值同概念：提升后它就是节点的 `summary`）。散文与注释只引用常量名，不复述数字。