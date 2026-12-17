# Agent 循环与提案详细设计

> **本文档职责**：回答「对话链路怎么跑、失败与压缩归谁管、写操作怎么防脏写入、断连怎么取消」——循环内核、提案生命周期、SSE 取消/心跳、会话重建的约束与理由。
> 事件契约见 `docs/api/80-api-chat.md`；工具契约见 `docs/api/tool-calling.md`；提示词与预算见 `20-context.md`；会话文件格式见 `docs/db/40-db-files.md`。

## 1. 循环内核（pi `AgentSession`）

对话循环不是本仓实现：一次 `POST /chat` = 一次 `AgentSession.prompt()`，循环语义（turn、工具派发、重试、压缩、取消）全部由 pi 接管。

| 语义 | 契约 |
| :--- | :--- |
| turn 口径 | 一次模型请求 + 其触发的整批工具执行（与旧「轮次」一致；一批多个工具调用同属一轮） |
| 工具派发 | 默认并行执行，per-tool 可用 `executionMode: "sequential"` 覆盖；结果按 assistant 消息源顺序回填 |
| 参数校验 | 每批**先全部校验再执行**（pi `validateToolArguments`，TypeBox schema）；失败 → error tool result 喂回自纠，不终止循环 |
| 工具失败 | `execute` 抛错 = 失败（pi 转结构化错误喂回）；工具**不得把失败编码进正常 content** |
| 截断不执行工具 | `stopReason === "length"` 时该消息内全部 tool call 一律不执行、以错误喂回（pi 原生：args 可能「解析通过但不完整」） |
| 循环终止 | 模型自然停止（无 tool call）或工具返回 `terminate`；**无轮次上限**——本地单人工具，失控靠用户 `abort()`/steering 干预 |
| steering / follow-up | pi 队列：运行中投递指令（steering）或排队后续消息（follow-up） |
| 失败重试 | pi auto-retry：指数退避（`maxRetries`、`baseDelayMs`）、`provider.timeoutMs` 单请求超时；**abort 永不重试**；重试耗尽 → 本轮以 error 状态结束（`agent_end`），用户可见 |
| 上下文压缩 | pi auto-compaction（阈值 + 溢出两种触发，真实 usage 基准）；压缩摘要作为 entry 落会话文件，恢复时按摘要 + 保留起点重建（见 `20-context.md` §2） |
| 单条工具结果截断 | 超常量上限 → 截断 + 结构化提示（模型必须感知数据不完整），属降级不属错误 |

**为什么不自建轮次上限/单轮超时**：压缩、重试、取消都是 pi 的职责；再加一层本地计时器只会与服务端心跳、pi 自身超时互相打架（重试与轮次互相消耗）。失控由用户显式 `abort()`/steering 干预。

## 2. 提案生命周期 —— live 仅内存

> 实现：`references` 的快照粒度——实体 / 关系用自身 `updated_at`，大纲节点用**节点级** `updated_at`；大纲**父容器**只做存在性校验（`check: "exists"`）——父节点版本戳含 `children` 变更，按版本比对会误伤同父下的兄弟提案。运行时 id 前缀与 TTL / 条数上限单源 = agent `runtime/proposals.ts`。

提案（AI 写操作的确认对象）**仅存服务端内存**，随 SSE 事件推送，不落盘：

