# 剧情推演（140）

> 设计语义与不变式见 [`../design/70-deduction.md`](../design/70-deduction.md)；表结构见 [`../db/30-db-deduction.md`](../db/30-db-deduction.md)「剧情推演三表」；页面契约见 [`../ui/DESIGN-layout-components.md`](../ui/DESIGN-layout-components.md) `deduction-page`。
> 公共约定 / 错误包裹见 [api-public.md](./api-public.md)，错误码见 [error-code.md](./error-code.md)。请求 / 响应 schema 单一来源 = `@whispering233/ai-editor-shared` `types/api.ts`。

推演只在**小说工作区**（`kind = "novel"`）可用：整组路由挂 `requireKind("novel")`，handler 内另有一处 `assertWorkspaceKind` 兜底（与练习端点同款）。

> 实现：推演三表的**库读写唯一入口 = db 包 `queries/deduction.ts`**（路由层不碰表）；请求 schema 单一来源 = shared `types/deduction.ts`，响应一律过 `okParsed` 自检（不符 → 500）。字段命名：响应 camelCase，`anchor` / `params` 是输入形状原样回显（snake_case），映射只在该路由的 `toSession` / `toRound` 两处。推演不进回收站：删除 = 物理删（db 层同一事务删轮次），**不级联删副大纲**（draft 创建即脱钩）。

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
      params: DeductionParams      // 本轮参数（含可选 premise）；服务端校验后作为轮次快照落库
    }
  }
}
```

- **服务端按 id 现读展开**：起点（章 / 卷末）、邻近骨架、本轮参数（含故事前提）、上游链——**客户端只发 id 与结构化参数，不发送任何展开后的文本**（同 `focus_deduction` / 练习注入口径）。**不注入推演边界**：`deduction_nodes` 是讨论阶段的事实；作者要把边界变成生成约束，写进本轮 `params.goal` / `params.forbidden`。
- **重跑**：带 `replace_round_id` 时，提交工具在同一事务里**删旧轮 + 写新轮**；`replace_round_id` 不是本推演的轮次、或该轮已有下游轮次（`parent_candidate_id` 指向它的候选）→ 工具失败（不产生半截状态）。**不支持只重跑三条中的某一条**（三条必须同刻同构），但支持「只改一格标签再重跑整轮」。
- **写入由提交工具完成**：agent 调用 `submit_deduction_round`（自动权限，非提案），服务端校验后写入轮次与三家候选；结果经 `tool_execution_end` 的 `details` 下发（工具须登记进 shared `TOOL_DETAILS_TO_CLIENT`）。
- **故事前提**：`params.premise`（可选）只在「根轮（无 `parent_candidate_id`）+ 卷锚点 + 该卷无可见章」时使用；其余场景忽略。上限 = shared `MAX_DEDUCTION_PREMISE_CHARS`；随轮落档；**不是 DB 列**。上述场景前提为空时由客户端禁用生成并给出可读原因（服务端不做硬校验）。
- **推演会话的工具面 = 自动权限全量 + 该提交工具**；不注册任何提案工具。
- **每轮 = 一个一次性会话**：不续聊、**不列进 `GET /chat/sessions` 的会话列表**（`turn_end` / `agent_end` 的 `usage` 照常可用）。**讨论另走聊天**：开篇筹备（`context.deduction_prep`，见 `80-api-chat.md`）或带着推演边界问 AI（`focus_deduction`）都是普通聊天会话，进聊天列表；它们不是推演轮次，也不写推演三表。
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
  | { kind: "volume", volume_id: string }                       // 起点 = 某卷卷末（空卷 = 卷首）
```

**推演可以从副大纲继续**（起点 = 该 draft 的某个生成章），这正是 `kind: "draft"` 存在的原因；下游 draft 提升时要沿这条链把上游一起落地（见 `promote`）。**推演也可以从某一卷的卷末开始**（空卷 = 卷首），这是 `kind: "volume"` 存在的原因；没有卷时先建第 1 卷（`70-deduction.md` §1.1）。起点已失效的推演**照常列出**（历史可回看），只在详情里标破损。

