// pi 运行时：领域工具 → pi 工具定义（TypeBox 直通，不转换）
//
// 适配面很薄：name/label/description/parameters 直通；execute 注入 ToolContext（db/outlineDir/projectId），
// 把 tools 包的返回值文本化回填并做截断；PROPOSAL 权限工具的提案载荷走 `details`（K3 接提案仓）。
//
// 工作区过滤（2026-10）：只装配属于当前工作区 `kind` 的工具（shared `isToolScopeRegistered`）——
// 练习工作区根本没有小说工具与 `propose_*`，这是**结构性边界**（靠注册过滤，不靠提示词）。
// **会话过滤（2026-11）**：`deductionExclusive` 工具（`submit_deduction_round`）只在
// `ToolContext.deduction` 已注入时装配——同一小说工作区里的第二种会话（剧情推演）用它表达
// 「本次运行时是为某一轮推演装配的」，不另起一根轴（见 docs/design/70-deduction.md §3.2）。
// **轮次过滤（2026-12）**：`annotationExclusive` 工具（`submit_annotations`）只在
// `ToolContext.annotationReview` 已注入时装配——同一聊天会话里「这一轮是审稿」也这样表达
//（docs/design/95-annotations.md §3.2）：追问轮没有该上下文 ⇒ 工具不在工具面里。
// **装配轴 purpose（K4）**：`deduction` 用途下只注册自动权限工具（提案工具在这里没有正当用途），
// 且必须与 `ToolContext.deduction` 同时成立——不一致即装配错误，早失败。
//
// 返回值契约：tools 包返回 `ToolAckResult`（`{ ack, details }`）时，content = ack、details = details
// （信封是 tools 的返回契约，**拆分责任在这里**——`run` 只有一个返回值，tools 层无法自己拆）。
//
// 契约见 docs/api/tool-calling.md：抛错即失败（不把失败编码进 content）；提案 content 只给
// 「提案已发出」提示，预览细节在 details 里随 SSE 推给 GUI。

import type { ToolDefinition as PiToolDefinition } from "@earendil-works/pi-coding-agent";
import {
  isToolScopeRegistered,
  TOOL_PERMISSION,
  type WorkspaceKind,
} from "@whispering233/ai-editor-shared";
import {
  isToolAckResult,
  listTools,
  type ToolContext,
  type ToolDefinition as EditorToolDefinition,
} from "@whispering233/ai-editor-tools";
import { DEFAULT_SESSION_PURPOSE, type SessionPurpose } from "./system-prompt.js";
import { stringifyToolResult, truncateToolResultText } from "./tool-result.js";

/** 提案载荷（`propose_*` 工具的 details；推送前端的形态见 docs/api/80-api-chat.md） */
export interface ProposalPayload {
  proposal_id: string;
  type: string;
  preview: Record<string, unknown>;
}

/** 提案登记入参（K3 的提案仓消费：可据此重建完整 Proposal 并入仓；未接线返回 undefined） */
export interface ProposalSinkInput {
  toolName: string;
  toolCallId: string;
  /** 校验/coerce 后的工具参数（重建 Proposal 需要，与 run 内部同源） */
  params: unknown;
  /** run 的返回值（propose_* 为 `{ proposal_id, summary }`，不含预览细节） */
  result: unknown;
  toolContext: ToolContext;
}

/** 提案登记回调（K2 只留接线点，缺省 no-op；K3 接提案仓） */
export type ProposalSink = (input: ProposalSinkInput) => ProposalPayload | undefined;

export interface CreateCustomToolsOptions {
  toolContext: ToolContext;
  /**
   * 当前工作区类型（**必填**）：决定装配哪些工具（`scope` 过滤）。
   * 刻意不给缺省值——「忘了传 = 注册全量」会让收窄静默失效。
   */
  kind: WorkspaceKind;
  /**
   * 会话用途（**可选**，缺省 `chat`）：`deduction` = 剧情推演的一次性会话，只注册自动权限工具
   * （报价类 / 提案类全排除——推演不改创作数据，工具面里不存在比提示词里要求它别用可靠）。
   * 必须与 `toolContext.deduction` 同时成立，见 `assertSessionPurposeMatchesToolContext`。
   */
  purpose?: SessionPurpose;
  /**
   * 显式工具白名单（**缺省 = 不额外收窄**）：只注册名字在名单里的工具。
   * 空数组 = 零工具——行内补全会话用（`docs/design/90-inline-completion.md` §3：模型没有自查能力，
   * 上下文全靠注入段；工具声明是输入成本的大头，空名单直接砍掉这块前缀）。
   * 与既有三层过滤（`scope` / `purpose` / `deductionExclusive`）**正交**：先收窄再过滤。
   */
  includeTools?: readonly string[];
  proposalSink?: ProposalSink;
}

/** 装配入参的必填键（同一份清单做两件事：下面的编译期断言 + 运行时守卫） */
const requiredOptionKeys = ["toolContext", "kind"] as const satisfies readonly RequiredKeys<CreateCustomToolsOptions>[];

/** 必填键 = 类型上不接纳 `undefined` 的键 */
type RequiredKeys<T> = { [K in keyof T]-?: undefined extends T[K] ? never : K }[keyof T];

