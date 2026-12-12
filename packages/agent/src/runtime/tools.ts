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

export interface ProposalPayload {
  proposal_id: string;
  type: string;
  preview: Record<string, unknown>;
}

export interface ProposalSinkInput {
  toolName: string;
  toolCallId: string;
  params: unknown;
  result: unknown;
  toolContext: ToolContext;
}

export type ProposalSink = (input: ProposalSinkInput) => ProposalPayload | undefined;

export interface CreateCustomToolsOptions {
  toolContext: ToolContext;
  kind: WorkspaceKind;
  purpose?: SessionPurpose;
  includeTools?: readonly string[];
  proposalSink?: ProposalSink;
}

const requiredOptionKeys = ["toolContext", "kind"] as const satisfies readonly RequiredKeys<CreateCustomToolsOptions>[];

type RequiredKeys<T> = { [K in keyof T]-?: undefined extends T[K] ? never : K }[keyof T];

function assertRequiredOptions(options: CreateCustomToolsOptions): void {
  const provided: Partial<CreateCustomToolsOptions> = options;
  const missing = requiredOptionKeys.filter((key) => provided[key] === undefined);
  if (missing.length > 0) {
    throw new Error(`createCustomTools: 缺少必填入参 ${missing.join(" / ")}（工具集按工作区类型收窄，不接受缺省）`);
  }
}

function proposalAckText(payload: ProposalPayload): string {
  const summary = payload.preview.summary;
  const summaryText = typeof summary === "string" && summary !== "" ? `${summary}；` : "";
  return `提案已发出（proposal_id=${payload.proposal_id}）：${summaryText}需用户确认后才会生效；确认前不要假设任何修改已发生。`;
}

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

function isDeductionRuntime(options: CreateCustomToolsOptions): boolean {
  return options.toolContext.deduction !== undefined;
}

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

export function createCustomTools(options: CreateCustomToolsOptions): PiToolDefinition[] {
  assertRequiredOptions(options);
  const purpose = options.purpose ?? DEFAULT_SESSION_PURPOSE;
  assertSessionPurposeMatchesToolContext({ purpose, toolContext: options.toolContext });
  const allow = options.includeTools === undefined ? null : new Set(options.includeTools);
  return listTools()
    .filter((tool) => allow === null || allow.has(tool.name))
    .filter((tool) => isToolScopeRegistered(options.kind, tool.scope))
    .filter((tool) => purpose !== "deduction" || tool.permission === TOOL_PERMISSION.AUTO)
    .filter((tool) => tool.deductionExclusive !== true || isDeductionRuntime(options))
    .filter((tool) => tool.annotationExclusive !== true || options.toolContext.annotationReview !== undefined)
    .map((tool) => toPiTool(tool, options));
}
