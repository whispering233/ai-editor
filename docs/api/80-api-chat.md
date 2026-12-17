# AI 对话与提案确认

> POST /chat SSE 流、会话列表/历史、名称解析 + 提案确认/拒绝。公共约定/命名/响应结构见 [api-public.md](./api-public.md)，错误码见 [error-code.md](./error-code.md)；
> 事件语义（谁的循环、谁的重试、取消链路）见 [`../design/30-agent-loop.md`](../design/30-agent-loop.md)；提示词与 AGENTS.md 注入见 [`../design/20-context.md`](../design/20-context.md)。

## AI 对话

### POST /api/v1/chat

发送消息给 AI，通过 SSE 流式返回。

```typescript
// Req
{
  message: string;              // 用户消息
  session_id?: string;          // 会话 ID（pi session id）；不传则新建会话
  branch?: "edit" | "regenerate"; // 编辑重发 / 重新生成（2026-12）：把活动分支回退到**最后一条 user 消息之前**再重跑
                                  //   edit       = 用本次 message 作为新的 user 消息（message 必填，trim 后非空）
                                  //   regenerate = 用该条 user 消息的原文重跑（message 忽略，传空串即可）
                                  //   仅对已有 session_id 有效（缺 session_id → 400 VALIDATION_ERROR）；与 context 互斥（编辑历史消息不重新注入聚焦段）
  branch_from?: string;           // 从旧分支继续（2026-12）：服务端在开流前 `navigateTree(branch_from)` 再 `prompt(message)`
                                  //   必须带 session_id；目标是本会话树里的条目 id（不得指向会话首条 system 条目）
                                  //   未知 / 不属于该会话 / 指向 system → 400 BRANCH_TARGET_MISSING
                                  //   与 branch（edit / regenerate）互斥；与 context.deduction / context.completion 互斥
                                  //   （后两者恒开一次性会话、不续聊）；可与其它 context 同现
                                  //   分支末端有悬空工具调用（末条可见 assistant 的 toolCall 无配对 toolResult）→ 400 BRANCH_TARGET_MISSING
                                  //   末端是已配对 toolResult（停止生成后常见）同样 400；alternatives 带 continuable，客户端据此禁用继续
                                  //   message trim 后为空 → 400 VALIDATION_ERROR
                                  //   预览 / 浏览走 GET /chat/sessions/:id/messages?leaf= 与 GET /chat/sessions/:id/branches
  context?: {
    focus_entity_type?: string;  // 当前聚焦的实体类型（注入本轮上下文）
    focus_entity_id?: string;    // 当前聚焦的实体 ID
    focus_node_id?: string;      // 当前聚焦的大纲节点 ID
    focus_deduction?: boolean;   // true = 注入「推演边界集合」段（2026-09；大纲组页面悬浮「问 AI」触发）：
                                 //   服务端**现读** project.json 的 deduction_nodes 展开（客户端不传 id 数组——避免第二份可漂移的事实源）；
                                 //   无标记 / 标记全部失效 → 该段静默省略（不报错）；注入形状见 ../design/20-context.md §2
    deduction_prep?: boolean;    // true = 注入「开篇筹备」段（2026-12；推演页空态「先和 AI 讨论开篇」触发）：
                                 //   还没有大纲时先讨论故事前提 / 主角欲望 / 前三章走向；不写正文、不急着建大纲；
                                 //   讨论是普通聊天会话（进聊天列表），不是推演轮次；无项目数据依赖；
                                 //   页内常驻焦点（离开推演页 / 出现可见卷或可见章 / 关闭 focus 小条即撤销）
    practice_sample_id?: string; // 练习工作区：触发一次**仿写点评**（2026-10）
                                 //   服务端**现读**样本（不信任客户端传入的任何文本），注入**只给事实**：样本 id + 作家名 + 作品名 + 片段说明；
                                 //   「点评必须走提交工具」这类**指令语义唯一出处 = 练习内核提示词（内置常量，可被该书书级 `prompts.json` 覆盖）**（注入段不复述——否则 = 第二事实源）；
                                 //   范文 / 稿件 / 风格说明**不进 prompt**（由只读工具分页拉取）；样本不存在 → 静默省略该段；
                                 //   设计见 ../design/60-practice.md §8，端点见 120-api-practice.md
    deduction?: {                 // 剧情推演生成（2026-11）：见 140-api-deduction.md「生成」
      session_id: string;         //   服务端按 id 现读展开起点 / 邻近骨架 / 参数（含故事前提）/ 上游链；不注入推演边界，客户端**只发 id 与结构化参数**
      parent_candidate_id?: string;
      replace_round_id?: string;  // 重跑：替换掉的叶子轮（同一事务删旧写新）
      params: unknown;            // DeductionParams（shared schema 校验后作为本轮参数快照落库）
    };
    practice_free_piece_id?: string; // 练习工作区：触发一次**自由练习点评**或**AI 出题**（2026-10）
                                 //   服务端现读该篇注入**只给事实**：篇 id + 作家名 + 题目 + 写作要求（题目空 = 待出题新篇）；
                                 //   风格说明与稿件不进 prompt（工具分页拉取）；篇不存在 → 静默省略该段
    completion?: {                // 章正文行内补全（2026-12）：见 design/90-inline-completion.md
      chapter_id: string;         //   现读该章的计划摘要 / 实际摘要 / 结构字段 / 上一章结尾 / 本章出场实体名录
      before_cursor: string;      //   光标前正文（**全仓唯一接受客户端自由文本的上下文入参**：只进本轮 user 消息、
                                 //   不进 system prompt、不作为项目事实）。**空串合法**（章首 / 刚清空）；
                                 //   上限 = shared `INLINE_SUGGESTION_BEFORE_CHARS`：**客户端截断留尾**，服务端越界即 400（只校验不夹逼，同 AGENTS.md 口径）
    };                            //   工具面恒为空（includeTools: []）；恒开新会话，落 sessions/completion/，不进聊天列表
    annotation_review?: {         // 段落批注审稿（2026-12）：见 design/95-annotations.md
      chapter_id: string;         //   现读该章节点（存在 / 未软删 / type=chapter），注入只给事实的审稿段
    };                            //   普通聊天会话（进列表、可追问）；本轮额外注册 submit_annotations（追问轮不注册）
                                  //   与 branch / branch_from 互斥（它是新的一轮起手，不是重跑旧消息）
  };
}

// 聚焦上下文展开：服务端把 context 逐项展开为结构化文本、拼在本轮消息之前（查询不到/已软删 → 跳过该项，
// 不报错——客户端可能携带过期 focus）；所有聚焦项皆无时不注入，消息原文保持干净。
// **推演筹备（2026-12）**：`deduction_prep` 注入固定说明段（还没有大纲，先讨论故事前提 / 主角欲望 / 前三章走向；
// 不写正文、不急着建大纲）；它不读项目数据，也不会把讨论写成推演轮次。讨论会话照常进聊天列表。
// **练习触发（2026-10）**：`practice_sample_id` / `practice_free_piece_id` 存在时本轮注入**只给事实**（仿写 = 样本 id + 作家名 + 作品名 + 片段说明；自由练习 = 篇 id + 作家名 + 题目 + 写作要求）；
// 「点评必须走提交工具 / 出题必须走提交工具」这类指令语义唯一出处 = 练习内核提示词（内置常量，可被该书 `prompts.json` 覆盖）（注入段不复述）；
// 范文 / 稿件 / 风格说明一律不进 prompt（只读工具分页拉取）。触发消息是**普通用户消息**（透明可回溯，不引入隐藏语义）。
// **行内补全（2026-12）**：`context.completion` 有值 = 本轮不是聊天，而是一次一次性补全（恒开新会话，客户端传的 `session_id` 被忽略）；
// 服务端现读章上下文拼成注入段；**止损分两层、同一把尺子**（shared `isCompletionOverflow` / `trimCompletionText`）：
// 服务端流中越界即 abort（省 token），客户端按同一套规则截断显示与采纳。
// 口径与常量见 design/90-inline-completion.md §2 / §4。
// **批注审稿（2026-12）**：`annotation_review` 有值 = 本轮是「审这一章」——服务端现读章节点并注入
// 事实段（章 id / 章号 / 章名 / 类型目录（4 类 + 中文文案，`general` 不可选） / 「只锚定你确实读到的原句」/ 单轮上限）；正文**不入 prompt**（模型用
// `get_chapter_text` 分页读）；写入只经 `submit_annotations`（直接写批注表，不是提案）。

// **编辑重发 / 重新生成（2026-12）**：两者都是**会话分支**，不是「再发一遍」——服务端把活动分支的叶子回退到
// 最后一条 user 消息的父节点（pi `AgentSession.navigateTree`），随后 `prompt()` 追加新的一轮；旧 user 消息与旧回答
// 成为旁支，**会话文件不重写、旧条目不删除**（pi 树 append-only）。视图侧由客户端截断到新起点；分支浏览与从旧分支继续见
// `branch_from` / `GET /chat/sessions/:id/branches`，旧分支不进入活动分支的历史投影。
// 分支在开流**之前**完成 ⇒ 目标不存在是普通 JSON 400，不是 SSE 帧；开流后 prompt 失败仍是 `agent_end`
//（此时叶子已回退、客户端已截断，两侧一致）。
// 对话历史持久化：本会话的消息写入项目目录 sessions/（格式 = pi session v3，见 docs/db/40-db-files.md）；
// **文件在首条用户消息落盘**（pi 1.0.4 起；此前为首条 assistant 消息）⇒ 开窗未发消息不产文件；
// 服务重启后携带同一 session_id 即可继续上次对话。

// Res: 404 SESSION_NOT_FOUND —— session_id 已给出但磁盘上不存在（客户端应改为新会话重试）
// Res: 409 CHAT_BUSY —— 当前项目已有在途 chat 流（行内补全流不占这个名额，见下文「并发约束」）
// Res: 400 BRANCH_TARGET_MISSING —— 指定了 branch 但活动分支没有 user 消息可回退（空会话 / 只有系统消息）；
//   branch_from / leaf 指向不存在 / 不属于该会话 / 会话首条 system 条目；或 branch_from 的末端有悬空工具调用
//   （末条可见 assistant 的 toolCall 无配对 toolResult）
// Res: 400 VALIDATION_ERROR —— branch 与 context 同时给出、branch 与 branch_from 同时给出、
//   branch_from 与 context.deduction / context.completion / context.annotation_review 同时给出、
//   annotation_review 与 context.deduction / context.completion 同时给出、branch / branch_from 缺 session_id，
//   或 branch="edit" 的 message 为空
// Res: 500 INTERNAL_ERROR —— 分支执行失败（pi 会话树拒绝：在途 / 压缩中 / 目标条目消失）。目标由服务端自己从活动分支取，
//   正常路径不会出现；客户端按普通失败提示（不是 SSE 帧）
// Res: 404 OUTLINE_NODE_NOT_FOUND —— context.annotation_review.chapter_id 指向的章不存在或已软删
// Res: 400 VALIDATION_ERROR（同上清单）—— context.annotation_review.chapter_id 指向的不是章（卷 / 场）
// Res: 400 LLM_API_KEY_MISSING —— 当前模型所属 provider 未配置凭据
// Res: 409 NO_PROJECT_OPEN —— 无当前项目

// Res: SSE stream（text/event-stream）
// 帧格式统一为 `event: <type>` + `data: <json>`。事件集 = pi AgentSessionEvent 的**轻量投影**
// （服务端剥离 `partial` 大对象并丢弃内部状态事件；具体见下表）。
```