- **来源**：`propose_*` 工具返回的 `details`（`{ proposal_id, type, preview }`）；事件流里提案随该工具的 `tool_execution_end` 帧到达前端（不再有独立 `proposal` 事件）。
- **TTL = `PROPOSAL_TTL_MS` + 条数上限**，超期/超限自动清除；live 提案无跨会话恢复（提案是瞬态交互对象；历史回看见下条）。
- **历史回看（2026-11）**：已确认/拒绝/过期的提案不落盘；客户端从当前会话消息的 `toolCalls`（`propose_*`）重建**只读历史卡**——只有类型与参数摘要，无状态、无操作、不做名称解析。不新增表/API；live 组卡按 `toolCallId` 去重，避免与历史卡重复。
- **确认时服务端重新校验**：引用对象仍存在且未软删；常规引用还要求快照一致——实体/关系/Delta 用自身 `updated_at`，大纲节点用节点级 `updated_at`。**大纲父容器引用只校验存在**（`propose_outline_node` 的父节点、`propose_move_node` 的目标父节点）：父节点版本戳包含 children 变更，而成批新增/移入本身就会推进它，按版本比对会把同父下第二个合法提案误判为过期。**大纲节点的文本提案（`propose_update_outline_node`）用节点级 `updated_at`**：`move` 只推进父节点版本戳，故移动不会误杀文本提案（位置与文本正交，有意口径）。校验失败返回 409 `PROPOSAL_STALE`；`proposal_id` 不存在返回 404 `PROPOSAL_NOT_FOUND`。
- **提案绑定项目**：confirm/reject 校验与当前项目一致，不匹配返回 409 `PROPOSAL_PROJECT_MISMATCH`；切换项目时清空全部内存提案并强制结束在途 SSE/agent 循环。
- **确认后执行**：写操作按风险分级（自动/提案确认），确认由 Executor 执行底层写；写序固定「**先 DB 后 JSON**」（跨存储无原子性，启动一致性校验兜底补标，见 §4）。
- **客户端自动确认（YOLO，2026-11）**：用户可在输入区开启「自动确认」；客户端在本轮**正常结束**（`agent_end` 且无 `stopReason`）后，对全部 pending 提案逐条调用同一 confirm 端点（串行、失败继续、汇总一次）。服务端语义不变：仍做快照校验、一次性消费与项目绑定校验；错误/中止不自动确认。

**为什么**：提案是毫秒级交互对象，落盘与恢复收益为零；「存在性 + `updated_at` 快照比对」双重校验防脏写入（父容器引用只校验存在性，避免同父子节点变更误伤兄弟提案）；TTL/上限防内存无界增长。确认语义是「笔在用户手里」产品叙事的实现载体。

## 3. SSE 断开全链路取消

浏览器刷新/断网导致 SSE 断开时，服务端通过 AbortController 全链路取消：`AgentSession.abort()` 终止在途模型请求、工具执行与重试退避。

- **三路断开检测**：流 `onAbort` 回调 + 请求 close/error 监听 + 心跳写失败，任一触发即取消。
- **心跳**：按 `DEFAULT_HEARTBEAT_MS` 的随机区间发一次 `ping` 事件（空 payload）。
- **未确认提案作废**：SSE 取消或项目切换时按会话全量作废；客户端重连后提示「上次会话已取消」。
- **已知限制**：心跳对 **TCP 半开连接**（客户端断电而非正常关闭）无法即时感知（写进内核缓冲不失败，感知延迟回到 TCP 重传超时，分钟级）；**客户端需自身超时兜底**（如 60s 无任何事件即提示连接断开）。

**为什么**：@hono/node-server 只能靠写失败感知客户端断开；agent 等待模型响应期间可长达一分钟以上无写操作，无心跳则取消延迟不可接受。

## 4. 会话重建与一致性

- **重建**：续聊由 pi `SessionManager` 载入会话文件（首条 system 消息 entry = 提示词与工具声明快照、压缩 entry、model/thinking 变更 entry）重建上下文；坏行跳过、不猜不修，读到的前缀即有效历史。
- **会话归属**：会话文件在项目目录 `sessions/` 内，归属由目录表达，不依赖 data.db（改名/移动目录天然携带；但它是**纯本地目录**——不进备份/导出/云端，不跨机器搬运）。
- **历史读取缺省 = 活动分支**（`?leaf=` 只读预览旁支见 §6）：`GET /chat/sessions/:id/messages` 与列表的 `messageCount` / `lastMessage` 一律按**活动分支**投影（`SessionManager.getBranch()`：当前叶子上溯，**不做 compaction 裁剪**——压缩前的消息仍留在历史里），**不是**整份文件条目；否则编辑重发 / 重新生成留下的旁支会在刷新、切走再切回后「复活」。pi 重新打开会话文件时叶子 = 文件末条 = 最新分支的尾，故重载天然落在新分支上。`sessionUsage` 仍按**全文件**累计（成本是真实计费，不随分支消失）。
- **启动一致性校验**：打开项目时比对 outline.json 节点软删标记与 data.db 中 relation/delta 软删状态，**以大纲节点软删为准**补标 DB 侧缺失的 `deleted_at`（单向不变式：节点软删 ⇒ 关联记录必软删）并写日志；反向推断受实体侧级联干扰不可靠，不在补标范围。