### POST /api/v1/deduction/sessions

```typescript
// Req
{ name: string, anchor: DeductionAnchor }
// Res data
{ session: {...} }
// 400 OUTLINE_NODE_NOT_FOUND —— kind="outline" 时：起点不存在 / 已软删 / 祖先链软删 / 不是章；
//   kind="volume" 时：该卷不存在 / 已软删
// 404 DEDUCTION_DRAFT_NOT_FOUND —— kind="draft" 时：该 draft 不存在
// 400 VALIDATION_ERROR —— kind="draft" 时：chapter_id 不在该 draft 的生成章里；
//   kind="volume" 时：节点不是卷（章/场/root 都不行）
```

`name` 取 shared `MAX_DEDUCTION_NAME_CHARS`；空串 → 400。**起点一旦创建不可改**（改起点等于换一棵树，请新建推演）。**客户端章起点只列属于卷的章**；存量直挂 root 的章可由 API 创建，但提升时必然 `DEDUCTION_ANCHOR_BROKEN`（没有落点卷）。

### GET /api/v1/deduction/sessions/:id

```typescript
// Res data
{
  session: { id, name, anchor, roundCount, createdAt, updatedAt },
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

物理删（连同轮次）。**不让 draft 级联**：draft 与树在创建时即脱钩（`70-deduction.md` §2），删树不影响已存的副大纲；但 draft 的 `anchor` 若指向本树的章（`kind="draft"`），那条 draft 会变成「锚点破损」——读取时如实呈现，提升时报错（见 `DEDUCTION_ANCHOR_BROKEN`）。**卷锚点的 draft 不受影响**（它锚的是卷，不是本树的章）。

### POST /api/v1/deduction/sessions/:id/select

```typescript
// Req：{ round_id: string, candidate_id: string }（须属于本推演；round 必须是**末轮**）
// Res data：{ round: { id, selectedCandidateId } }
// 404 DEDUCTION_SESSION_NOT_FOUND —— 推演不存在
// 400 VALIDATION_ERROR —— 该轮不是末轮（已有下游轮次）/ 轮次不属于本推演 / candidate_id 不属于该轮
```

记录「当前轮选中哪条」——树渲染与「从这里继续 / 存为副大纲」都读它。同一轮的多次选中只保留最后一次。

**只允许改末轮**：非末轮的选中被下游轮次依赖，改它会让下游变成树上不可达的分支（面包屑只走选中路径）。要看历史轮的候选，用工作台面包屑回看（只读，不提供「选这条」）。「丢弃下游后改选」v1 不支持。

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
- `anchor` = **该推演的 `anchor` 原样拷贝**（`70-deduction.md` §5.1）。推演从主大纲起 ⇒ draft 锚主大纲的章或卷；推演从某份副大纲起 ⇒ draft 锚那份副大纲的生成章。**不引入第四种锚点，也不需要推测「上游 draft」是谁**——上游就是推演的起点；卷锚点没有上游 draft。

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
    nodes: [{ id, title, type }],   // 章锚点：只到起点章为止（含）；卷锚点：该卷 + 末章（非空时）
    broken?: boolean                // 锚点解析失败（上游 draft 已删 / 章已 purge / 卷已删）
  }
}
// 404 DEDUCTION_DRAFT_NOT_FOUND
```

`inherited.broken = true` 时 `nodes` 为空数组，`promote` 会拒绝（见下）。**卷锚点的 `inherited` 不展开整卷章清单**（只给卷 + 末章）；完整章表在大纲页，draft 详情不复制。