**SSE 事件集**（服务端→客户端）：

| event | data（关键字段） | 说明 |
| :--- | :--- | :--- |
| `session` | `{ session_id }` | **服务端合成**：本流所属会话（新建或续聊），客户端据此持久化「当前会话」；分支元数据不随帧下发，分支动作结束后由客户端拉 `GET /branches` |
| `ping` | `{}` | 心跳（按 `DEFAULT_HEARTBEAT_MS` 的随机区间）：探活 + 断开检测 |
| `agent_start` | `{}` | 本轮开始 |
| `turn_start` | `{}` | 一次模型请求（含其触发的整批工具执行）开始 |
| `message_start` / `message_end` | `{ message: {...}, speed? }` | 消息生命周期（user / assistant / tool 三类均发）；`speed` **仅 assistant 的 `message_end`** 且可用时下发（见 §会话用量字段） |
| `message_update` | `{ assistantMessageEvent: {...} }` | assistant 流式增量：`text_delta` / `thinking_delta` / `toolcall_delta` 等（**已剥离 `partial` 全文对象**；`toolcall_*` 附带 `id` / `toolName` 便于前端提前渲染）。`thinking_end` 的 `content` 降为 `THINKING_PREVIEW_MAX_CHARS` 字预览并附 `contentLength`（全文走按需端点，客户端已从 `thinking_delta` 拿到增量） |
| `tool_execution_start` | `{ toolCallId, toolName, args }` | 工具开始执行 |
| `tool_execution_update` | `{ toolCallId, toolName, partialResult }` | 工具流式进度（可选） |
| `tool_execution_end` | `{ toolCallId, toolName, result: { content, details? }, isError }` | 工具结束；**AUTO 工具的 `details` 不下发**（与 `content` 重复且可能极大）；**PROPOSAL 工具的 `details` 携带提案载荷**（见 §提案确认）；**例外：练习提交工具（两类点评 + 出题）、剧情推演提交工具（`submit_deduction_round`）与批注提交工具（`submit_annotations`）的 `details` 随帧下发**（写库结果，前端据此即时刷新点评卡 / 题目 / 本轮三条候选 / 本章批注徽标与抽屉——清单唯一出处 = shared `TOOL_DETAILS_TO_CLIENT`，不是「全放行」） |
| `turn_end` | `{ toolResults: [...], contextUsage?: { percent, tokens, contextWindow }, usage? }` | 轮次结束（= 一次模型请求 + 其工具执行全部完成）；`contextUsage` 供占用段、`usage` 供状态栏账目（见 §会话用量字段 + `../design/20-context.md` §2） |
| `compaction_start` / `compaction_end` | `{ reason }` / `{ reason, result?, aborted, willRetry, errorMessage? }` | 上下文自动压缩状态（可展示提示） |
| `auto_retry_start` / `auto_retry_end` | `{ attempt, maxAttempts, delayMs, errorMessage }` / `{ success, attempt, finalError? }` | 自动重试状态（可展示提示） |
| `agent_end` | `{ contextUsage?: {...}, usage?, stopReason?, errorMessage? }` | 本轮最终事件；错误/中止时带 `stopReason`（`error` / `aborted`）与 `errorMessage` |

