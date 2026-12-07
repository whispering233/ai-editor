// 工具注册表：统一工具定义结构 + 注册/查询 API + 参数校验入口
// registerTool 挂载新工具；executor 通过 getTool(name) 按名调度。
//
// 定义结构 { name, description, parameters, permission, scope, run }：
// - parameters：TypeBox 参数 schema（运行时即 JSON Schema；执行前 preflight 校验，
//   批量 tool_call 先全部校验再执行）；校验失败即抛错（executor 统一转结构化 tool_result 喂回 LLM）
// - permission：TOOL_PERMISSION.AUTO（自动）/ PROPOSAL（提案确认）两级（「工具分级」）
// - scope：ToolScope（工作区作用域）——装配层按当前工作区 `kind` 过滤（shared `isToolScopeRegistered`）；
//   **必填**：漏标 = 该工具的工作区归属未定，工具集按 kind 收窄即失效
// - run(ctx, args)：同步执行，返回 JSON 可序列化结果；抛错即失败（不把失败编码进正常 content）
//
// 注册语义：重复注册同名工具抛错（防后续切片扩展时撞名；注册表是唯一事实来源）。

import { validateToolArguments, type JsonObject, type Static, type TSchema } from "@earendil-works/pi-ai";
import { TOOL_SCOPES, type ToolPermission, type ToolScope } from "@whispering233/ai-editor-shared";
import type { ToolContext } from "./context.js";

/**
 * 工具定义（parameters 的推断类型约束 run 的 args 入参）。
 * run 声明为**方法**（而非函数属性）：方法参数双变检查——具体 schema 的
 * ToolDefinition<X> 可赋给容器默认的 ToolDefinition<TSchema>（run args 为 unknown），
 * executor 从注册表取出后先校验（validateToolArgs 返回 unknown）再执行，
 * 运行时由 parameters 兜底，类型层面双变无实际风险。
 */
export interface ToolDefinition<TSchema_ extends TSchema = TSchema> {
 /** 工具名（工具目录，如 get_entity；LLM tool_call 的 tool 字段） */
  name: string;
 /** 人类可读描述（注入 LLM 工具列表，说明用途与参数语义） */
  description: string;
 /** 参数 TypeBox schema（入参校验；`Static<>` 即 run 的 args 类型） */
  parameters: TSchema_;
 /** 权限级别（TOOL_PERMISSION.AUTO / PROPOSAL） */
  permission: ToolPermission;
 /** 工作区作用域（novel / practice / common）：装配层按当前工作区 `kind` 过滤，决定该工具是否注册 */
  scope: ToolScope;
 /**
 * 执行函数：注入 ToolContext（db/outlineDir/projectId），返回可序列化结果或抛错。
 * signal：可选取消通道（「长工具执行中检查 signal」）——分析类长任务在 executor
 * 中止在途工具时命中；同步短工具可不检查。
 * 返回值用 `ToolRunResult`（而非 `unknown`）：形状由各工具自定，由消费侧收窄，
 * 但「漏写 return / 返回不可序列化的东西」应当在这一层就被拦下。
 */
  run(ctx: ToolContext, args: Static<TSchema_>, signal?: AbortSignal): ToolRunResult;
  /**
   * 「仅推演会话可见」标记（`submit_deduction_round` 置 true）：装配层按
   * `ToolContext.deduction` 是否注入过滤——普通聊天装配里这个工具**根本不存在**
   * （能力收窄不靠提示词，见 docs/design/70-deduction.md §3.2）。
   * 刻意**不进** `ToolScope`：`scope` 按工作区 `kind` 分，推演是同一工作区里的第二种会话，
   * 给 `ToolScope` 塞第四个值会撞 shared 的三值断言。
   */
  deductionExclusive?: boolean;
  /**
   * 「仅批注审稿那一轮可见」标记（`submit_annotations` 置 true）：装配层按
   * `ToolContext.annotationReview` 是否注入过滤——同一会话的追问轮没有该上下文，
   * 工具**不存在**（追问是纯讨论，不再写批注；见 docs/design/95-annotations.md §3.2）。
   * 与 `deductionExclusive` 同一范式：刻意**不进** `ToolScope`（scope 仍三值）。
   */
  annotationExclusive?: boolean;
}

