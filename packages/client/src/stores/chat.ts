// 会话状态（chat store：会话归属项目——currentSessionId + 会话列表）
//
// 事件契约 = docs/api/80-api-chat.md「SSE 事件集」：本 store 是**唯一**的事件消费者，
// 服务端推的是 pi AgentSessionEvent 的轻量投影（无 `partial`），事件名与字段不得自行发明。
// 映射（帧 → 状态）：
//   session            → currentSessionId（首帧；新会话续聊身份）
//   ping               → 忽略（fetchSSE 内部据其重置 60s 超时）
//   message_start/end  → message_end 的 assistant 投影为**权威终态**（正文/工具调用/思维链预览）；
//                        assistant 帧的 speed → 解码速度（服务端算好，客户端不计时）
//   message_update     → text_delta 累积正文；thinking_delta 累积思维链（流式展开，**轮级**：
//                        本轮首次 thinking_start 置位、至 agent_end/中断帧收尾，中途不折叠）
//                        toolcall_* 只服务工具卡片元数据（执行卡片由 tool_execution_start 建）
//   tool_execution_*   → 运行态工具表（start 建行 / end 定终态 + 提案载荷 + `details` 帧），
//                        并**并入流式消息的 toolCalls**（渲染位置在消息内，见 DESIGN.md `chat-message-stream`）；
//                        end 帧的 `result.details` → `lastToolDetails`（提案载荷 ∪ shared `TOOL_DETAILS_TO_CLIENT`，
//                        后者的唯一消费方 = 练习页的点评卡刷新信号）
//   turn_end/agent_end → contextUsage（占用条口径 = getContextUsage，不是「预算分母」）+ usage（会话累计账目）
//   compaction_*/auto_retry_* → statusNote（轻量提示，不引入新视觉）
//   agent_end          → 终止（stopReason=error/aborted → 错误条；成功 → 刷新会话列表）
//   error              → HTTP 级错误（非 2xx REST 包裹 / 网络失败）：按 code 映射文案
//
// 竞态不变式（改动必须保持）：
// 1. loadSeq / msgSeq 守卫：切项目/切会话使在途请求作废（旧响应不得覆盖新状态）
// 2. 「中止在途 SSE」：重发/切会话/切项目前调 abortCurrentStream（旧流事件不得污染新视图）
// 3. 流身份守卫（streamMsgId）：旧流的 onTimeout/onEnd 不得复位新流的 streaming
// 4. 发送中禁止并发发送（streaming / messagesLoading 期间 sendMessage 直接返回）
// 5. 主动停止（stopStreaming）**先**折叠思考块**再**作废流身份：顺序反了 patch 会被自己的身份守卫挡掉，
//    思考块永久停在展开态；本轮不会再收到 agent_end（流已关），收尾全在客户端做完
import { create } from "zustand";
import type {
  ChatBranchPoint,
  ChatContextUsage,
  ChatSessionMessage,
  ChatSessionSummary,
  ChatSpeed,
  ChatThinkingPreview,
  ChatUsage,
} from "@whispering233/ai-editor-shared";
import {
  ApiError,
  CLIENT_NETWORK_ERROR,
  confirmProposal as confirmProposalApi,
  deleteChatSession,
  getSessionBranches,
  getSessionMessages,
  listSessions,
  rejectProposal as rejectProposalApi,
  type SendChatMessageBody,
} from "../lib/api";
import { fetchSSE } from "../hooks/use-sse";
import type { FocusContext } from "../lib/focus";
import { useProjectStore } from "./project";
import { useUiStore } from "./ui";
import { readYoloPreference } from "../hooks/use-yolo";

/** focus context（跨页注入「问 AI」；POST /chat 请求体 context 字段）
 * 定义提移至 lib/focus.ts（ui store currentFocus 共用，避免 store 循环依赖） */
export type { FocusContext } from "../lib/focus";

/** 思维链投影（历史接口/终态消息：只给预览 + 定位参数；全文走按需端点）——定义归 shared（schema 派生） */
export type ThinkingPreview = ChatThinkingPreview;

/**
 * 消息视图模型（client 侧扩展，不改 shared 的 API 契约类型）：
 * - thinking：历史回看的思维链预览（全文按需拉）
 * - thinkingText/thinkingStreaming：**当前流式轮次**的思维链全量 + 是否仍在流式（流式期间服务端只推
 *   delta，终态帧里只有 240 字预览，故全量在客户端侧累积）。`thinkingStreaming` 是**轮级**布尔量
 *   （首次 `thinking_start` 置位，至 `agent_end` / 中断帧收尾）：中途的工具调用与后续 LLM 调用
 *   **不折叠**——逐次调用折/展会让消息上方高度反复跳变（DESIGN.md `thinking-block`）
 * - isError：tool 消息是否失败（服务端投影字段）
 */
export interface ChatMessageView extends ChatSessionMessage {
 /** 会话归属（历史接口响应只有顶层 sessionId；store 载入时补全到每条消息） */
  sessionId: string;
 /** 运行态：本轮流式累积的思维链全量（服务端只推 delta；终态帧只带 240 字预览） */
  thinkingText?: string;
  /** 运行态：本轮思维链是否仍在流式生成 */
  thinkingStreaming?: boolean;
}

/** 运行时工具调用记录（SSE tool_execution_* 事件，瞬态；**结果/状态来源**——行本身由流式消息的
 * toolCalls 承载，见 DESIGN.md `chat-message-stream`；历史消息走 messages 的 toolCalls/toolCallId 成对渲染） */
export interface StreamToolRecord {
  id: string; // toolCallId（成对重组依据）
  tool: string; // 工具名（get_entity 等）
  args?: unknown;
  result?: unknown; // 工具结果文本（服务端 result.content 的文本拼接）
  isError?: boolean;
 /** running = 已调用未返回；ok = 成功返回；error = 返回错误 */
  status: "running" | "ok" | "error";
}

/**
 * 随帧下发的工具 `details`（`tool_execution_end` 的 `result.details`；与提案载荷走同一条投影通路，
 * 但**不是**提案——放行集合 = 提案工具 ∪ shared `TOOL_DETAILS_TO_CLIENT`）。
 * **唯一消费方 = 练习页的点评卡刷新信号**：帧里只有工具的写库结果、没有卡体
 *（卡体一律从 `GET /practice/samples/:id` 读，见 `docs/api/120-api-practice.md`「点评链路」）。
 * 帧本身不带对象 id ⇒ 把同 id 的 `tool_execution_start` 帧的 `args` 并进来，供消费方认领（只此用途）。
 */
export interface ToolDetailsFrame {
  /** 工具名（消费方按 shared 工具名单过滤） */
  tool: string;
  /** 该次调用的入参（同 id 的 start 帧；未收到则为 undefined） */
  args?: unknown;
  details: unknown;
  /** 到达序号（**模块级单调递增**：切会话 / 切项目清空本字段时不归零——序号回退会让「已消费过一次的页」
   *  把新帧误判成旧帧而漏刷）：消费方只需比大小即可判定「是不是新帧」 */
  seq: number;
}

/** 运行时提案卡片（SSE tool_execution_end 的 result.details，live 瞬态；历史只读卡由消息 toolCalls 重建，不保留状态） */
export interface ProposalCard {
  proposalId: string; // prop_ 前缀
  type: string; // 提案工具名（propose_create_entity 等）
  preview?: unknown;
  /** 产生该提案的工具调用 id（同帧 `toolCallId`；仅客户端去重用，**不进 API**——
   *  历史只读卡据此隐藏 live 行，见 DESIGN.md `proposal-card` 历史形态） */
  toolCallId?: string;
 /**
 * 处理态：pending 未处理 / confirmed / rejected / stale（409 PROPOSAL_STALE 快照失效）/
 * notFound（404——由 store 直接移除卡片、不落此态，保留仅为类型防御）
 */
  status: "pending" | "confirmed" | "rejected" | "stale" | "notFound";
 /** 处理中（confirm/reject 请求在途，防重复点击；UI 层 pending + 非处理中才可点） */
  processing?: boolean;
}

/** 可执行 = pending 且无在途请求；组卡计数、批量目标、单条动作共用同一谓词 */
export function isProposalActionable(
  proposal: Pick<ProposalCard, "status" | "processing">,
): boolean {
  return proposal.status === "pending" && proposal.processing !== true;
}

/** 上下文占用（占用条口径 = pi `getContextUsage()`，随 turn_end / agent_end 帧下发）
 * 形状归 shared（`tokens` / `percent` 可为 null = 压缩后到下一次模型响应之间占用未知） */
