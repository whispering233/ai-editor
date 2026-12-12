import type { DeductionParams } from "@whispering233/ai-editor-shared";
import { API_BASE_PATH, DEDUCTION_CHAPTER_COUNT_MIN } from "@whispering233/ai-editor-shared";
import { fetchSSE } from "../hooks/use-sse";

const SUBMIT_DEDUCTION_ROUND_TOOL = "submit_deduction_round";

export const DEDUCTION_GENERATE_MESSAGE = "按本轮参数生成三条候选";

export function defaultDeductionParams(): DeductionParams {
  return { chapter_count: DEDUCTION_CHAPTER_COUNT_MIN, labels: [null, null, null] };
}

export function withoutDeductionPremise(params: DeductionParams): DeductionParams {
  const next = { ...params };
  delete next.premise;
  return next;
}

export interface DeductionGenerationRequest {
  sessionId: string;
  parentCandidateId?: string;
  replaceRoundId?: string;
  params: DeductionParams;
}

export interface DeductionGenerationHandlers {
  onSubmitted: () => void;
  onFailed: (message: string) => void;
  onEnd?: () => void;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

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
        if (frame?.stopReason === "error") {
          const detail = typeof frame.errorMessage === "string" ? frame.errorMessage : "";
          failure = detail === "" ? "模型调用失败" : detail;
        } else if (frame?.stopReason === "aborted") {
          failure = "推演已中止";
        }
        return;
      }
      if (event === "error") {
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