/**
 * 编译期防回归（本仓约定：编译期断言写 src，`*.test.ts` 不进 `pnpm typecheck`）：
 * `requiredOptionKeys` 必须恰好是入参的必填键——把 `kind` 改成可选 / 加缺省值，上面那行即报红。
 * 运行时同一份清单再拦一次：缺必填项直接抛错，**不退化为「注册全量」**。
 */
function assertRequiredOptions(options: CreateCustomToolsOptions): void {
  const provided: Partial<CreateCustomToolsOptions> = options;
  const missing = requiredOptionKeys.filter((key) => provided[key] === undefined);
  if (missing.length > 0) {
    throw new Error(`createCustomTools: 缺少必填入参 ${missing.join(" / ")}（工具集按工作区类型收窄，不接受缺省）`);
  }
}

/** 提案已发出提示（content 不含预览细节——避免模型误以为提案已生效）
 * 一句话摘要取自 preview.summary（结构化 preview 的提案没有该字段，则只给 id） */
function proposalAckText(payload: ProposalPayload): string {
  const summary = payload.preview.summary;
  const summaryText = typeof summary === "string" && summary !== "" ? `${summary}；` : "";
  return `提案已发出（proposal_id=${payload.proposal_id}）：${summaryText}需用户确认后才会生效；确认前不要假设任何修改已发生。`;
}

/** 单个领域工具 → pi 工具定义 */
function toPiTool(tool: EditorToolDefinition, options: CreateCustomToolsOptions): PiToolDefinition {
  return {
    name: tool.name,
    label: tool.name,
    description: tool.description,
    parameters: tool.parameters,
    execute: async (toolCallId, params, signal) => {
      const result: unknown = await tool.run(options.toolContext, params as never, signal);

      if (tool.permission === TOOL_PERMISSION.PROPOSAL) {
        const proposal = options.proposalSink?.({
          toolName: tool.name,
          toolCallId,
          params,
          result,
          toolContext: options.toolContext,
        });
        if (proposal !== undefined) {
          return {
            content: [{ type: "text" as const, text: proposalAckText(proposal) }],
            details: proposal,
          };
        }
      }

      // 信封返回（`ToolAckResult`）：content 只给 ack，结构化载荷走 details——
      // 用途是「details 是前端真实数据面、而正文回灌模型只会白耗上下文」的写法工具
      //（`submit_deduction_round` 的三条候选）
      if (isToolAckResult(result)) {
        return {
          content: [{ type: "text" as const, text: truncateToolResultText(result.ack) }],
          details: result.details,
        };
      }

      return {
        content: [{ type: "text" as const, text: truncateToolResultText(stringifyToolResult(result)) }],
        details: result,
      };
    },
  };
}

/**
 * 本次装配是否属于推演会话（`deductionExclusive` 工具的注册条件）：唯一判据 = 服务端是否在
 * ToolContext 上注入了推演上下文（不另起第二根轴，K4 的 `purpose` 只负责换提示词与收窄到 AUTO）。
 */
function isDeductionRuntime(options: CreateCustomToolsOptions): boolean {
  return options.toolContext.deduction !== undefined;
}

/**
 * 装配不变式：`purpose === "deduction"` ⟺ `ToolContext.deduction` 已注入。
 * 两者不一致就是装配错误，**早失败**：一半按推演收窄、一半仍是聊天的运行时只会静默产出一套
 * 错的前缀（少一个或多一个工具声明）——模型会去调一个它没有的工具，或该拿到的轮次身份根本没有。
 * 单一定义处（`createCustomTools` 与 `createProjectRuntime` 都调它，不各写一份判定）。
 */
export function assertSessionPurposeMatchesToolContext(options: {
  purpose: SessionPurpose;
  toolContext: ToolContext;
}): void {
  const isDeductionPurpose = options.purpose === "deduction";
  const hasDeductionContext = options.toolContext.deduction !== undefined;
  if (isDeductionPurpose === hasDeductionContext) return;
  throw new Error(
    isDeductionPurpose
      ? "推演会话装配缺少 toolContext.deduction：轮次身份（sessionId / params）必须由服务端本请求现读注入"
      : "toolContext.deduction 已注入但 purpose 不是 deduction：该上下文只属于推演会话，聊天会话不得携带",
  );
}

/** registry 中属于该工作区的工具 → pi 工具定义（顺序 = listTools 的稳定序） */
export function createCustomTools(options: CreateCustomToolsOptions): PiToolDefinition[] {
  assertRequiredOptions(options);
  const purpose = options.purpose ?? DEFAULT_SESSION_PURPOSE;
  assertSessionPurposeMatchesToolContext({ purpose, toolContext: options.toolContext });
  const allow = options.includeTools === undefined ? null : new Set(options.includeTools);
  return listTools()
    .filter((tool) => allow === null || allow.has(tool.name))
    .filter((tool) => isToolScopeRegistered(options.kind, tool.scope))
    // 推演会话只留自动权限工具：提案工具在这里没有正当用途（结构性边界，不靠提示词）
    .filter((tool) => purpose !== "deduction" || tool.permission === TOOL_PERMISSION.AUTO)
    .filter((tool) => tool.deductionExclusive !== true || isDeductionRuntime(options))
    // 批注工具只在带 `context.annotation_review` 的那一轮存在（追问轮 = 纯讨论，不写批注）
    .filter((tool) => tool.annotationExclusive !== true || options.toolContext.annotationReview !== undefined)
    .map((tool) => toPiTool(tool, options));
}

/** 工具参数 schema 类型（测试/调用方按需引用） */