export type ContextUsage = ChatContextUsage;

/** 帧字段数值守卫：有限且 ≥ 0（拒绝 NaN / Infinity / 负数 / 非数字类型） */
function isNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/** 同上但要求 > 0（速度的 token 数 / tps；`ms` 用非负口径） */
function isPositive(value: unknown): value is number {
  return isNonNegative(value) && value > 0;
}

/** 工具调用 id（两种形状的顶层 `id` 同键：服务端投影形状 `{ id, name, arguments }` / 内部形状 `{ id, tool, args }`） */
function toolCallIdOf(call: unknown): string | undefined {
  if (typeof call !== "object" || call === null) return undefined;
  const id = (call as { id?: unknown }).id;
  return typeof id === "string" ? id : undefined;
}

/**
 * 按 id 合并工具调用（**合并而非覆盖**）。
 * 为什么必须合并：每次 LLM 调用的 `message_end` 只带**本条消息自己的** toolCalls，
 * 而一次对话轮可有多次调用——覆盖会把前几次调用行抹掉；运行时行由 `tool_execution_start`
 * 并入（内部形状），故同 id 已有条目保留（顺序即调用顺序）。
 * 两边皆空 → undefined（不写空数组：渲染层与历史同口径判 `Array.isArray`）。
 */
function mergeToolCalls(existing: unknown, incoming: unknown): unknown[] | undefined {
  const base = Array.isArray(existing) ? existing : [];
  const add = Array.isArray(incoming) ? incoming : [];
  if (base.length === 0 && add.length === 0) return undefined;
  const merged = [...base];
  const seen = new Set(merged.map(toolCallIdOf).filter((id): id is string => id !== undefined));
  // 无 id 的条目无法判重（保序追加，不丢信息）；`seen` 随追加同步增长（同批内重复也去）
  for (const call of add) {
    const id = toolCallIdOf(call);
    if (id !== undefined) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    merged.push(call);
  }
  return merged;
}

/**
 * 解析帧里的 `contextUsage`（三态归一；口径见 `docs/design/20-context.md` §2）：
 * - `contextWindow` 必须为正有限数——否则整帧丢弃（调用方保留旧值，绝不写假指标）
 * - `tokens` 与 `percent` 同为有效数 → 有值态
 * - 二者**同为 `null`**（压缩后占用未知）→ 未知态（照收，UI 渲染 `? · 窗口`）
 * - 二者**只有一个**有值（服务端不一致负载）→ 一并归为未知态，**保留 `contextWindow`**
 * - 其余（类型错 / NaN / 负数 / 缺键）→ 整帧丢弃
 */
export function parseContextUsage(raw: unknown): ContextUsage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { percent, tokens, contextWindow } = raw as {
    percent?: unknown;
    tokens?: unknown;
    contextWindow?: unknown;
  };
  if (!isPositive(contextWindow)) return null;
  // `estimated` 只在服务端明确置 true 时透传（历史会话）；实时帧不带该键 = 实测值
  const estimated = (raw as { estimated?: unknown }).estimated === true ? { estimated: true as const } : {};
  const known = { percent: null, tokens: null, contextWindow, ...estimated };
  if (tokens === null && percent === null) return known;
  if (isNonNegative(tokens) && isNonNegative(percent)) return { percent, tokens, contextWindow, ...estimated };
  if ((tokens === null && isNonNegative(percent)) || (percent === null && isNonNegative(tokens))) return known;
  return null;
}

/**
 * 解析帧/历史响应里的 `usage`（会话累计账目；口径见 `docs/api/80-api-chat.md` §会话用量字段）：
 * 六个必选字段必须是非负有限数、`subscription` 必须是布尔；`cacheHitRate` 为可选键
 * （分母为 0 时服务端省略），出现时必须是 0..1 的有限数。任一处非法 → 整帧丢弃（调用方保留旧值）。
 */
export function parseChatUsage(raw: unknown): ChatUsage | null {
  const record = asRecord(raw);
  if (record === null) return null;
  const { input, output, cacheRead, cacheWrite, total, cost, subscription } = record;
  if (!isNonNegative(input) || !isNonNegative(output) || !isNonNegative(cacheRead) || !isNonNegative(cacheWrite)) {
    return null;
  }
  if (!isNonNegative(total) || !isNonNegative(cost) || typeof subscription !== "boolean") return null;
  const cacheHitRate = record.cacheHitRate;
  if (cacheHitRate !== undefined) {
    if (!isNonNegative(cacheHitRate) || cacheHitRate > 1) return null;
  }
  return {
    input,
    output,
    cacheRead,
    cacheWrite,
    total,
    cost,
    subscription,
    ...(cacheHitRate === undefined ? {} : { cacheHitRate }),
  };
}

/**
 * 解析 assistant `message_end` 帧里的 `speed`（解码速度；口径见 `docs/api/80-api-chat.md` §会话用量字段）：
 * `outputTokens` / `tps` 必须 > 0、`ms` 必须 ≥ 0（均须有限）——否则 null（调用方保留旧值）。
 * 历史接口不带该字段（时序不落盘）：历史会话下 speed 恒为 null。
 */
export function parseSpeed(raw: unknown): ChatSpeed | null {
  const record = asRecord(raw);
  if (record === null) return null;
  const { outputTokens, ms, tps } = record;
  if (!isPositive(outputTokens) || !isNonNegative(ms) || !isPositive(tps)) return null;
  return { outputTokens, ms, tps };
}

interface ChatState {
 /** 当前项目会话列表（null = 未加载/加载失败） */
  sessions: ChatSessionSummary[] | null;
  sessionsLoading: boolean;
 /** 会话列表加载失败的错误码（CLIENT_NETWORK_ERROR 等；null = 无错误/未加载） */
  sessionsError: string | null;
 /** 当前会话 id（null = 新会话）；随项目切换重置 */
  currentSessionId: string | null;
 /** 加载当前项目会话列表（GET /chat/sessions）；失败记 sessionsError */
  loadSessions: () => Promise<void>;
 /** 选择当前会话并恢复历史（null = 新会话，清空消息区）；Dashboard/Sidebar/右栏下拉共用此入口 */
  setCurrentSession: (id: string | null) => void;
 /** 新建会话 = 切到空会话（清空消息区显示「新会话」） */
  newSession: () => void;
 /** 清空会话状态（关闭项目/切项目；订阅已自动调用，保留为显式入口） */
  clearSessions: () => void;
 /**
 * 物理删除会话（DELETE /chat/sessions/:id，需二次确认由调用方承担）：
 * 成功 → 列表移除 + （删的是当前会话则回「新会话」）+ toast；
 * 失败 → 不改本地列表（404 例外：目标已不存在 → 刷新列表），并**抛出**让确认框保持打开展示错误
 */
  deleteSession: (sessionId: string) => Promise<void>;

 // ---- 消息流 ----
 /** 当前会话消息历史（流式轮的临时 id 消息在结束前保留，切会话重载后替换为真实 id） */
  messages: ChatMessageView[];
  messagesLoading: boolean;
 /** 加载会话历史（GET /chat/sessions/:id/messages → messages；调用前清空重载，含竞态保护） */
  loadMessages: (sessionId: string, leaf?: string) => Promise<void>;

 // ---- 分支浏览（2026-12；契约 = docs/design/30-agent-loop.md §6） ----
 /** 本次投影的叶子（预览时 = 预览分支末端；活动时 = 活动叶子） */
  leafId: string | null;
 /** 会话文件当前活动叶子（预览时用于判断是否已回到活动分支） */
  activeLeafId: string | null;
 /** 本次投影路径上的分支点（旧 → 新；客户端已按乐观 user id 做展示身份对齐） */
  branchPoints: ChatBranchPoint[];
 /** 正在预览的分支叶子（null = 活动分支） */
  previewLeafId: string | null;
 /** 当前预览叶子的旁支是否可继续（来自 `alternatives[].continuable`；预览入口唯一，直接沿用服务端判定） */
  previewContinuable: boolean;
 /** 已选「从这条分支继续」的目标叶子（非 null = composer 解锁，发送时带 branch_from） */
  continuingFromLeafId: string | null;
 /** 只读预览一条旁支（GET messages?leaf=；替换主消息区，不改活动 leaf） */
  openBranchPreview: (leafId: string, continuable: boolean) => void;
 /** 回到当前对话（重拉活动分支） */
  closeBranchPreview: () => void;
 /** 从当前预览分支继续：保留投影、解锁 composer；发送成功（session / agent_start）后清除 */
  continueFromPreview: () => void;
 /** 取消「从旧分支继续」：清 chip 并重拉活动分支 */
  cancelBranchContinue: () => void;
 /** 轻量刷新分支元数据（只在 branch / branch_from 轮结束或停止生成后调用） */
  refreshBranches: () => Promise<void>;