> 实现：事件投影的**唯一实现 = agent 包 `runtime/events.ts`**（帧集与字段只在那里定义）；`routes/chat.ts` 只做「取帧 → 写帧」与日志，不得自行拼帧或改写帧名。

### 会话用量字段（`usage` / `speed`）

> 实现：客户端 store 把 `tool_execution_end` 帧的 `result.details` 存为 `lastToolDetails`（提案载荷 ∪ shared `TOOL_DETAILS_TO_CLIENT`），唯一消费方 = 练习页点评卡 / 题目与推演候选的刷新信号。

`turn_end` / `agent_end` 帧与 `GET /chat/sessions/:id/messages` 响应**共用同一形状**（服务端唯一实现点 = agent 包 `sessionUsage()`；口径 = pi `AgentSession.getSessionStats()`：assistant 消息 + `toolResult.usage` + `compaction` / `branch_summary` 的 usage + 独立 `usage` 条目（cache warming）四类累计）。

`usage`：

| 字段 | 是否必选 | 数据类型 | 取值范围 | 备注 |
| :--- | :--- | :--- | :--- | :--- |
| input | 是 | number | ≥ 0 | 非缓存输入 token 累计 |
| output | 是 | number | ≥ 0 | 输出 token 累计（含思考 token） |
| cacheRead | 是 | number | ≥ 0 | 缓存读 token 累计 |
| cacheWrite | 是 | number | ≥ 0 | 缓存写 token 累计（部分 provider 不上报 ⇒ 恒 0） |
| total | 是 | number | ≥ 0 | `input + output + cacheRead + cacheWrite` |
| cost | 是 | number | ≥ 0 | 美元；pi 按模型目录价格累加，**模型无价格配置时恒 0** |
| cacheHitRate | 否 | number | 0..1 | 命中率 = `cacheRead / (input + cacheRead + cacheWrite)`；**分母为 0 时省略该键**；服务端预算（客户端不复算分母口径） |
| subscription | 是 | boolean | | true = 末条 assistant 消息的 provider 属**订阅制凭据** ⇒ `cost` 仅估算，UI 须标明。判定 = pi `ModelRuntime.isUsingSubscription()`（= OAuth 且该家 `auth.oauth.isSubscription`）**或** API-key 认证的订阅家（`kimi-coding`——pi 的该方法要求 OAuth 而判不出它，pi footer 同样靠字面量兜）——**不得用 `isUsingOAuth`**：openrouter / radius 有 OAuth 但按量计费，会被误标 |