/**
 * 工具返回值的「ack + details」信封：`ack` 是回填模型的一句话，`details` 是结构化载荷
 * （随 `tool_execution_end` 帧下发给 GUI）。
 *
 * **职责边界**：信封是 tools 包的返回契约，**拆分责任在 agent 适配层**
 * （`packages/agent/src/runtime/tools.ts` 的 `toPiTool`：content 取 `ack`、details 取 `details`）——
 * 在 tools 包的返回值层面无法把 content 与 details 拆开，因为 `run` 只有一个返回值。
 * 用途：`details` 是前端真实数据面、而正文回填给模型只会浪费上下文的写入类工具
 * （`submit_deduction_round` 的三条候选）。
 */
export interface ToolAckResult<TDetails> {
  /** 回填模型的**一句话**（不含 details 里的正文） */
  ack: string;
  /** 结构化载荷（SSE `tool_execution_end` 的 `details`） */
  details: TDetails;
}

/** 结构判定（不用 `instanceof` / class：工具返回值必须是可 JSON 序列化的普通对象） */
export function isToolAckResult(value: unknown): value is ToolAckResult<unknown> {
  return typeof value === "object" && value !== null && "ack" in value && "details" in value;
}

/**
 * 工具执行结果的形状：各工具自有结构（ack/details 信封 / 数组 / 普通对象 / 标量）。
 * registry **不解析**它——拆分与收窄在消费侧（agent 适配层拆 content/details，
 * 前端按帧里的 details 读各自结构）。这里的职责只有一条：工具结果必须**可 JSON 序列化**。
 */
export type ToolRunResult =
  | ToolAckResult<unknown>
  | ReadonlyArray<unknown>
  | object
  | string
  | number
  | boolean
  | null;

/**
 * 参数校验（执行前 preflight；校验语义与 pi agent 循环一致——pi-ai 的
 * validateToolArguments：先做原始类型 coerce，再按 schema 检查，失败抛错）。
 * 校验通过返回（可能被 coerce 的）参数对象；返回类型按 schema 的 `Static<>` 标注
 * （校验通过即该形状，pi 侧签名是 `any`）。
 * @throws Error 校验失败（消息含工具名 + 字段路径 + 原始参数）
 */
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
      // pi 0.86 起 `ToolCall.arguments` 收紧为 JsonObject（调用方只会传 LLM 解析出的 JSON）
      arguments: (args ?? {}) as JsonObject,
    },
  );
}

/** 注册表内部存储（Map 保证按名 O(1) 查询） */
const registry = new Map<string, ToolDefinition>();

/**
 * 注册单个工具：重复注册同名工具抛错——防后续切片扩展时撞名，
 * 保证「注册表 = 工具目录唯一事实来源」。
 * 防呆：name 必须为非空字符串（拼错名不应静默注册新工具）；scope 必须是合法作用域
 *（漏标 / 拼错会让「按 kind 过滤」行为不可预期，故在此拦下）。
 */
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

/** 批量注册（各工具模块组装定义数组后统一挂载；内部逐个调 registerTool 保证判重） */
export function registerTools(defs: readonly ToolDefinition[]): void {
  for (const def of defs) registerTool(def);
}

/** 按名查询工具；未注册返回 undefined（executor 收到未知工具名时按失败处理） */
export function getTool(name: string): ToolDefinition | undefined {
  return registry.get(name);
}

/** 全部已注册工具（按名称排序，稳定输出；供上下文组装注入 LLM 工具列表） */
export function listTools(): ToolDefinition[] {
  return [...registry.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** 当前注册的工具数量（冒烟/测试断言用） */
export function toolCount(): number {
  return registry.size;
}