 // ---- SSE 运行态 ----
 /** 是否正在流式生成（发送中；输入框禁用 + 「AI 思考中…」） */
  streaming: boolean;
 /** 流错误文案（agent_end 失败 / HTTP 错误 / 网络失败；null = 无） */
  streamError: string | null;
  setStreamError: (err: string | null) => void;
 /** 轻量状态提示（上下文压缩 / 自动重试；null = 无）——文案固定，不引入新视觉样式 */
  statusNote: string | null;

 // ---- focus context（跨页注入） ----
  focusContext: FocusContext | null;
  setFocusContext: (ctx: FocusContext | null) => void;

 /** 上下文占用（turn_end / agent_end 帧的 contextUsage；null = 未收到/非法 → 占用段隐藏） */
  contextUsage: ContextUsage | null;
 /** 会话累计用量（turn_end / agent_end 帧的 usage；null = 未收到/非法 → 账目段隐藏） */
  usage: ChatUsage | null;
 /** 解码速度（assistant 的 message_end 帧的 speed；null = 未收到/非法/历史会话 → 速度段隐藏） */
  speed: ChatSpeed | null;

 /** 「问 AI」聚焦输入框信号：中栏右下悬浮按钮点击后 +1，InputArea 监听后聚焦 textarea——
 * 无页面焦点（currentFocus=null）时用户仍可直接打字提问，按钮不「无反应」 */
  focusInputSeq: number;
  requestFocusInput: () => void;
  clearFocusContext: () => void;

 // ---- 断连横幅 ----
 /** 流中断（60s 无事件）：顶部横幅「上次会话已取消」+ [重新发送] */
  disconnected: boolean;
  setDisconnected: (v: boolean) => void;

 // ---- 瞬态渲染数据（SSE 事件填充） ----
  proposals: ProposalCard[];
  streamTools: StreamToolRecord[];
  /** 最后一个随帧下发的工具 details（`tool_execution_end`；练习页「点评卡即时刷新」的数据面） */
  lastToolDetails: ToolDetailsFrame | null;

 /** 发送消息（POST /chat + SSE 流式）：乐观追加 user 消息 + AI 占位。
 * `context` 省略 = 用 focus 小条的 `focusContext`；显式传入 = 本**次**发送的一次性上下文
 * （练习页「让 AI 点评」用——它不写 focus 小条，只在这一条消息上带 `practice_sample_id`）。
 * 请求体形状见 `lib/api.ts` 的 `SendChatMessageBody`（字段 snake_case）。 */
  sendMessage: (text: string, context?: FocusContext) => void;
  /** 重新生成最后一条 assistant 回复（服务端会话分支重跑；正文为空的中止轮也可用） */
  regenerateLast: () => void;
  /** 编辑最后一条 user 消息后重发（服务端会话分支；空文本 / 与原文相同则不发） */
  editLastUser: (text: string) => void;
 /** 断连横幅 [重新发送]：移除断连残留的重复消息后重发上一条用户消息 */
  resendLast: () => void;
 /** 用户主动停止生成（`Sender` 的 loading 态停止按钮）：abort 在途请求 ⇒ 服务端走同一条断连取消链路，
 * 本轮不会再收到 `agent_end` ⇒ 收尾（复位流式态 / 折叠思考块 / 清空运行态提案与工具表）全在这里做完，
 * **保留已生成的半截正文**；`statusNote` 置「已停止生成」 */
  stopStreaming: () => void;

 // ---- 提案确认/拒绝（真实调用 confirm/reject 端点） ----
 /**
 * 确认提案：成功 → status=confirmed（按钮禁用由 status 驱动）；
 * 409 PROPOSAL_STALE → stale（卡标「数据已变化」）；404 NOT_FOUND / 409 MISMATCH → 移除卡片；
 * 其他错误（500 执行失败/网络失败）→ 保持 pending 可重试 + toast 提示
 */
  confirmProposal: (proposalId: string) => Promise<void>;
 /** 拒绝提案：语义同 confirm，成功 → status=rejected */
  rejectProposal: (proposalId: string) => Promise<void>;
 /** 批量动作在途（组卡「全部确认 / 全部拒绝」按钮禁用；逐条 `processing` 只防单条） */
  proposalBatchRunning: boolean;
 /**
 * 全部确认（组卡批量动作）：串行逐条复用单条路径（**无服务端批量端点**），逐条记账、
 * 单条失败继续；任一确认成功只 `notifyDataChanged()` 一次；结束只发一条汇总 toast。
 * 无 pending / 批量在途 → 直接返回。
 */
  confirmAllProposals: () => Promise<void>;
 /** 全部拒绝：语义同 confirmAllProposals（不改数据 ⇒ 不发数据变更信号） */
  rejectAllProposals: () => Promise<void>;
}

/**
 * 流错误文案映射（「错误态」）：
 * - 服务端错误码（HTTP 级，开流前/流内 REST 包裹）：按 code 给可执行文案
 * - HTTP 404（旧构建/服务未起）：通用防御文案「聊天服务暂不可用」
 * - 网络层失败（服务未启动/断网）→ 「连接失败，请确认服务已启动」
 * - 服务端/中间层错误（非 2xx 且无 REST 包裹，如 proxy 500，message 含 "HTTP "）→ 透传 message，
 *   不落入「连接失败」误判（CLIENT_NETWORK_ERROR 仅纯网络错误才映射连接失败文案）
 * - agent_end 的 stopReason=error → 透传 errorMessage（真实链路错误走此分支）
 */
export function describeStreamError(code: string, message: string): string {
  switch (code) {
    case "CHAT_BUSY":
      return "当前项目已有正在生成的对话，请稍后再试";
    case "SESSION_BUSY":
      return "该会话正在生成中，请稍后再试";
    case "LLM_API_KEY_MISSING":
      return "未配置模型 API key，请到设置页配置后再试";
    case "SESSION_NOT_FOUND":
      return "会话不存在（可能已被删除），下一条消息将新建会话";
    case "NO_PROJECT_OPEN":
      return "未打开项目，请先打开一本书";
    case "PROJECT_VERSION_NEWER":
      return "项目数据版本高于当前程序，请升级后再打开";
    default:
      break;
  }
  if (message.includes("HTTP 404")) return "聊天服务暂不可用";
  if (code === "CLIENT_NETWORK_ERROR" && !message.includes("HTTP "))
    return "连接失败，请确认服务已启动";
  return message;
}

/**
 * 提案动作非错误的 toast 文案映射（S7.5 三错误码 STALE/NOT_FOUND/MISMATCH
 * 由 store 分支处理、不经此函数）：
 * - INTERNAL_ERROR（500 执行失败）→ 引导重新生成提案（重试仍会失败，不保留重试价值）
 * - CLIENT_NETWORK_ERROR（网络层）→ 重试引导（不透传原始 fetch 错误文本）
 * - 其他（未知码防御兜底）→ 透传服务端 message
 */
export function describeProposalActionError(code: string, message: string): string {
  switch (code) {
    case "INTERNAL_ERROR":
      return "提案执行失败，请让 AI 重新生成提案";
    case "CLIENT_NETWORK_ERROR":
      return "网络请求失败，请重试";
    default:
      return message;
  }
}

// ============ 帧负载读取（结构性窄化；非法负载一律忽略，不抛错） ============

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

/** assistant 消息的增量事件（message_update.assistantMessageEvent） */
interface AssistantDelta {
  type?: unknown;
  contentIndex?: unknown;
  delta?: unknown;
  content?: unknown;
  contentLength?: unknown;
}

/** pi 工具结果 content（块数组）→ 展示文本（仅取 text 块；非文本块忽略） */
export function toolResultText(result: unknown): string | undefined {
  const record = asRecord(result);
  if (record === null) return undefined;
  const content = record.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return undefined;
  return content
    .map((block) => {
      const b = asRecord(block);
      return b !== null && b.type === "text" && typeof b.text === "string" ? b.text : "";
    })
    .join("");
}

/** 工具结束帧里的提案载荷（仅 PROPOSAL 工具携带 details；AUTO 工具不下发） */
function proposalFromToolResult(result: unknown): { proposalId: string; type: string; preview?: unknown } | null {
  const details = asRecord(asRecord(result)?.details);
  if (details === null) return null;
  const proposalId = typeof details.proposal_id === "string" ? details.proposal_id : null;
  const type = typeof details.type === "string" ? details.type : null;
  if (proposalId === null || type === null) return null;
  return { proposalId, type, preview: details.preview };
}