**为什么**：两存储无法事务性回滚，故不承诺回滚，改为固定写序 + 一致性校验兜底。

## 5. 编辑重发与重新生成（2026-12）

- **语义**：只作用于活动分支**最后一条 user 消息**——`edit` 用新文本替换它，`regenerate` 用它的原文重跑；两者都从该条**之前**重新开始，旧 user 消息与旧回答成为旁支。UI 入口见 `docs/ui/DESIGN-layout-components.md` `chat-message-actions`。
- **机制唯一实现**：pi `AgentSession.navigateTree(最后一条 user entry id)`（叶子 → 其父节点，user 消息「放回编辑器」）+ `prompt(edit ? 新文本 : 原文本)`。**禁止**物理截断 / 重写会话 JSONL（树是 append-only，旧分支要留档）；**禁止**用客户端消息 id 定位——流式期的消息是 `local-*` 临时 id，唯一可靠的目标由服务端从活动分支自己取。
- **「叶子已是目标」的 no-op 不能忽略**：上一轮在 assistant 落盘前中止时，叶子就是最后一条 user entry，`navigateTree` 早退既不移动叶子也不给 `editorText`，直接 `prompt` 会把新 user 消息挂成旧 user 消息的**子节点**（同一问题在活动分支出现两次）。实现必须先判 `getLeafId() === 目标 id`：改以其**父节点**为分支点（父为 null → `resetLeaf()`），原文从 `getEntry(目标)` 读。
- **compaction 代价（有意接受）**：若最新 compaction 是目标 user 消息**之后**追加的（该轮结束后压缩），回退会把这条 compaction 移出活动分支，重跑的上下文回到压缩前规模、必要时下一轮再压缩一次。不为此重建 compaction（摘要的 `firstKeptEntryId` 指向旧分支条目，重建会制造第二份可漂移的摘要）。
- **时机**：分支在开流前完成（失败 = 普通 JSON 400 / 404，不是 SSE 帧）；复用 `CHAT_BUSY` 单项目单流守卫。开流后 `prompt` 失败仍是 `agent_end` error：叶子已回退、客户端已截断，两侧一致，不回滚。
- **客户端截断**：`edit` 从最后一条 user 起截断、`regenerate` 从最后一条 assistant 起截断（user 气泡保留），随后按普通发送流程起流；发送前存快照，**HTTP 错误**（400 / 404 / 409）回滚快照并报错，`agent_end` error 不回滚。
- **聚焦段**：焦点注入是拼在 user 消息文本里的（`## 当前聚焦`），随原文存在会话里——`regenerate` 原样重跑（不重复注入）；`edit` 的服务端文本 = 编辑框全文（含聚焦段时原样保留）；`branch` 与 `context` 互斥，禁止对历史消息追加新的聚焦。
- **不做的**：分支摘要（pi `branchWithSummary`）不做；分支浏览 / 从旧分支继续见 §6。

## 6. 分支浏览与从旧分支继续（2026-12）

