import { validateToolArguments, type JsonObject } from "@earendil-works/pi-ai";
import type { Static, TSchema } from "typebox";
import { TOOL_SCOPES, type ToolPermission, type ToolScope } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "./context.js";

export interface ToolDefinition<TSchema_ extends TSchema = TSchema> {
  name: string;
  description: string;
  parameters: TSchema_;
  permission: ToolPermission;
  scope: ToolScope;
  run(ctx: ToolContext, args: Static<TSchema_>, signal?: AbortSignal): ToolRunResult;
  deductionExclusive?: boolean;
  annotationExclusive?: boolean;
}

export interface ToolAckResult<TDetails> {
  ack: string;
  details: TDetails;
}

export function isToolAckResult(value: unknown): value is ToolAckResult<unknown> {
  return typeof value === "object" && value !== null && "ack" in value && "details" in value;
}

export type ToolRunResult =
  | ToolAckResult<unknown>
  | ReadonlyArray<unknown>
  | object
  | string
  | number
  | boolean
  | null;

export function validateToolArgs<TSchema_ extends TSchema>(
  def: ToolDefinition<TSchema_>,
  args: unknown,
): Static<TSchema_> {
  return validateToolArguments(
    { name: def.name, description: def.description, parameters: def.parameters },
    {
      type: "toolCall",
      id: `validate_${def.name}`,
      name: def.name,
      arguments: (args ?? {}) as JsonObject,
    },
  );
}

const registry = new Map<string, ToolDefinition>();

export function registerTool(def: ToolDefinition): void {
  if (typeof def.name !== "string" || def.name.trim() === "") {
    throw new Error("registerTool: 工具名必须为非空字符串");
  }
  if (!(TOOL_SCOPES as readonly unknown[]).includes(def.scope)) {
    throw new Error(`registerTool: 工具 ${def.name} 的 scope 非法（${String(def.scope)}）——取值见 shared TOOL_SCOPES`);
  }
  if (registry.has(def.name)) {
    throw new Error(`registerTool: 工具 ${def.name} 已注册（重复注册禁止）`);
  }
  registry.set(def.name, def);
}

export function registerTools(defs: readonly ToolDefinition[]): void {
  for (const def of defs) registerTool(def);
}

export function getTool(name: string): ToolDefinition | undefined {
  return registry.get(name);
}

export function listTools(): ToolDefinition[] {
  return [...registry.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function toolCount(): number {
  return registry.size;
}