/** 会话列表请求序号：项目切换时递增使在途列表请求作废（旧响应不得覆盖新项目状态） */
let loadSeq = 0;
/** 消息历史请求序号：切会话/切项目时递增作废在途请求（消息装载自有代次，与会话列表 loadSeq 分离） */
let msgSeq = 0;
/** 本地临时消息 id 序号（user 乐观追加 / AI 流式占位） */
let clientMsgSeq = 0;

/** 在途 SSE 流的 abort 函数（切会话/切项目/重发前终止旧流，防止旧流事件污染新状态） */
let abortCurrentStream: (() => void) | null = null;
/** 当前流式 AI 消息的临时 id（增量按此追加；流作废/结束时置 null） */
let currentStreamMsgId: string | null = null;
/** 上一条发送的用户文本（断连横幅 [重新发送] 用；切会话/项目时清空） */
let lastSentText: string | null = null;
/** 工具 details 帧的到达序号（**模块级单调递增**：切会话 / 切项目清空 `lastToolDetails` 时**不归零**
 * ——消费方（练习页）拿序号判「是不是新帧」，序号回退会让旧帧变「新」而重复触发或漏刷） */
let toolDetailsSeq = 0;
/** 批量动作代次：切会话/切项目/新轮次时自增，旧批在下一个 await 后自行退出 */
let proposalBatchSeq = 0;

/** 分支展示身份别名：服务端分支点的 user message id → 当前视图里的乐观 `local-*` / 历史 id。
 * 编辑重发 / 重新生成后新 user 消息是旧消息的兄弟，服务端只认自己的 id；客户端只做展示映射，
 * 不改会话文件、不改持久化 id（见 docs/design/30-agent-loop.md §6「客户端身份对齐」）。 */
let localUserAliases = new Map<string, string>();
/** 本轮分支动作结束后，把最后一条 branchPoint 对齐到哪条当前气泡（一次性）：
 * - last = edit / regenerate 新 user 消息是当前视图气泡
 * - branch_from = 末端未回答提问时新消息成兄弟；最后一条 branchPoint 的 alternatives
 *   必须包含目标叶子（说明新消息正是该旁支的兄弟）才对 齐 */
let pendingBranchAlign:
  | { kind: "last"; localId: string }
  | { kind: "branch_from"; localId: string; leafId: string }
  | null = null;
/** 分支动作（edit / regenerate / branch_from）在途：agent_end / stopStreaming 后刷新一次分支元数据 */
let branchRefreshPending = false;

/** 切会话 / 历史重载时清分支展示身份（重载后用服务端 id，别名不得跨视图残留） */
function resetBranchAlignment(): void {
  localUserAliases = new Map();
  pendingBranchAlign = null;
}

/** 把服务端 branchPoints 映射到当前视图 id；一次性消费 pendingBranchAlign。 */
function applyBranchAlignment(points: ChatBranchPoint[]): ChatBranchPoint[] {
  const align = pendingBranchAlign;
  const last = points[points.length - 1];
  if (align !== null) {
    pendingBranchAlign = null;
    if (last !== undefined) {
      const alignsToTarget =
        align.kind === "last" ||
        last.alternatives.some((alternative) => alternative.leafId === align.leafId);
      if (alignsToTarget) localUserAliases.set(last.messageId, align.localId);
    }
  }
  if (localUserAliases.size === 0) return points;
  return points.map((point) => {
    const localId = localUserAliases.get(point.messageId);
    return localId === undefined ? point : { ...point, messageId: localId };
  });
}

/**
 * 单条提案动作结果（批量动作的记账依据）：
 * - confirmed / rejected = 成功终态
 * - stale = 409 PROPOSAL_STALE（快照失效，卡标可见）
 * - removed = 404 NOT_FOUND / 409 PROJECT_MISMATCH（已从列表移除，无需再提示）
 * - error = 其他失败（保持 pending 可重试；message = 已映射文案）
 * - skipped = 调用时已非 pending / 处理中 / 卡片不存在（批量在途被单条并发的自然结果）
 */
export interface ProposalActionOutcome {
  status: "confirmed" | "rejected" | "stale" | "removed" | "error" | "skipped";
  /** 失败文案（status = "error" 时；按 describeProposalActionError 映射） */
  message?: string;
}

