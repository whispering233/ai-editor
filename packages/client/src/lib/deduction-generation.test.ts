// 推演生成请求（lib/deduction-generation）的接线测试：请求体 + 结果帧认领判据 + 失败文案。
// `fetchSSE` 是传输层（真 SSE 解析由 hooks/use-sse 自己覆盖），这里按 chat store 测试的既有做法整体
// mock，只驱动 onEvent / onEnd 回调。本文件是 `.test.ts`（不进 `pnpm typecheck`，同其余 wiring 测试）。
import { describe, expect, it, vi } from "vitest";
import { API_BASE_PATH, DEDUCTION_CHAPTER_COUNT_MIN } from "@whispering233/ai-editor-shared";
import { fetchSSE } from "../hooks/use-sse";
import type { SSEOptions } from "../hooks/use-sse";
import {
  DEDUCTION_GENERATE_MESSAGE,
  defaultDeductionParams,
  startDeductionGeneration,
  withoutDeductionPremise,
} from "./deduction-generation";

vi.mock("../hooks/use-sse", () => ({ fetchSSE: vi.fn(() => () => {}) }));

const mocked = vi.mocked(fetchSSE);

/** 最近一次请求的 options（store 会传齐回调；用例内驱动它） */
function lastOptions(): SSEOptions {
  const calls = mocked.mock.calls;
  return calls[calls.length - 1][1];
}

/** POST /chat 的请求体（本模块自己拼的那一段） */
interface ChatBody {
  message: string;
  context: { deduction: Record<string, unknown> };
}

function lastBody(): ChatBody {
  return lastOptions().body as ChatBody;
}

/** 一次请求的本轮参数（页面状态的取值；用例默认用首值） */
const PARAMS = defaultDeductionParams();

/** 提交帧（`details` = 落库的轮次行：`session_id` 是它的字段） */
function submitFrame(sessionId: string, isError = false): Record<string, unknown> {
  return {
    toolCallId: "call-1",
    toolName: "submit_deduction_round",
    isError,
    result: { details: { id: "dr-1", session_id: sessionId } },
  };
}

/** 建一套桩回调（生成成功 / 失败 / 结束各自的计数） */
function harness() {
  const submitted: number[] = [];
  const failed: string[] = [];
  let ended = 0;
  return {
    submitted,
    failed,
    get ended() {
      return ended;
    },
    handlers: {
      onSubmitted: () => submitted.push(1),
      onFailed: (message: string) => failed.push(message),
      onEnd: () => {
        ended += 1;
      },
    },
  };
}

describe("defaultDeductionParams（页面状态的首值：参数面板保存后由面板值覆盖）", () => {
  it("章数 = 常量下界；三格走向标签全部留空（= 让 AI 自定），其余键不传", () => {
    expect(defaultDeductionParams()).toEqual({
      chapter_count: DEDUCTION_CHAPTER_COUNT_MIN,
      labels: [null, null, null],
    });
  });
});

describe("startDeductionGeneration · 请求体", () => {
  it("POST /chat + context.deduction（根轮：不带 parent_candidate_id / replace_round_id）", () => {
    mocked.mockClear();
    startDeductionGeneration({ sessionId: "dd-1", params: PARAMS }, harness().handlers);
    expect(mocked).toHaveBeenCalledTimes(1);
    expect(mocked.mock.calls[0][0]).toBe(`${API_BASE_PATH}/chat`);
    expect(lastBody()).toEqual({
      message: DEDUCTION_GENERATE_MESSAGE,
      context: {
        deduction: {
          session_id: "dd-1",
          params: { chapter_count: DEDUCTION_CHAPTER_COUNT_MIN, labels: [null, null, null] },
        },
      },
    });
  });

  it("本轮参数原样下发（页面状态 → 请求体，生成层不再自己造默认值）", () => {
    mocked.mockClear();
    startDeductionGeneration(
      {
        sessionId: "dd-1",
        params: {
          chapter_count: 4,
          goal: "让他付出代价",
          forbidden: "不要用失忆梗",
          tension: "high",
          function: "turn",
          labels: ["错失良机", null, "孤注一掷"],
        },
      },
      harness().handlers,
    );
    expect(lastBody().context.deduction.params).toEqual({
      chapter_count: 4,
      goal: "让他付出代价",
      forbidden: "不要用失忆梗",
      tension: "high",
      function: "turn",
      labels: ["错失良机", null, "孤注一掷"],
    });
  });

  it("续推 / 重跑：带上 parent_candidate_id 与 replace_round_id 的身份", () => {
    mocked.mockClear();
    startDeductionGeneration(
      { sessionId: "dd-1", parentCandidateId: "dc-9", replaceRoundId: "dr-9", params: PARAMS },
      harness().handlers,
    );
    expect(lastBody().context.deduction).toMatchObject({
      session_id: "dd-1",
      parent_candidate_id: "dc-9",
      replace_round_id: "dr-9",
    });
  });
});