`speed`（**仅 assistant 的 `message_end`**；历史接口不带——时序不落盘，无法重建）：

| 字段 | 是否必选 | 数据类型 | 取值范围 | 备注 |
| :--- | :--- | :--- | :--- | :--- |
| outputTokens | 是 | number | > 0 | 该条 assistant 消息的 `usage.output` |
| ms | 是 | number | ≥ 最小时长常量 | **首个增量 → `message_end`**（解码期，不含首字延迟） |
| tps | 是 | number | > 0 | `outputTokens / (ms / 1000)` |

**`speed` 不下发的情形**（服务端守卫，四项）：无增量到达（非流式回退）/ `output <= 0` / 生成时长小于最小时长常量 / `stopReason` 为 `error` · `aborted`。

**`contextUsage` 的 `tokens` / `percent` 允许 `null`**（pi 语义：压缩后到下一次模型响应之间占用未知）——该帧照发不丢，客户端按「未知」渲染（占用段显示 `? · 窗口`），**不得因未知而整段静默消失**；`contextWindow` 为正整数时必给。

**估算 vs 实测（2026-12）**：`contextUsage` 多一个可选 `estimated: true`——**仅历史会话**置位（服务端用 pi-ai 的 `estimateContextTokens` 对磁盘重放后的上下文估算），实时帧不带该键 = provider 上报的实测值。两者同形、但**不得混用展示**（见 `../ui/DESIGN-layout-components.md` `session-status-bar`）：估算值前缀 `~` 且 tooltip 写「估算，非 provider 上报」。