**卷锚点的 `inherited.kind` = `"outline"`**（卷在主大纲里）；`kind` 仍只有 `"outline" | "draft"` 两个值。客户端判据必须是 `anchor.kind === "draft"` 才是「上游副大纲」，不得用 `=== "outline"` 反推——卷锚点会落空。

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
  promoted: [{ draftId, name, createdNodeIds: string[], volumeId }],  // 落地清单：从链首到本 draft（含上游连带）；alreadyPromoted=true 时仅含 target 一项
  nodes: [...]                                                         // 落地后的节点投影
}
// 400 DEDUCTION_ANCHOR_BROKEN —— 链上任一环锚点解析失败（上游 draft 已删 / 起点章已 purge / 卷已删），
//   或起点章不属于任何卷（存量直挂 root）、所属卷已不存在（v1 不跨卷，必须能确定落点卷）；
//   卷锚点的卷不存在 / 不是卷也走本错误
// 409 OUTLINE_ANCESTOR_DELETED —— 起点章所在卷 / 卷锚点所在卷已软删
```

语义（`70-deduction.md` §5.3 / §5.4）：

1. 沿 `anchor` 向上解析，**未提升的上游 draft 先递归提升**（纯追加）；卷锚点没有上游 draft，链首就是本 draft；
2. 落地 = 章锚点：在起点章之后按序插入本 draft 的生成章；卷锚点：追加到该卷 `children` 末尾（空卷 = 卷首；软删章还原后会排在新章之前）。**章 id 原样写入**，更新父卷排序；
3. **不软删任何既有节点**；
4. **跨存储的顺序不变式（不是事务）**：`outline.json` 只能「整树读 → 内存改 → 原子写」，SQLite 的 `promoted_at` 在另一个存储，**两者没有共同事务**。因此口径是：
   - **一次读树 → 在内存里按「链首 → 链尾」把整条链的生成章一次追加 → 一次原子写**（这是唯一的「全有全无」边界）；
   - **先写树、后置 `promoted_at`**（顺序固定，不可反）；
   - 两步之间的中断是必然存在的窗口 ⇒ **重试靠按章 id 幂等**：树里已存在同 id 的章就跳过、只为缺的部分追加，然后补置 `promoted_at`；**不靠 409 守卫**；
5. **幂等**：`promoted_at` 已非空 → 直接返回 `alreadyPromoted: true` + 上次的落地清单，**本次不写任何东西**（不是 409——同一个动作重复点不该报错，同一个动作的结果必须可重放）；
6. **已提升的 draft 只读**（`PATCH` 拒绝），所以「本 draft 的生成章已在树里」之后不会再变，幂等判据成立。

`volumeId` = 章锚点的起点章所属卷 / 卷锚点的该卷（v1 不跨卷）。**卷锚点的卷在提升前新增了章时，生成的章追加到当时的卷末**（卷末语义）；UI 在卷已非空时提示，不静默。

## 请求 / 响应 schema 说明

- 所有 `params` 字段由 shared 的 zod schema 校验；缺省键 = 不约束（不是空值语义）。
- **错误码**（见 `error-code.md`）：`DEDUCTION_SESSION_NOT_FOUND`（404）、`DEDUCTION_DRAFT_NOT_FOUND`（404）、`DEDUCTION_ANCHOR_BROKEN`（400）、`DEDUCTION_DRAFT_PROMOTED`（400，已提升的 draft 禁止编辑）。
- 章骨架的 `tags` 与大纲节点同 schema（`nodeTagsSchema`：trim / 单值长度 / 条数上限），服务端归一后落库。
- 文本上限常量全部在 shared：`MAX_DEDUCTION_NAME_CHARS` / `MAX_DEDUCTION_LABEL_CHARS` / `MAX_DEDUCTION_FORBIDDEN_CHARS` / `MAX_DEDUCTION_PREMISE_CHARS` / `DEDUCTION_CANDIDATES_PER_ROUND` / `DEDUCTION_CHAPTER_COUNT_MIN` / `DEDUCTION_CHAPTER_COUNT_MAX` / `DEDUCTION_OPENING_CHAPTER_COUNT`（空卷首轮默认章数，客户端默认值）；注入段与列宽的上限不在本模块：`DEDUCTION_NEARBY_CHAPTERS_MAX`（邻近骨架列章数）与 `DEDUCTION_COLUMN_MIN_WIDTH`（三列对照列宽下限）；**候选章摘要不另设常量**，复用大纲节点的 `MAX_NODE_SUMMARY_CHARS`（同值同概念：提升后它就是节点的 `summary`）。散文只引用常量名，不复述数字。