- **语义**：会话文件是 pi 的 append-only 树。编辑重发 / 重新生成 / 从旧分支继续，都会在某个父节点下新增一条 user 消息，旧 user 消息 + 旧回答整段成为旁支。**浏览是只读的；切换发生在发送时**——`POST /chat` 带 `branch_from` 时，服务端先 `navigateTree(branch_from)` 再 `prompt()`；新 user 消息落盘后，该分支才成为活动分支。
- **为什么不「点一下就切」**：`SessionManager.branch()` 只改内存里的 leaf 指针；重新打开会话文件时 leaf = 文件末条。要让「点一下」跨重载保持，必须追加一条不可见标记（新增文件约定）或物理改写 JSONL（禁止）。因此预览是客户端状态，活动分支只在新消息落盘时改变；重载后仍落在最后一条分支。
- **分支单位与入口**：分支单位 = 一条 user 提问及其回答子树。入口固定在 **user 气泡**（`旁支 N`，N = 其它提问版本数，不含当前）；不挂 assistant 气泡——本项目 regenerate 也会生成新 user 消息，assistant 兄弟不是稳定形态。弹层按时间升序列其它提问版本：提问首行 + 该版本最后一个可见回答的预览 + 时间。
- **数据面**：服务端从 `entries + byId + children` 计算 `branchPoints`（只按 user 消息 id 给出其它提问版本；每条旁支的 `leafId` = 该子树**文件中最后追加的子节点**一路走到末端，另给提问 / 末条回答预览）。`branchPoints` 顺序 = 活动路径顺序（旧 → 新）；客户端只对**最后一条** branchPoint 做乐观 user id 对齐。投影是纯函数，不为预览再读一次磁盘。`leafId` 未知 / 不属于该会话 / 指向会话首条 system 条目 → 400 `BRANCH_TARGET_MISSING`。
- **客户端身份对齐**：发送时的 user 气泡是 `local-*` 临时 id。**编辑重发 / 重新生成**后，新 user 消息是旧消息的兄弟 ⇒ 最后一条 branchPoint 就是当前气泡，客户端把它的 `messageId` 换成乐观气泡的 id（只对当前轮那一条）。**`branch_from` 的新消息挂在旧分支末端的子节点下，通常没有兄弟、不是 branchPoint**；例外 = 末端是未回答的 user 提问（`navigateTree` 回到其父节点，新消息仍成兄弟），此时仅当最后一条 branchPoint 的 `alternatives` 含目标叶子（`leafId` 相等）才对齐——说明新 user 消息确实是该旁支的兄弟。替换只影响展示身份，不改会话文件；历史重载后天然使用服务端 id。
- **预览**：`GET /chat/sessions/:id/messages?leaf=` 用 `getBranch(leaf)` 投影（与历史同口径，**不做 compaction 裁剪**）；客户端替换主消息区并显示「正在查看旧分支」提示，composer 禁用；「回到当前对话」重拉活动分支。预览不写会话列表摘要（`messageCount` / `lastMessage` / `updatedAt` 仍按活动分支）；`usage` 仍是全文件累计，`contextUsage` 省略（占用百分比是活动上下文的指标）。
- **刷新**：分支元数据只在本轮可能产生新旁支时变化——编辑重发 / 重新生成 / `branch_from`。客户端在本轮 `agent_end` 或 `stopStreaming` 后拉一次 `GET /chat/sessions/:id/branches`；普通发送不拉。生成中「旁支」置灰：预览会替换消息列表，而 SSE 仍在往活动列表打补丁。**继续后的新消息通常没有旁支入口**（它是旧分支末端的子节点），分支点在上游分歧处；这是树的真实形态，不另造“最近一次切换”标记。
- **不做**：分支摘要（`branchWithSummary`）、compaction 重建、物理改写会话 JSONL、对历史消息追加聚焦段（`branch_from` 与 `branch` 互斥，但与 `context` 可同现——它是新消息，不是重跑旧消息；`context.deduction` / `context.completion` 恒开一次性会话，与 `branch_from` 互斥）。
- **边界**：分支末端是未回答的提问 → 继续 = 在父节点下发一条新提问，旧提问留作旁支（与编辑重发同路径）；末端有悬空工具调用 → 预览可用，继续返回 400 `BRANCH_TARGET_MISSING`（判据 = 叶子链末条可见 assistant 的 toolCall 无配对 toolResult），不静默改分支；末端是**已配对的 toolResult**（生成中按停止后常见）→ **同样不可继续**——`branchPoints.alternatives` 必须带 `continuable: boolean`（判据与 `assertBranchContinuable` 同源），客户端据此禁用「从这条分支继续」并给 title，**预览仍允许**；服务端仍以 400 兜底。compaction 可能被移出活动分支（与 §5 同一代价，接受）。