**过滤约定**（服务端唯一实现点）：

- 所有 `partial` 字段剥离（含完整消息大对象），只转发增量与元数据——否则单帧可达数百 KB。
- 不转发事件表之外的内部状态事件：`entry_appended` / `queue_update` / `session_info_changed` / `thinking_level_changed` / `agent_settled` / `summarization_retry_*` / `bash_execution_update`（UI 无消费方）。
- AUTO 工具的 `result.details` 不下发（内容与 `content` 重复、可能达数百 KB）；仅 PROPOSAL 工具的 `details`（提案载荷）与 shared `TOOL_DETAILS_TO_CLIENT` 列出的工具（练习提交工具 = 两类点评 + 出题；写库结果，前端据此即时刷新卡片 / 题目）随帧下发——其它 AUTO 工具仍不下发，**不得放宽成「全放行」**。

**客户端解析约束**：本端点返回 POST + SSE，浏览器原生 `EventSource` 只支持 GET，客户端必须用 `fetch` + `ReadableStream` 自写 SSE 解析（client），并处理：跨 chunk 的 `data:` 行拼接、注释行（`:` 开头）跳过、多行 data 合并。

**取消语义**：SSE 断开（浏览器刷新/断网）即触发全链路取消——服务端 `AgentSession.abort()` 终止在途模型请求、工具执行与重试退避；未确认提案按会话作废。断开检测三路并用：`stream.onAbort` + `c.req.raw` 的 close/error 监听 + 心跳写失败。客户端重连后提示「上次会话已取消」，并建议 60s 无事件即自行判定断连。

