// 推演生成请求（docs/api/140-api-deduction.md「生成」、DESIGN.md `deduction-page`「生成中与阻塞」）：
// 推演**没有专用生成端点** —— 走既有 `POST /chat` 并在 `context.deduction` 里带推演参数，
// 服务端注入后由 agent 调 `submit_deduction_round` 写库，结果经 `tool_execution_end` 的 `details` 下发。
//
// 传输层复用 `hooks/use-sse` 的 `fetchSSE`（**仓内唯一 SSE 解析实现**）：它只管 POST + 帧解析，
// 不绑定 chat store。一次性生成因此**不碰 `useChatStore`**（不为它建聊天消息 / 会话身份），
// 也不把 chat store 改造成通用流——那会把「对话状态机」与「一次性任务」绞在一起。
// 与聊天共用服务端单在途流锁（并发会让模型调用翻倍）：生成中本页禁用生成 / 重跑，
// 反向的 409 CHAT_BUSY 经 `error` 帧 / `agent_end` 原样呈现。
import type { DeductionParams } from "@whispering233/ai-editor-shared";
import { API_BASE_PATH, DEDUCTION_CHAPTER_COUNT_MIN } from "@whispering233/ai-editor-shared";
import { fetchSSE } from "../hooks/use-sse";

/**
 * 提交工具名（唯一实现 = packages/tools 的 `deduction/submit-round.ts`；它的 `details`
 * 登记在 shared `TOOL_DETAILS_TO_CLIENT` 里才会随帧下发）。
 */
const SUBMIT_DEDUCTION_ROUND_TOOL = "submit_deduction_round";

/**
 * 客户端指令文本：真正的指令在推演内核提示词里，这句只让会话有一条 user 消息
 * （140 文档：客户端给一句固定指令即可）。固定串 ⇒ 前后缀稳定，不破坏供应商侧缓存命中。
 */
export const DEDUCTION_GENERATE_MESSAGE = "按本轮参数生成三条候选";

/**
 * 一轮参数的默认值：章数取下界 + 三格走向标签全部留空（= 让 AI 自定），其余键不传（= 不约束）。
 * 这是**页面状态的首值**：参数面板保存后由面板值覆盖它（参数随轮落档，不写 localStorage）。
 */
export function defaultDeductionParams(): DeductionParams {
  return { chapter_count: DEDUCTION_CHAPTER_COUNT_MIN, labels: [null, null, null] };
}

/**
 * 非根轮去掉故事前提：`premise` 只在「根轮 + 卷锚点 + 该卷无可见章」适用；
 * 子轮 / 非空卷的轮次快照里不该留一个不生效的键（服务端本来就不会注入它）。
 */
export function withoutDeductionPremise(params: DeductionParams): DeductionParams {
  const next = { ...params };
  delete next.premise;
  return next;
}

/** 一次生成请求的身份（`parent_candidate_id` / `replace_round_id` 二选一，或都不带 = 根轮） */
export interface DeductionGenerationRequest {
  sessionId: string;
  /** 从哪个候选继续；缺省 = 根轮 */
  parentCandidateId?: string;
  /** 重跑：要替换掉的旧轮 id（必须是叶子轮） */
  replaceRoundId?: string;
  /** 本轮参数（页面状态：参数面板保存的那份，首轮 = `defaultDeductionParams()`） */
  params: DeductionParams;
}

export interface DeductionGenerationHandlers {
  /** 服务端已写库（`details` 已确认属本推演）：调用方重拉整棵树 */
  onSubmitted: () => void;
  /** 失败 / 中止 / 超时（`message` 直接进错误条） */
  onFailed: (message: string) => void;
  /** 流结束（正常 EOF / 错误终止 / 超时；手动 abort 不触发）——调用方据此解除「生成中」 */
  onEnd?: () => void;
}

/** 帧负载归一到对象（非对象 → null，与 chat store 的 `asRecord` 同口径） */
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

/**
 * 发起一轮推演生成；返回值 = 中止函数（切走 / 卸载时调用，不再派发迟到帧）。
 *
 * 结果取法：`tool_execution_end` 帧里 `toolName === submit_deduction_round`、非 error，
 * 且 `result.details.session_id === 本次 sessionId`（`details` = 落库的轮次行，`session_id` 是它的字段）
 * ⇒ **本轮身份的唯一判据**。候选正文不进客户端状态：调用方据此重拉 `GET /deduction/sessions/:id`。
 */
export function startDeductionGeneration(
  request: DeductionGenerationRequest,
  handlers: DeductionGenerationHandlers,
): () => void {
  const { sessionId, parentCandidateId, replaceRoundId, params } = request;
  let submitted = false;
  let failure: string | null = null;

  return fetchSSE(`${API_BASE_PATH}/chat`, {
    body: {
      message: DEDUCTION_GENERATE_MESSAGE,
      context: {
        deduction: {
          session_id: sessionId,
          ...(parentCandidateId === undefined ? {} : { parent_candidate_id: parentCandidateId }),
          ...(replaceRoundId === undefined ? {} : { replace_round_id: replaceRoundId }),
          params,
        },
      },
    },
    onEvent: (event, data) => {
      const frame = asRecord(data);
      if (event === "tool_execution_end") {
        if (frame?.toolName !== SUBMIT_DEDUCTION_ROUND_TOOL || frame.isError === true) return;
        const details = asRecord(asRecord(frame.result)?.details);
        if (details?.session_id !== sessionId || submitted) return;
        submitted = true;
        handlers.onSubmitted();
        return;
      }
      if (event === "agent_end") {
        // 失败 / 中止只在 agent_end 的 stopReason 上（流内业务错误没有 error 帧）
        if (frame?.stopReason === "error") {
          const detail = typeof frame.errorMessage === "string" ? frame.errorMessage : "";
          failure = detail === "" ? "模型调用失败" : detail;
        } else if (frame?.stopReason === "aborted") {
          failure = "推演已中止";
        }
        return;
      }
      if (event === "error") {
        // fetchSSE 合成的传输级失败（非 2xx / 网络层）：{ code, message }
        failure = typeof frame?.message === "string" ? frame.message : "网络请求失败";
      }
    },
    onTimeout: () => {
      failure = "推演请求超时，已断开";
      handlers.onFailed(failure);
    },
    onEnd: () => {
      if (!submitted) handlers.onFailed(failure ?? "本轮没有产出候选，请重试");
      handlers.onEnd?.();
    },
  });
}