describe("startDeductionGeneration · 结果帧认领", () => {
  it("submit_deduction_round 的 details 属本推演 → onSubmitted 一次（重帧只认一次）", () => {
    mocked.mockClear();
    const h = harness();
    startDeductionGeneration({ sessionId: "dd-1", params: PARAMS }, h.handlers);
    const { onEvent, onEnd } = lastOptions();
    onEvent("tool_execution_end", submitFrame("dd-1"));
    onEvent("tool_execution_end", submitFrame("dd-1"));
    expect(h.submitted).toHaveLength(1);
    onEnd?.();
    expect(h.ended).toBe(1);
    expect(h.failed).toEqual([]);
  });

  it("别家推演的 details / 工具报错 / 别的工具 → 都不认领", () => {
    mocked.mockClear();
    const h = harness();
    startDeductionGeneration({ sessionId: "dd-1", params: PARAMS }, h.handlers);
    const { onEvent } = lastOptions();
    onEvent("tool_execution_end", submitFrame("dd-2"));
    onEvent("tool_execution_end", submitFrame("dd-1", true));
    onEvent("tool_execution_end", {
      toolCallId: "call-2",
      toolName: "get_outline",
      isError: false,
      result: { details: { session_id: "dd-1" } },
    });
    expect(h.submitted).toEqual([]);
  });
});

describe("startDeductionGeneration · 失败与中止", () => {
  it("agent_end 的 stopReason=error → 错误条带服务端原文", () => {
    mocked.mockClear();
    const h = harness();
    startDeductionGeneration({ sessionId: "dd-1", params: PARAMS }, h.handlers);
    const { onEvent, onEnd } = lastOptions();
    onEvent("agent_end", { stopReason: "error", errorMessage: "模型调用失败：限流" });
    onEnd?.();
    expect(h.failed).toEqual(["模型调用失败：限流"]);
  });

  it("stopReason=aborted → 「推演已中止」；无失败信息 → 「本轮没有产出候选」", () => {
    mocked.mockClear();
    const aborted = harness();
    startDeductionGeneration({ sessionId: "dd-1", params: PARAMS }, aborted.handlers);
    const first = lastOptions();
    first.onEvent("agent_end", { stopReason: "aborted" });
    first.onEnd?.();
    expect(aborted.failed).toEqual(["推演已中止"]);

    const silent = harness();
    startDeductionGeneration({ sessionId: "dd-1", params: PARAMS }, silent.handlers);
    lastOptions().onEnd?.();
    expect(silent.failed).toEqual(["本轮没有产出候选，请重试"]);
  });

  it("传输级 error 帧（fetchSSE 合成）→ 错误条带其 message", () => {
    mocked.mockClear();
    const h = harness();
    startDeductionGeneration({ sessionId: "dd-1", params: PARAMS }, h.handlers);
    const { onEvent, onEnd } = lastOptions();
    onEvent("error", { code: "CHAT_BUSY", message: "当前项目已有在途生成" });
    onEnd?.();
    expect(h.failed).toEqual(["当前项目已有在途生成"]);
  });

  it("超时：onTimeout 直接报错（fetchSSE 之后不再触发 onEnd）", () => {
    mocked.mockClear();
    const h = harness();
    startDeductionGeneration({ sessionId: "dd-1", params: PARAMS }, h.handlers);
    lastOptions().onTimeout?.();
    expect(h.failed).toHaveLength(1);
    expect(h.failed[0]).toContain("超时");
  });
});
describe("withoutDeductionPremise（非根轮去掉前提）", () => {
  it("删除 premise，其余参数原样保留；不改原对象", () => {
    const params = { ...defaultDeductionParams(), premise: "少年在末世醒来", goal: "活下去" };
    const next = withoutDeductionPremise(params);
    expect(next).not.toHaveProperty("premise");
    expect(next.goal).toBe("活下去");
    expect(next.labels).toEqual(params.labels);
    expect(params.premise).toBe("少年在末世醒来"); // 原对象不变
  });
});