**用户主动停止（2026-11）走同一条链路**：客户端 abort 请求 ⇒ 上面的断开检测，因此服务端**不会再下发 `agent_end` 帧**（流已关）。收尾由客户端本地完成（复位流式态、清空运行态工具表与未确认提案、保留已生成正文，见 `../ui/DESIGN-layout-components.md` `chat-stop`）。服务端在流收尾的 `finally` 里 `store.clear()` 并注销在途登记 ⇒ **停止后立刻重发可能收到 409 `CHAT_BUSY`**（同项目单在途流，与下面「并发约束」同一个错误码）。

**并发约束**：锁分两层——

- **同一时刻只允许一个在途 `chat` 流**（前端保证；服务端对同项目已有在途 chat 流返回 409 `CHAT_BUSY`）。
- **行内补全（`context.completion`）不占这个名额**：写作与问答并行是常态（2026-12）。但补全流仍登记在「全部在途流」里——保存提示词 / 应用配置的守卫与运行时释放都要看得见它（否则会把正在跑的补全运行时拆掉）。两层判据的唯一实现 = `chat-runtime.ts` 的在途登记（带 `kind`）。
- **运行时池同理按用途分槽（不可退回单槽）**：一个会话用途一个 `ProjectRuntime` 槽（chat / deduction / completion），复用键 =（项目根, 会话文件），**会话文件为空时不复用** ⇒ 推演这类「每轮一个一次性会话」的用途必然新建；槽数上限 = 会话用途数，不随会话数量增长。单槽会让新建任何一路把另一路的在途流掐掉（详见 `../design/90-inline-completion.md` §7）。**未确认提案仓只在整池释放时作废**（项目切换 / 关闭 / 显式改配置），槽淘汰不动它——否则「开一次补全就清空聊天里未确认的提案」会在自动模式下变成常态。
- **设置守卫的体验代价**：自动模式下补全流来得频繁，调提示词时会偶发 409「有进行中的请求」。这是**安全侧**的有意选择（不能让 `disposeProjectRuntime` 拆掉在跑的流）；先重试即可。

### GET /api/v1/chat/sessions

获取会话列表（「继续上次对话」入口）。

```typescript
// Res: 200
{
  sessions: {
    id: string;              // 会话 ID（pi session id）
    name?: string;           // 会话显示名（pi session_info 条目）
    lastMessage: string;     // 最后一条**非工具**可见文本摘要（截断）——工具结果不算「可见文本」：
                             //   以工具调用收尾的轮次若把工具 JSON 当摘要，会话标题会变成 `{"author_id":…}`
    messageCount: number;    // 可见消息数（user/assistant/tool 投影条目数；不含 pi 写入的首条 system 消息条目）
    createdAt: string;       // ISO 8601（会话 header 时间戳）
    updatedAt: string;       // 最后活动时间
  }[];
}
// 按 updatedAt 倒序；仅当前项目的 sessions/ 目录；旧格式（v1）文件自动被 pi 的发现逻辑跳过
```

### GET /api/v1/chat/sessions/:id/messages

获取指定会话的消息历史（供 UI 恢复聊天记录）。