export const useChatStore = create<ChatState>((set, get) => {
 /** 作废在途批量（切会话/切项目/新轮次）：旧批下一个 await 后退出，不误复位新批 */
  const cancelProposalBatch = (): void => {
    proposalBatchSeq += 1;
    if (get().proposalBatchRunning) set({ proposalBatchRunning: false });
  };

 /**
 * 提案动作统一处理（confirm/reject 共用；单条与批量共用一条路径）：
 * 1. 防重复：卡片不存在（已移除）/ 非 pending（已确认/拒绝/失效）/ 处理中（processing）→ skipped
 * 2. 在途：置 processing=true（按钮禁用防连点）→ 调 API
 * 3. 成功 → status 终态；错误分支见 switch（404/409 MISMATCH → 移除卡片）
 * 副作用（notifyDataChanged / toast）**不在此处**：单条动作各自收尾，批量动作汇总一次。
 * 注意：请求在途时切会话/切项目会清空 proposals——响应后按 proposalId 在**当前**列表内
 * map/filter 是空操作，天然无跨会话污染
 */
  const runProposalAction = async (
    proposalId: string,
    apiCall: (id: string) => Promise<unknown>,
    successStatus: "confirmed" | "rejected",
  ): Promise<ProposalActionOutcome> => {
    const proposal = get().proposals.find((p) => p.proposalId === proposalId);
    if (!proposal || !isProposalActionable(proposal)) {
      return { status: "skipped" };
    }
    set((s) => ({
      proposals: s.proposals.map((p) =>
        p.proposalId === proposalId ? { ...p, processing: true } : p,
      ),
    }));
    try {
      await apiCall(proposalId);
      set((s) => ({
        proposals: s.proposals.map((p) =>
          p.proposalId === proposalId ? { ...p, status: successStatus, processing: false } : p,
        ),
      }));
      return { status: successStatus };
    } catch (err) {
 // apiFetch 只抛 ApiError（code 透传服务端 ErrorCode）；非 ApiError 属理论不可达，按网络错误兜底
      const code = err instanceof ApiError ? err.code : "CLIENT_NETWORK_ERROR";
      const message = err instanceof Error ? err.message : "网络请求失败";
      switch (code) {
        case "PROPOSAL_STALE":
          set((s) => ({
            proposals: s.proposals.map((p) =>
              p.proposalId === proposalId ? { ...p, status: "stale", processing: false } : p,
            ),
          }));
          return { status: "stale" };
        case "PROPOSAL_NOT_FOUND":
        case "PROPOSAL_PROJECT_MISMATCH":
          set((s) => ({ proposals: s.proposals.filter((p) => p.proposalId !== proposalId) }));
          return { status: "removed" };
        default:
          set((s) => ({
            proposals: s.proposals.map((p) =>
              p.proposalId === proposalId ? { ...p, processing: false } : p,
            ),
          }));
          return { status: "error", message: describeProposalActionError(code, message) };
      }
    }
  };

 /**
 * 批量动作（组卡「全部确认 / 全部拒绝」；YOLO 自动确认复用同一路径）：
 * - 目标 = 调用时刻的 pending 且非处理中条目，**串行**逐条走 runProposalAction（无服务端批量端点）；
 * - 单条失败/失效不中断其余条目（stale 标记、404 移除由单条路径完成）；
 * - 确认类动作只要有成功就**只发一次** notifyDataChanged（避免逐条重拉中栏）；
 * - 结束只发一条汇总 toast（失败数 > 0 用 error，否则 success）。
 */
  const runProposalBatch = async (
    apiCall: (id: string) => Promise<unknown>,
    successStatus: "confirmed" | "rejected",
  ): Promise<void> => {
    if (get().proposalBatchRunning) return;
    const seq = ++proposalBatchSeq;
    const targets = get().proposals.filter(isProposalActionable).map((p) => p.proposalId);
    if (targets.length === 0) return;
    set({ proposalBatchRunning: true });
    const tally = { ok: 0, stale: 0, error: 0 };
    try {
      for (const proposalId of targets) {
        if (seq !== proposalBatchSeq) return;
        const outcome = await runProposalAction(proposalId, apiCall, successStatus);
        if (seq !== proposalBatchSeq) return;
        if (outcome.status === successStatus) tally.ok += 1;
        else if (outcome.status === "stale") tally.stale += 1;
        else if (outcome.status === "error") tally.error += 1;
      }
    } finally {
      if (seq === proposalBatchSeq) set({ proposalBatchRunning: false });
    }
 // 全部 404/跳过：没有可汇总结果，不弹「已确认 0 条」
    if (tally.ok + tally.stale + tally.error === 0) return;
 // 数据变更信号：确认 = 服务端写库成功，通知中栏页面重拉（一次）；拒绝不改数据不触发
    if (successStatus === "confirmed" && tally.ok > 0) useUiStore.getState().notifyDataChanged();
    const parts = [`${successStatus === "confirmed" ? "已确认" : "已拒绝"} ${tally.ok} 条提案`];
    if (tally.stale > 0) parts.push(`${tally.stale} 条已失效`);
    if (tally.error > 0) parts.push(`${tally.error} 条失败`);
    useUiStore.getState().showToast(parts.join("，"), tally.error > 0 ? "error" : "success");
  };

 /** 更新流式 AI 占位消息（身份守卫：流已作废则不动） */
  const patchStreamMessage = (
    streamMsgId: string,
    patch: (m: ChatMessageView) => ChatMessageView,
  ): void => {
    if (currentStreamMsgId !== streamMsgId) return;
    set((s) => ({
      messages: s.messages.map((m) => (m.id === streamMsgId ? patch(m) : m)),
    }));
  };

  /** 起流 + 事件投影：发送 / 重新生成 / 编辑重发共用同一份帧处理（`body` 决定本轮语义）。
   * `onHttpError` 只给分支轮：HTTP 失败时回滚到发送前快照（普通发送没有快照可回滚）。 */
  const startChatStream = (options: {
    streamMsgId: string;
    body: SendChatMessageBody;
    onHttpError?: () => void;
  }): void => {
    const { streamMsgId, body } = options;
    abortCurrentStream = fetchSSE("/api/v1/chat", {
      body,
      onEvent: (event, data) => {
        // 流身份守卫（不变式 3 的事件级落点）：旧流的迟到帧不得污染新视图
        // （重发/切会话/切项目只置位 abort，同 chunk 内已排队的帧仍会派发到此处）
        if (currentStreamMsgId !== streamMsgId) return;
        switch (event) {
          case "ping":
            break; // 心跳：忽略（超时重置由 fetchSSE 内部处理）

          case "session": {
 // 首帧：本流所属会话（新建或续聊）——客户端持久化「当前会话」身份
            const sid = asRecord(data)?.session_id;
            if (typeof sid === "string" && sid !== "") {
              // 分支发送成功：活动 leaf 已切到目标分支，预览/继续 chip 的使命结束
              set({
                currentSessionId: sid,
                previewLeafId: null,
                previewContinuable: false,
                continuingFromLeafId: null,
              });
            }
            break;
          }

          case "agent_start":
          case "turn_start":
            break; // 轮次边界：状态无变化（工具/文本事件自带信息）

          case "message_update": {
 // assistant 增量（服务端已剥离 partial）：text/thinking 累积；toolcall_* 仅元数据（卡片由 execution 事件建）
            const deltaEvent = asRecord(asRecord(data)?.assistantMessageEvent) as AssistantDelta | null;
            if (deltaEvent === null) break;
            if (deltaEvent.type === "thinking_start") {
              patchStreamMessage(streamMsgId, (m) => ({ ...m, thinkingStreaming: true }));
              break;
            }
            if (deltaEvent.type === "thinking_delta") {
              const delta = typeof deltaEvent.delta === "string" ? deltaEvent.delta : "";
              patchStreamMessage(streamMsgId, (m) => ({
                ...m,
                thinkingText: (m.thinkingText ?? "") + delta,
                thinkingStreaming: true,
              }));
              break;
            }
            if (deltaEvent.type === "thinking_end") {
              // 不折叠：折叠发生在本轮结束（thinking_end 是「每次 LLM 调用」的末尾，逐次折叠 =
              // 思考块高度反复跳变、下方工具行跟着上下窜；DESIGN.md `thinking-block` 轮级口径）
              break;
            }
            if (deltaEvent.type === "text_delta") {
              const delta = typeof deltaEvent.delta === "string" ? deltaEvent.delta : "";
              patchStreamMessage(streamMsgId, (m) => ({
                ...m,
                content: (m.content ?? "") + delta,
              }));
            }
            break;
          }

          case "message_start":
            break; // 占位消息已由 sendMessage 建立/或为 user/tool 消息（后者由工具卡与历史渲染覆盖）

          case "message_end": {
 // assistant 终态投影为权威（正文拼接、工具调用、思维链预览）；保留本轮累积的 thinkingText
            const frame = asRecord(data);
            const message = asRecord(frame?.message);
            if (message === null || message.role !== "assistant") break;
            const content = typeof message.content === "string" ? message.content : "";
            const thinking = Array.isArray(message.thinking)
              ? (message.thinking as ThinkingPreview[])
              : undefined;
            const toolCalls = Array.isArray(message.toolCalls) ? message.toolCalls : undefined;
            patchStreamMessage(streamMsgId, (m) => {
              const merged = mergeToolCalls(m.toolCalls, toolCalls);
              return {
                ...m,
                content,
                ...(thinking === undefined ? {} : { thinking }),
                ...(merged === undefined ? {} : { toolCalls: merged }),
                // 不收尾折叠：thinkingStreaming 保持到本轮结束（见上「thinking_end」注）
              };
            });
 // 解码速度（仅 assistant 帧下发；本轮未下发/非法 ⇒ 保留旧值）
            const speed = parseSpeed(frame?.speed);
            if (speed !== null) set({ speed });
            break;
          }

          case "tool_execution_start": {
 // 运行时工具卡（折叠行「调用了 {tool}」）：状态表 + 并入流式消息的 toolCalls
 // （渲染位置 = 消息内、思维链之后正文之前——运行态与重载后同序，见 DESIGN.md `chat-message-stream`）
            const frame = asRecord(data);
            const id = frame?.toolCallId;
            const tool = frame?.toolName;
            if (typeof id !== "string" || typeof tool !== "string") break;
            set((s) => ({
              streamTools: [...s.streamTools, { id, tool, args: frame?.args, status: "running" }],
            }));
            patchStreamMessage(streamMsgId, (m) => {
              // 同 id 已有（message_end 先到）→ 保留已有条目，仅补未到达过的调用
              const merged = mergeToolCalls(m.toolCalls, [{ id, tool, args: frame?.args }]);
              return merged === undefined ? m : { ...m, toolCalls: merged };
            });
            break;
          }

          case "tool_execution_update":
            break; // 进度帧：卡片无展示位（结果由 end 定终态）

          case "tool_execution_end": {
            const frame = asRecord(data);
            const id = frame?.toolCallId;
            if (typeof id !== "string") break;
            const tool = typeof frame?.toolName === "string" ? frame.toolName : "";
            const isError = frame?.isError === true;
            const result = toolResultText(frame?.result);
            set((s) => ({
              streamTools: s.streamTools.map((t) =>
                t.id === id ? { ...t, result, isError, status: isError ? "error" : "ok" } : t,
              ),
            }));
 // 提案载荷（仅 PROPOSAL 工具下发 details）
            const proposal = proposalFromToolResult(frame?.result);
            if (proposal !== null) {
              set((s) => ({
                proposals: [
                  ...s.proposals,
                  {
                    proposalId: proposal.proposalId,
                    type: proposal.type,
                    preview: proposal.preview,
                    status: "pending" as const,
                    // 同帧工具调用 id：历史只读卡按此去重（同一轮不重复渲染）
                    toolCallId: id,
                  },
                ],
              }));
            }
 // 随帧下发的工具 details（提案工具 ∪ shared TOOL_DETAILS_TO_CLIENT，如练习点评卡）→ 写入
 // `lastToolDetails` 供页面消费（练习页据此重拉卡体）；args 从同 id 的 start 帧取（details 里没有对象 id）
            const details = asRecord(frame?.result)?.details;
            if (details !== undefined) {
              set((s) => ({
                lastToolDetails: {
                  tool,
                  args: s.streamTools.find((t) => t.id === id)?.args,
                  details,
                  seq: ++toolDetailsSeq,
                },
              }));
            }
            break;
          }

          case "turn_end": {
 // 轮次结束：占用条数据（口径 = getContextUsage）+ 会话累计账目（口径 = sessionUsage）
            const frame = asRecord(data);
            const contextUsage = parseContextUsage(frame?.contextUsage);
            const usage = parseChatUsage(frame?.usage);
            set({
              ...(contextUsage === null ? {} : { contextUsage }),
              ...(usage === null ? {} : { usage }),
            });
            break;
          }

          case "compaction_start":
            set({ statusNote: "正在压缩上下文…" });
            break;

          case "compaction_end": {
            const aborted = asRecord(data)?.aborted === true;
            set({ statusNote: aborted ? "上下文压缩已取消" : "上下文已压缩" });
            break;
          }

          case "auto_retry_start": {
            const frame = asRecord(data);
            const attempt = typeof frame?.attempt === "number" ? frame.attempt : 0;
            const maxAttempts = typeof frame?.maxAttempts === "number" ? frame.maxAttempts : 0;
            set({ statusNote: `请求失败，正在重试（${attempt}/${maxAttempts}）…` });
            break;
          }

          case "auto_retry_end": {
            const frame = asRecord(data);
            set({
              statusNote: frame?.success === true ? null : (typeof frame?.finalError === "string" ? frame.finalError : "重试失败"),
            });
            break;
          }

          case "agent_end": {
            if (currentStreamMsgId !== streamMsgId) break; // 流已作废：不污染新流状态
            const frame = asRecord(data);
            const contextUsage = parseContextUsage(frame?.contextUsage);
            const usage = parseChatUsage(frame?.usage);
            const stopReason = frame?.stopReason;
            const errorMessage = typeof frame?.errorMessage === "string" ? frame.errorMessage : "";
            // 本轮结束：思维链收尾折叠（轮级口径——无论是否收到 thinking_end，折叠都发生在这里）
            patchStreamMessage(streamMsgId, (m) =>
              m.thinkingStreaming === true ? { ...m, thinkingStreaming: false } : m,
            );
            currentStreamMsgId = null;
            set({
              streaming: false,
              statusNote: null,
              ...(contextUsage === null ? {} : { contextUsage }),
              ...(usage === null ? {} : { usage }),
              // 失败/中止：错误条提示（aborted 由断连横幅/主动停止表达，不重复报错）
              ...(stopReason === "error"
                ? { streamError: describeStreamError("AGENT_ERROR", errorMessage || "模型调用失败") }
                : {}),
            });
            void get().loadSessions(); // 本轮已落库：刷新列表（摘要/条数/最近活动）
            // 分支动作（edit / regenerate / branch_from）结束后刷新一次旁支；普通问答不拉
            if (branchRefreshPending) {
              branchRefreshPending = false;
              void get().refreshBranches();
            }
 // YOLO：仅正常结束（无 stopReason）自动确认；error/aborted 留给用户
            if (
              stopReason === undefined &&
              readYoloPreference() &&
              get().proposals.some(isProposalActionable)
            ) {
              void get().confirmAllProposals();
            }
            break;
          }

          case "error": {
 // HTTP 级错误（fetchSSE 在非 2xx / 网络失败时补发）：错误条 + 输入恢复
            const frame = asRecord(data);
            const code = typeof frame?.code === "string" ? frame.code : "";
            const message = typeof frame?.message === "string" ? frame.message : "";
            patchStreamMessage(streamMsgId, (m) =>
              m.thinkingStreaming === true ? { ...m, thinkingStreaming: false } : m,
            );
            currentStreamMsgId = null;
            set({
              streaming: false,
              statusNote: null,
              streamError: describeStreamError(code, message),
              // 会话已不存在（他处删除/文件被外部删除）：丢掉会话身份，下一条消息新建会话
              ...(code === "SESSION_NOT_FOUND" ? { currentSessionId: null } : {}),
            });
            // 分支轮：HTTP 失败回滚到发送前快照（旧回答不凭空消失）
            options.onHttpError?.();
            break;
          }
        }
      },
      onTimeout: () => {
 // 60s 无任何事件（半开连接兜底）：横幅「上次会话已取消」+ 清空未确认提案
 // 身份守卫：done 后微窗口内新发一轮时旧流已过期，其超时回调不得污染新流
        if (currentStreamMsgId !== streamMsgId) return;
        patchStreamMessage(streamMsgId, (m) =>
          m.thinkingStreaming === true ? { ...m, thinkingStreaming: false } : m,
        );
        currentStreamMsgId = null;
        cancelProposalBatch();
        set({ streaming: false, disconnected: true, proposals: [], streamTools: [], statusNote: null });
      },
      onEnd: () => {
 // 流正常关闭（服务端 EOF / error 事件终止）：幂等收尾（agent_end/error 已复位 streaming）
 // 身份守卫：同上——旧流的 onEnd 不得复位新流的 streaming / 清空新流身份
        if (currentStreamMsgId !== streamMsgId) return;
        patchStreamMessage(streamMsgId, (m) =>
          m.thinkingStreaming === true ? { ...m, thinkingStreaming: false } : m,
        );
        currentStreamMsgId = null;
        set((s) => (s.streaming ? { streaming: false, statusNote: null } : {}));
      },
    });
  };

  return {
    sessions: null,
    sessionsLoading: false,
    sessionsError: null,
    currentSessionId: null,
    messages: [],
    messagesLoading: false,
    leafId: null,
    activeLeafId: null,
    branchPoints: [],
    previewLeafId: null,
    previewContinuable: false,
    continuingFromLeafId: null,

    loadSessions: async () => {
 // 并发防抖：已在加载中则跳过（订阅切换项目时先复位 loading 再调用，不受此限）
      if (get().sessionsLoading) return;
      const seq = ++loadSeq;
      set({ sessionsLoading: true });
      try {
        const sessions = await listSessions();
        if (seq !== loadSeq) return; // 请求期间项目已切换，旧列表作废
        set({ sessions, sessionsError: null });
 // 自动激活最近会话：刷新页面/切项目后 currentSessionId 为 null，若列表非空则激活 sessions[0]
 // （服务端按最后活动倒序返回）。守卫：空列表不激活；已有 currentSessionId 不覆盖
        if (get().currentSessionId === null && sessions.length > 0) {
          get().setCurrentSession(sessions[0].id);
        }
      } catch (err) {
        if (seq !== loadSeq) return;
        const code = err instanceof ApiError ? err.code : "CLIENT_NETWORK_ERROR";
        set({ sessions: null, sessionsError: code });
      } finally {
        if (seq === loadSeq) set({ sessionsLoading: false });
      }
    },

    setCurrentSession: (id) => {
 // 同 id 重复点击（下拉点当前会话项）：直接返回，不重载历史、不清 focusContext（避免闪屏）
      if (id === get().currentSessionId) return;
      cancelProposalBatch();
 // 切换会话：作废在途消息请求 + 中止在途流 + 清空消息与瞬态（旧会话的流事件不得污染新视图）
      msgSeq++;
      abortCurrentStream?.();
      abortCurrentStream = null;
      currentStreamMsgId = null;
      lastSentText = null;
      resetBranchAlignment();
      branchRefreshPending = false;
      set({
        currentSessionId: id,
        messages: [],
        messagesLoading: false,
        leafId: null,
        activeLeafId: null,
        branchPoints: [],
        previewLeafId: null,
        previewContinuable: false,
        continuingFromLeafId: null,
        streaming: false,
        streamError: null,
        statusNote: null,
        disconnected: false,
        focusContext: null,
        proposals: [],
        streamTools: [],
        lastToolDetails: null,
 // 瞬时运行态：旧会话的占用 / 账目 / 速度不得残留到新视图
        contextUsage: null,
        usage: null,
        speed: null,
      });
      if (id !== null) void get().loadMessages(id); // 恢复历史（fire-and-forget，失败静默 → 空态）
    },

    newSession: () => {
 // 作废在途会话列表请求：点「新会话」时若 loadSessions 在途，其响应不得触发自动激活
      loadSeq++;
      get().setCurrentSession(null);
    },

    clearSessions: () => {
      cancelProposalBatch();
      loadSeq++; // 作废在途列表请求
      msgSeq++; // 作废在途消息请求
      abortCurrentStream?.(); // 中止在途 SSE 流（切项目后旧流事件不得污染新状态）
      abortCurrentStream = null;
      currentStreamMsgId = null;
      lastSentText = null;
      resetBranchAlignment();
      branchRefreshPending = false;
      set({
        sessions: null,
        sessionsLoading: false,
        sessionsError: null,
        currentSessionId: null,
        messages: [],
        messagesLoading: false,
        leafId: null,
        activeLeafId: null,
        branchPoints: [],
        previewLeafId: null,
        previewContinuable: false,
        continuingFromLeafId: null,
        streaming: false,
        streamError: null,
        statusNote: null,
        disconnected: false,
        focusContext: null,
        proposals: [],
        streamTools: [],
        lastToolDetails: null,
        contextUsage: null,
        usage: null,
        speed: null,
      });
    },

    deleteSession: async (sessionId) => {
      try {
        await deleteChatSession(sessionId);
      } catch (err) {
 // apiFetch 只抛 ApiError（code 透传服务端 ErrorCode）；非 ApiError 属理论不可达，按网络错误兜底
        const code = err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR;
        const message = err instanceof Error ? err.message : "网络请求失败";
        if (code === "SESSION_NOT_FOUND") {
          // 目标已不存在（他处已删/文件被外部删除）：刷新列表对齐 UI，不抛（对话框可关）
          useUiStore.getState().showToast("会话不存在，已刷新列表", "error");
          await get().loadSessions();
          return;
        }
        if (code === "SESSION_BUSY") {
          // 在途生成中：列表不变、保留条目（服务端 409 兜底；UI 侧菜单项已按 streaming 禁用）
          useUiStore.getState().showToast("该会话正在生成中，请稍后再删", "error");
        } else {
          useUiStore.getState().showError(code, message);
        }
        throw err instanceof Error ? err : new Error(message); // 抛回：确认框保持打开并显示错误
      }
 // 成功：列表移除；当前会话被删 → 回「新会话」（清空消息区与瞬态，但不影响列表）
      set((s) => ({
        sessions: s.sessions === null ? null : s.sessions.filter((x) => x.id !== sessionId),
      }));
      if (get().currentSessionId === sessionId) get().newSession();
      // 会话是纯本地目录（不进备份/云端）：删除只陈述本机结果，没有跨机器传播
      useUiStore.getState().showToast("会话已删除");
    },

    loadMessages: async (sessionId, leaf) => {
      const seq = ++msgSeq;
      set({ messagesLoading: true });
      try {
        const res =
          leaf === undefined
            ? await getSessionMessages(sessionId)
            : await getSessionMessages(sessionId, leaf);
        if (seq !== msgSeq) return; // 请求期间已切会话/项目，旧响应作废
        resetBranchAlignment(); // 权威历史重载：视图改用服务端 id，展示别名不得跨视图残留
 // 响应条目不含 sessionId：补全为 ChatMessageView（组件渲染与思维链按需拉取用）
        const messages: ChatMessageView[] = res.messages.map((m) => ({
          ...m,
          sessionId: res.sessionId,
        }));
 // 历史账目：整会话视图重载 ⇒ 本次响应为准（非法/缺失 → null，不保留上一个会话的值）；
 // 占用只带窗口（服务端不重建占用 ⇒ tokens/percent 为 null = 未知态，UI 渲染 `? · 窗口`）；
 // 速度无历史样本（时序不落盘）⇒ 恒 null。取键与写入都待在 `seq` 守卫内（旧响应不得污染新视图）
        const usage = parseChatUsage(res.usage);
        const contextUsage = parseContextUsage(res.contextUsage);
        const leafId = res.leafId ?? null;
        const activeLeafId = res.activeLeafId ?? null;
        const branchPoints = res.branchPoints ?? [];
        // 预览态 = 本次投影叶子与会话活动叶子不同；回到活动分支时自动收起提示条
        const previewLeafId =
          leafId !== null && activeLeafId !== null && leafId !== activeLeafId ? leafId : null;
        branchRefreshPending = false;
        set({
          messages,
          contextUsage,
          usage,
          speed: null,
          leafId,
          activeLeafId,
          branchPoints,
          previewLeafId,
          previewContinuable: leaf === undefined ? false : get().previewContinuable,
          continuingFromLeafId: null,
        });
      } catch (err) {
        if (seq !== msgSeq) return;
        if (leaf !== undefined) {
          // 预览失败：保留当前视图（不要用空列表把活动分支冲掉），错误交给同一错误条
          const code = err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR;
          const message = err instanceof Error ? err.message : "预览旧分支失败";
          set({ streamError: describeStreamError(code, message) });
          return;
        }
        set({
          messages: [],
          usage: null,
          speed: null,
          branchPoints: [],
          leafId: null,
          activeLeafId: null,
          previewLeafId: null,
          previewContinuable: false,
          continuingFromLeafId: null,
        }); // 加载失败静默 → 空态引导语（账目/分支一并清）
      } finally {
        if (seq === msgSeq) set({ messagesLoading: false });
      }
    },

    openBranchPreview: (leafId, continuable) => {
      const sessionId = get().currentSessionId;
      if (sessionId === null || get().streaming || get().messagesLoading) return;
      set({ previewContinuable: continuable });
      void get().loadMessages(sessionId, leafId);
    },

    closeBranchPreview: () => {
      const sessionId = get().currentSessionId;
      if (sessionId === null || get().previewLeafId === null) return;
      set({ previewContinuable: false });
      void get().loadMessages(sessionId);
    },

    continueFromPreview: () => {
      const previewLeafId = get().previewLeafId;
      if (previewLeafId === null || get().streaming || get().messagesLoading || !get().previewContinuable) return;
      set({ continuingFromLeafId: previewLeafId });
    },

    cancelBranchContinue: () => {
      const sessionId = get().currentSessionId;
      if (sessionId === null || get().continuingFromLeafId === null) return;
      set({ continuingFromLeafId: null });
      void get().loadMessages(sessionId);
    },

    refreshBranches: async () => {
      const sessionId = get().currentSessionId;
      if (sessionId === null) return;
      const seq = msgSeq; // 与消息装载共用竞态代次：视图变了，旧分支元数据不得回写
      try {
        const res = await getSessionBranches(sessionId);
        if (seq !== msgSeq || get().currentSessionId !== sessionId || get().previewLeafId !== null) {
          return;
        }
        set({
          leafId: res.leafId ?? null,
          activeLeafId: res.activeLeafId ?? null,
          branchPoints: applyBranchAlignment(res.branchPoints ?? []),
        });
      } catch {
        // 分支元数据是辅助信息：刷新失败保留旧旁支，不打断对话（真正的分支动作错误在开流前已报）
      }
    },

    streaming: false,
    streamError: null,
    setStreamError: (err) => set({ streamError: err }),
    statusNote: null,

    focusContext: null,
    setFocusContext: (ctx) => set({ focusContext: ctx }),
    clearFocusContext: () => set({ focusContext: null }),
    contextUsage: null,
    usage: null,
    speed: null,
    focusInputSeq: 0,
    requestFocusInput: () => set((s) => ({ focusInputSeq: s.focusInputSeq + 1 })),

    disconnected: false,
    setDisconnected: (v) => set({ disconnected: v }),

    proposals: [],
    proposalBatchRunning: false,
    streamTools: [],
    lastToolDetails: null,

    sendMessage: (text, sentContext) => {
      const {
        streaming,
        messagesLoading,
        currentSessionId,
        focusContext,
        messages,
        previewLeafId,
        continuingFromLeafId,
      } = get();
      const trimmed = text.trim();
 // 空文本 / 已在生成中 / 历史加载中：忽略（输入区与按钮在 UI 层已禁用，此处为状态层防御；
 // 加载中拒绝：乐观消息会被 loadMessages 的 set({ messages }) 整体覆盖、流式 delta 静默丢弃）
      if (!trimmed || streaming || messagesLoading) return;
 // 预览态只读：未点「从这条分支继续」时不允许发送（UI 已禁用 composer，这里兜底）
      if (previewLeafId !== null && continuingFromLeafId === null) return;
 // 防御性终止旧流（正常流程中 sendMessage 前不会有在途流）
      abortCurrentStream?.();
      abortCurrentStream = null;
      cancelProposalBatch();

      const branchFrom = continuingFromLeafId;
      const snapshot = messages; // branch_from 的 HTTP 失败回滚点（无分支时不用）
 // 乐观追加 user 消息 + AI 流式占位（临时 id；切换会话重载历史后得到真实 id）
      const now = new Date().toISOString();
      const sessionId = currentSessionId ?? "";
      const userId = `local-${++clientMsgSeq}`;
      const streamMsgId = `local-${++clientMsgSeq}`;
      currentStreamMsgId = streamMsgId;
      lastSentText = trimmed;
      set((s) => ({
        messages: [
          ...s.messages,
          {
            id: userId,
            sessionId,
            role: "user",
            content: trimmed,
            createdAt: now,
          },
          { id: streamMsgId, sessionId, role: "assistant", content: "", createdAt: now },
        ],
        streaming: true,
        streamError: null,
        statusNote: null,
        disconnected: false,
        proposals: [], // 新一轮生成：清空上一轮遗留提案（瞬态）
        streamTools: [],
      }));

 // 请求体（POST /chat）：新会话不带 session_id；本次显式给的 context 优先于 focus 小条的
 //（两者不同时携带：显式 context 只描述「这一次发送的对象」）。branch_from 与 context 可同现
 //（它是新消息，不是重跑旧消息；服务端只禁止与 branch / 一次性 context 同给）。
      const context = sentContext ?? focusContext ?? null;
      const body: SendChatMessageBody = { message: trimmed };
      if (currentSessionId) body.session_id = currentSessionId;
      if (context) body.context = context;
      if (branchFrom !== null) {
        body.branch_from = branchFrom;
        // 新消息通常挂在旧分支末端下（不是 branchPoint）；仅当末端是未回答提问时才成为兄弟。
        // 服务端回来后再按「最后一条 branchPoint 的 alternatives 是否含目标叶子」确认对齐。
        pendingBranchAlign = { kind: "branch_from", localId: userId, leafId: branchFrom };
        branchRefreshPending = true;
      }

      startChatStream({
        streamMsgId,
        body,
        onHttpError:
          branchFrom === null
            ? undefined
            : () => {
                set({ messages: snapshot });
                pendingBranchAlign = null;
                branchRefreshPending = false;
              },
      });
    },

    regenerateLast: () => {
      const { streaming, messagesLoading, messages, currentSessionId, previewLeafId } = get();
      if (streaming || messagesLoading || currentSessionId === null || previewLeafId !== null) return;
      let index = messages.length - 1;
      while (index >= 0 && messages[index]?.role !== "assistant") index -= 1;
      if (index < 0) return;
      // 新 user 消息由服务端重跑生成、与旧 user 成兄弟；当前视图保留的是那条 user 气泡
      let userIndex = index - 1;
      while (userIndex >= 0 && messages[userIndex]?.role !== "user") userIndex -= 1;
      const alignUserId = userIndex >= 0 ? messages[userIndex].id : null;
      abortCurrentStream?.();
      abortCurrentStream = null;
      cancelProposalBatch();
      const snapshot = messages;
      const streamMsgId = `local-${++clientMsgSeq}`;
      currentStreamMsgId = streamMsgId;
      const now = new Date().toISOString();
      set({
        // 截断到该条之前（user 气泡保留）；服务端从最后一轮 user 消息重新开始，旧回答留档
        messages: [
          ...messages.slice(0, index),
          { id: streamMsgId, sessionId: currentSessionId, role: "assistant", content: "", createdAt: now },
        ],
        streaming: true,
        streamError: null,
        statusNote: null,
        disconnected: false,
        proposals: [],
        streamTools: [],
      });
      if (alignUserId !== null) {
        pendingBranchAlign = { kind: "last", localId: alignUserId };
        branchRefreshPending = true;
      }
      startChatStream({
        streamMsgId,
        body: { message: "", session_id: currentSessionId, branch: "regenerate" },
        onHttpError: () => {
          set({ messages: snapshot });
          pendingBranchAlign = null;
          branchRefreshPending = false;
        },
      });
    },

    editLastUser: (text) => {
      const { streaming, messagesLoading, messages, currentSessionId, previewLeafId } = get();
      const trimmed = text.trim();
      if (
        trimmed === "" ||
        streaming ||
        messagesLoading ||
        currentSessionId === null ||
        previewLeafId !== null
      ) {
        return;
      }
      let index = messages.length - 1;
      while (index >= 0 && messages[index]?.role !== "user") index -= 1;
      if (index < 0) return;
      // 与原文相同：不分支、不发请求（编辑框里只是改了空格也算没改）
      if (messages[index]?.content?.trim() === trimmed) return;
      abortCurrentStream?.();
      abortCurrentStream = null;
      cancelProposalBatch();
      const snapshot = messages;
      const streamMsgId = `local-${++clientMsgSeq}`;
      const userId = `local-${++clientMsgSeq}`;
      currentStreamMsgId = streamMsgId;
      lastSentText = trimmed;
      pendingBranchAlign = { kind: "last", localId: userId };
      branchRefreshPending = true;
      const now = new Date().toISOString();
      set({
        // 截断该条 user 及其后的全部消息；服务端从最后一轮 user 消息之前重新开始，旧回答留档
        messages: [
          ...messages.slice(0, index),
          { id: userId, sessionId: currentSessionId, role: "user", content: trimmed, createdAt: now },
          { id: streamMsgId, sessionId: currentSessionId, role: "assistant", content: "", createdAt: now },
        ],
        streaming: true,
        streamError: null,
        statusNote: null,
        disconnected: false,
        proposals: [],
        streamTools: [],
      });
      startChatStream({
        streamMsgId,
        body: { message: trimmed, session_id: currentSessionId, branch: "edit" },
        onHttpError: () => {
          set({ messages: snapshot });
          pendingBranchAlign = null;
          branchRefreshPending = false;
        },
      });
    },

    resendLast: () => {
      const { messages, streaming } = get();
      if (streaming || !lastSentText) return;
 // 断连残留清理：无条件移除尾部 assistant（断连语义 = 整轮取消，半截回答一并丢弃），
 // 再移除与重发文本相同的最后一条 user 消息（避免重复气泡）
      let next = messages;
      const last = next[next.length - 1];
      if (last?.role === "assistant") next = next.slice(0, -1);
      const lastUser = next[next.length - 1];
      if (lastUser?.role === "user" && lastUser.content === lastSentText) next = next.slice(0, -1);
      set({ messages: next });
      get().sendMessage(lastSentText);
    },

    stopStreaming: () => {
 // 顺序敏感（DESIGN.md `chat-stop`）：
 // ① 折叠思考块必须排在 ③ 之前——清掉 `currentStreamMsgId` 后身份守卫会挡掉自己这次 patch，
 //    `thinkingStreaming` 就永久停在 true（思考块常驻展开态）
 // ② 中止在途请求（服务端经断开检测走 `AgentSession.abort()`）并摘掉引用，新流才能重新挂
 // ③ 作废流身份：此后迟到帧 / onEnd / onTimeout 全被现有身份守卫挡掉，不再改写收尾后的状态
 // ④ 作废在途批量动作（服务端收尾会 `store.clear()`，本轮提案已作废）
 // ⑤ 复位运行态 + 保留 messages（半截正文不丢；重载历史以服务端落盘为准）
      if (currentStreamMsgId !== null) {
        patchStreamMessage(currentStreamMsgId, (m) =>
          m.thinkingStreaming === true ? { ...m, thinkingStreaming: false } : m,
        );
      }
      abortCurrentStream?.();
      abortCurrentStream = null;
      currentStreamMsgId = null;
      cancelProposalBatch();
      set({ streaming: false, statusNote: "已停止生成", proposals: [], streamTools: [] });
      // 本轮不会收到 agent_end（流已关）：分支动作的旁支刷新在客户端收尾
      if (branchRefreshPending) {
        branchRefreshPending = false;
        void get().refreshBranches();
      }
    },

    confirmProposal: async (proposalId) => {
      const outcome = await runProposalAction(proposalId, confirmProposalApi, "confirmed");
 // 数据变更信号：确认 = 服务端写库成功，通知中栏页面重拉；拒绝不改数据不触发
      if (outcome.status === "confirmed") useUiStore.getState().notifyDataChanged();
      else if (outcome.status === "error") {
        useUiStore.getState().showToast(outcome.message ?? "", "error");
      }
    },
    rejectProposal: async (proposalId) => {
      const outcome = await runProposalAction(proposalId, rejectProposalApi, "rejected");
      if (outcome.status === "error") {
        useUiStore.getState().showToast(outcome.message ?? "", "error");
      }
    },
    confirmAllProposals: () => runProposalBatch(confirmProposalApi, "confirmed"),
    rejectAllProposals: () => runProposalBatch(rejectProposalApi, "rejected"),
  };
});

// 项目切换联动：仅在 config.id 真正变化时动作——null → id（打开）清空并加载新列表；
// id → null（关闭）/ id → id'（直接切项目）清空（关闭不请求）。
// 模块加载即订阅；订阅回调不抛错（loadSessions 内部已 catch），不影响 project store 使用者
let prevProjectId: string | null = useProjectStore.getState().config?.id ?? null;
useProjectStore.subscribe((state) => {
  const projectId = state.config?.id ?? null;
  if (projectId === prevProjectId) return;
  prevProjectId = projectId;
 // 清空会话 + 消息 + SSE 运行态（clearSessions 内部中止在途流并作废在途请求）
  useChatStore.getState().clearSessions();
  if (projectId !== null) {
    void useChatStore.getState().loadSessions();
  }
});