```typescript
// Path
id: string;                  // 会话 ID（不透明值；服务端经磁盘发现 + header id 映射解析，禁止拼接路径）

// Query
leaf?: string;               // 可选（2026-12）：按该条目为叶子投影历史（只读预览旁支）；缺省 = 活动分支。
                             // 未知 / 不属于该会话 / 指向会话首条 system 条目 → 400 BRANCH_TARGET_MISSING

// Res: 200
{
  sessionId: string;
  messages: {
    id: string;                 // 消息条目 id
    role: "user" | "assistant" | "tool";
    content?: string | null;    // 可见文本（thinking 不在此字段）
    thinking?: {                // assistant 消息的思维链投影（仅预览 + 标记，全文走独立端点）
      preview: string;          // 前 `THINKING_PREVIEW_MAX_CHARS` 字符预览
      deferred: true;
      blockIndex: number;       // 取全文时的块下标
      length: number;           // 原文字符数（前端展示「已折叠」提示）
    }[];
    toolCalls?: {               // assistant 消息的工具调用数组（元素 = 服务端投影形状 `{ id, name, arguments }`，
      id: string;               // 与 SSE `message_end` 帧**同一份**投影：pi 原生 toolCall 块 `{type:"toolCall",id,name,arguments}` 只去掉 `type`；
      name: string;             // `arguments` 已是对象，**不是** LLM wire 的 JSON 串（客户端渲染走同一归一入口）
      arguments: unknown;
    }[];
    toolCallId?: string | null; // tool 消息关联的调用 id
    createdAt: string;
  }[];
  usage: { ... };              // 会话累计用量（形状见 §会话用量字段；与帧侧同一实现）
  leafId: string | null;       // 本次投影的叶子条目 id（缺省 = 活动 leaf）
  activeLeafId: string | null; // 会话文件当前的活动 leaf（预览时用于判断是否已回到活动分支）
  branchPoints: {              // 分支点（只列本次投影路径上有其它提问版本的 user 消息；无旁支 = []）
                               // 顺序 = 本次投影路径顺序（旧 → 新）
                               // 客户端只在编辑重发 / 重新生成后对最后一条做乐观 user id 对齐；
                               // branch_from 的新消息通常不是 branchPoint（旧分支末端的子节点）；
                               // 例外 = 末端为未回答 user 提问时，最后一条 branchPoint 的 alternatives 含目标 leafId 才对齐
    messageId: string;         // 活动路径上的 user 消息条目 id
    alternatives: {
      leafId: string;          // 该旁支末端条目 id（= 该子树文件中最后追加的子节点一路到底；传给 GET messages?leaf= 或 POST chat.branch_from）
      questionPreview: string; // 该旁支 user 提问的首行（截断）
      answerPreview: string;   // 该旁支最后一个可见回答的预览（截断；没有回答 → 空串）
      createdAt: string;       // 该旁支 user 消息的 ISO 时间
      continuable: boolean;    // 该旁支末端是否可继续（false = 末端是 system / tool 或路径有悬空工具调用；
                               //   预览仍允许，branch_from 会被 400 BRANCH_TARGET_MISSING 拒）
    }[];
  }[];
}
// **缺省只返回活动分支**（`SessionManager.getBranch()`：从当前叶子上溯，**不做 compaction 裁剪**——压缩前的消息仍留在历史里），
// 不是整份文件 —— 编辑重发 / 重新生成留下的旁支（旧 user 消息 + 旧回答）不出现；顺序 = 分支上的时间升序。
// `?leaf=` 时返回该叶子的分支（只读预览），**不改变活动 leaf**；预览响应的 `contextUsage` 省略（占用百分比是活动上下文指标），
// `usage` 仍按全文件累计。`branchPoints` 只按 user 消息聚合：一条提问的其它版本 / 其它回答都表现为 sibling user 消息的子树；
// alternatives 不含当前版本。预览只用于识别分支，不作为事实源。
// 会话列表的 `messageCount` / `lastMessage` 同口径（见 `docs/design/30-agent-loop.md` §4）；预览不改变它们。
// 仅当前项目的会话；未知 id → 404 SESSION_NOT_FOUND
// 历史回看不带 speed（时序不落盘，无法重建）；`contextUsage` **带窗口 + 估算占用**（`estimated: true`，
// 服务端用 pi-ai `estimateContextTokens` 对重放后的上下文估算；估算不出时 `tokens`/`percent` 为 null），**无模型时省略该键**（见 ../design/20-context.md §2.1）
```

### GET /api/v1/chat/sessions/:id/branches

只读返回会话的分支元数据（2026-12）：不返回消息、不返回 usage；用于编辑重发 / 重新生成 / `branch_from` 结束后的轻量刷新。

```typescript
// Query
leaf?: string;               // 可选；缺省 = 活动分支；未知 / 不属于该会话 / 指向会话首条 system 条目 → 400 BRANCH_TARGET_MISSING

// Res: 200
{
  leafId: string | null;       // 本次计算的叶子（缺省 = 活动 leaf）
  activeLeafId: string | null; // 会话文件当前的活动 leaf
  branchPoints: {              // 与 GET /messages 同形（见上节）
    messageId: string;
    alternatives: {
      leafId: string;
      questionPreview: string;
      answerPreview: string;
      createdAt: string;
      continuable: boolean;    // 与 GET /messages 同源（见上节）
    }[];
  }[];
}

// Res: 404 SESSION_NOT_FOUND
// Res: 400 BRANCH_TARGET_MISSING
```

**语义**：只读、无副作用；计算与 `GET /messages` 共用同一实现。客户端只在可能产生新旁支的轮次（`branch` / `branch_from`）结束（`agent_end`）或停止生成（`stopStreaming`）后拉一次；普通问答不拉。

### GET /api/v1/chat/sessions/:id/messages/:messageId/thinking

按需读取某条 assistant 消息的思维链全文（列表接口只回预览，避免整包下发大 JSON）。

```typescript
// Query
blockIndex: number;           // 必填，非负整数；缺失/非法 → 400 VALIDATION_ERROR；越界/非 thinking 块 → 404 THINKING_NOT_FOUND

// Res: 200
{ thinking: string }
```

### DELETE /api/v1/chat/sessions/:id

物理删除一个会话（无回收站、不可恢复；前端需二次确认）。

```typescript
// Path
id: string;                  // 会话 ID

// Res: 200
{ deleted: true }

// Res: 404 SESSION_NOT_FOUND —— 会话不存在（含 id 未知/旧格式文件）
// Res: 409 SESSION_BUSY —— 该会话有在途 SSE 流
```

### POST /api/v1/names/resolve

批量名称解析（工具调用展示人类可读化）。把工具参数中的 id 解析为人类可读名称，供前端渲染摘要行（不暴露裸 id）。**解析收敛服务端单点**——按 id 前缀分流查库，不依赖调用方预知类型。

```typescript
// Req
{
  ids: string[];   // 待解析 id 列表（去重、上限 50；非法形状 400 VALIDATION_ERROR）
}

// Res: 200
{
  names: Record<string, { label: string; name: string } | null>;
  // label = 类型中文（人物/设定/地点/伏笔/卷/章/场景/参考资料/时间点…），name = 实体名/节点标题
  // 不存在 / 已软删 / 未知前缀 / 运行时对象（prop_/call_）→ null（前端省略该字段或回退）
}
```

**前缀分流**：`char-`/`set-`/`loc-`/`hook-` → entities 表；`ev-` → 事件（label = 事件）；`tp-` → 时间点；`ref-` → 参考资料（label = 参考资料，name = 标题）；`vol-`/`ch-`/`sc-` → outline.json 节点；`rel-` → 关系（**无名称语义 → null**）；其余（含 `proj-`、`prop_`、会话 id、toolCallId）→ null。响应 key 集合 = 请求 ids 去重后的全集（每个 id 必有条目，未命中 = null）。

---

## 提案确认

提案**仅存服务端内存**（TTL = `PROPOSAL_TTL_MS` + 条数上限），随 `tool_execution_end` 帧的 `result.details` 到达前端：`details = { proposal_id, type, preview }`（`propose_*` 工具产出）；`preview` **恒含 `summary`**（一句话摘要），结构化预览字段平铺其上。生命周期与校验规则见 [`../design/30-agent-loop.md`](../design/30-agent-loop.md) §2。确认/拒绝后 live 提案从内存移除；历史回看由客户端从会话 `toolCalls` 重建只读卡，不是服务端接口。

### POST /api/v1/proposal/:proposalId/confirm

用户确认提案。

```typescript
// Path
proposalId: string;

// Res: 200
{
  confirmed: true;
  result: unknown;              // 执行结果（如新创建的 entity id）
}

// Res: 409 PROPOSAL_STALE —— 确认时快照校验失败（引用对象已变更/不存在）
// Res: 404 PROPOSAL_NOT_FOUND —— proposal_id 不存在（已过期清除/SSE 断开作废）
// Res: 409 PROPOSAL_PROJECT_MISMATCH —— 提案所属项目 ≠ 当前项目（防御性校验）
```

### POST /api/v1/proposal/:proposalId/reject

用户拒绝提案。

```typescript
// Path
proposalId: string;

// Res: 200
{ rejected: true }
```

---
