// 提案对象类型 + 构造辅助（S6.6，proposal/ 模块公共层）
//
// **提案是服务端运行时对象**（仅内存、不落盘、随 SSE 推送 GUI；prop_ 前缀运行时 id，
// 不跨 client——故定义在 tools 包而非 shared）。提案仓（TTL + 条数上限 + 项目绑定，
// 两者数值单源 = agent `runtime/proposals.ts`）
// 属 S7.4 范围，本模块只负责**产出提案对象结构**。
//
// 提案对象结构：
// - proposal_id：prop_ 前缀（generateRuntimeId，id 约定）
// - type：工具名（PROPOSAL_TOOLS 一员，S7.4 executor 按名调度）
// - args：**执行信息**——确认后调用 S6.7 执行工具所需的全部参数（端点类工具已把
// id 解析为 {source_type, source_id} 等规范化形态，执行时可直接透传）
// - project_id：项目绑定（confirm/reject 校验归属）
// - references：被引用对象 id + updated_at 快照——实体/关系用自身 updated_at、
// 大纲节点用节点级 updated_at；确认（S7.5）时按 kind 重校验
// （存在性 + updated_at 比对，失败 409 PROPOSAL_STALE）。大纲**父容器**引用
// （check: "exists"）只校验存在且未软删——父节点版本戳含 children 变更，
// 同父下新增/移入本身就会推进它，按版本比对会误伤兄弟提案
// - summary：一句话摘要（tool_result + GUI 展示）
// - createdAt：ISO 8601（应用层写入约定；TTL 计算基准）
// - preview（F9 起可选）：结构化预览细节（如 propose_reorder_timepoints 的 { changes: [...] }）——
// 随 tool_execution_end 帧的 result.details 推送 GUI 展示提案卡；未设置时回退为
// { type, summary, args }（既有提案工具的默认预览形态）。
//
// tool_result 语义（「返回语义」2026-08 修订）：propose_* 的 run 只返回
// { proposal_id, summary }，**不含预览细节**——避免 LLM 误以为提案已生效而重复提案；
// 完整预览随 tool_execution_end 帧的 result.details 推送 GUI。

import { getEntity } from "@whispering233/ai-editor-db";
import { nowIso } from "@whispering233/ai-editor-db";
import { isVisibleNode } from "@whispering233/ai-editor-shared";
import { generateRuntimeId } from "@whispering233/ai-editor-shared";
import type { EntityRow, OutlineFileNode, OutlineNodeType, RelationRow } from "@whispering233/ai-editor-shared";
import { findOutlineNode, readOutlineFile } from "@whispering233/ai-editor-db";
import type { ToolContext } from "../context.js";
import { throwIfAborted } from "../analysis/utils.js";

/** 被引用对象种类（确认时按 kind 走对应存在性 + updated_at 重校验路径） */
export type ProposalReferenceKind = "entity" | "relation" | "delta" | "outline_node";

/** 单个引用快照：被引用对象 id + updated_at（快照比对） */
export interface ProposalReference {
  kind: ProposalReferenceKind;
  id: string;
 /** 快照：实体/关系用自身 updated_at；大纲节点用节点级 updated_at */
  updated_at: string;
 /**
 * 确认时的校验方式（缺省 "version"，语义不变）：
 * - "version"：存在且未软删 + updated_at 一致（常规引用）
 * - "exists"：只校验存在且未软删，**忽略 updated_at**——仅用于大纲父容器
 * （`refOutlineNodeExists`）；updated_at 仍写入供诊断/展示，确认时不参与比对
 */
  check?: "version" | "exists";
}

/** 提案对象（仅内存；S7.4 提案仓存储，S7.5 confirm/reject 消费） */
export interface Proposal {
 /** 运行时 id（prop_ 前缀，id 约定） */
  proposal_id: string;
 /** 工具名（propose_*，PROPOSAL_TOOLS 一员） */
  type: string;
 /** 执行信息：确认后 S6.7 执行工具可直接使用的参数（含派生端点类型等规范化形态） */
  args: Record<string, unknown>;
 /** 项目绑定（confirm/reject 校验与当前项目一致） */
  project_id: string;
 /** 引用对象快照（校验方式见 ProposalReference.check：版本比对 / 仅存在性） */
  references: ProposalReference[];
 /** 一句话摘要（tool_result + GUI 展示） */
  summary: string;
 /**
 * 结构化预览细节（F9 起可选）：如 propose_reorder_timepoints 的 { changes: string[] }（顺序变化
 * 说明，供前端提案卡 JSON 展示）；随 tool_execution_end 帧的 result.details 推送 GUI。未设置时
 * 回退为 { type, summary, args }（既有提案工具默认预览形态，行为不变）。
 */
  preview?: Record<string, unknown>;
 /** ISO 8601 创建时间（应用层写入约定；TTL 计算基准，S7.4） */
  createdAt: string;
}

/** propose_* tool_result（2026-08 修订：仅「提案已发出」提示，不含预览细节） */
export interface ToolProposalResult {
  proposal_id: string;
  summary: string;
}

/**
 * 构造提案对象（S6.6 产出）：生成 prop_ id + 绑定 project_id + 应用层写入 createdAt。
 * 返回**完整 Proposal**（供 S7.4 提案仓存储）；run 函数只把 { proposal_id, summary }
 * 作为 tool_result 返回（S7.4 同时需要完整对象，故此处返回完整结构）。
 *
 * **入口约定**：build 为纯产出层（无 signal 参数，不做中止检查）——S7.4 提案仓统一走
 * 各工具 run 入口（含 checkProposalAborted）；build 仅供构建期复用（测试断言结构、
 * S7.4 需要完整对象时经 run 内部产出路径间接获取），直接调用方自行保证无并发取消语义。
 */
export function buildProposal(
  ctx: ToolContext,
  type: string,
  args: Record<string, unknown>,
  references: ProposalReference[],
  summary: string,
  preview?: Record<string, unknown>,
): Proposal {
  return {
    proposal_id: generateRuntimeId("proposal"),
    type,
    args,
    project_id: ctx.projectId,
    references,
    summary,
    ...(preview === undefined ? {} : { preview }),
    createdAt: nowIso(),
  };
}

/** 实体引用快照（用实体自身 updated_at） */
export function refEntity(row: EntityRow): ProposalReference {
  return { kind: "entity", id: row.id, updated_at: row.updated_at };
}

/** 关系引用快照（用关系自身 updated_at） */
export function refRelation(row: RelationRow): ProposalReference {
  return { kind: "relation", id: row.id, updated_at: row.updated_at };
}

/** 大纲节点引用快照（用节点级 updated_at；确认时比对版本） */
export function refOutlineNode(node: OutlineFileNode): ProposalReference {
  return { kind: "outline_node", id: node.id, updated_at: node.updated_at };
}

/**
 * 大纲**父容器**引用快照（check: "exists"）：确认时只校验存在且未软删。
 * 父节点版本戳包含 children 变更——同父下第二个新增/移入提案确认时，
 * 父节点 updated_at 已被前一个确认推进；按版本比对会把合法提案误判为过期。
 * updated_at 仍写入（诊断/展示用），确认时忽略。
 */
export function refOutlineNodeExists(node: OutlineFileNode): ProposalReference {
  return { kind: "outline_node", id: node.id, updated_at: node.updated_at, check: "exists" };
}

/**
 * 解析端点（关系 source/target、Delta target 共用）：id → { 类型, 引用快照 }。
 * 判定顺序：实体表优先（getEntity 已过滤软删），其次大纲树（存在且未软删）；
 * 两者皆不命中抛错（工具执行「抛错即失败」，executor 转结构化结果喂回 LLM 自纠）。
 * root 是树根而非端点，直接拒绝。
 * `nodeType` 仅大纲节点侧给出（关系矩阵收窄用：卷/章/场景区分）；实体侧不填。
 */
export function resolveEndpoint(
  ctx: ToolContext,
  id: string,
): { type: string; nodeType?: OutlineNodeType; ref: ProposalReference } {
  if (id === "root") {
    throw new Error(`端点不存在或已软删: ${id}`);
  }
  const entity = getEntity(ctx.db, id);
  if (entity !== null) {
    return { type: entity.type, ref: refEntity(entity) };
  }
  const node = findOutlineNode(readOutlineFile(ctx.outlineDir), id);
  if (node !== undefined && node.deleted !== true) {
    return { type: "outline_node", nodeType: node.type, ref: refOutlineNode(node) };
  }
  throw new Error(`端点不存在或已软删: ${id}`);
}

/**
 * 按 id 取大纲节点（存在且未软删）；否则抛错。
 * 供 propose_add_delta 触发节点 / propose_outline_node 父节点 / move / delete / hook 埋设节点复用。
 */
export function requireOutlineNode(ctx: ToolContext, nodeId: string): OutlineFileNode {
  const node = findOutlineNode(readOutlineFile(ctx.outlineDir), nodeId);
  if (!isVisibleNode(node)) {
    throw new Error(`大纲节点不存在或已软删: ${nodeId}`);
  }
  return node;
}

/**
 * 按 id 取**章**节点（存在且未软删 + `type === "chapter"`）；否则抛错。
 * **锚点仅章**：伏笔锚点（卡片 1.3：埋设 / 推进 / 回收）与变更记录锚点（卡片 1.5）
 * 一律为章——卷太粗、场景太碎（见 `docs/db/10-db-novel.md` 预定义关系类型表、
 * `docs/design/10-data-model.md` §14.7）。
 * 与 REST 创建路径（`server/src/routes/relation.ts` / `server/src/routes/delta.ts` 校验）同口径；
 * **executor 直写 db 绕过 REST 校验**，故提案层与 executor 层都调本函数（双管）。
 *
 * @param label 错误文案前缀（默认「伏笔锚点」；变更记录锚点传入「变更记录锚点」）
 */
export function requireChapterNode(ctx: ToolContext, nodeId: string, label = "伏笔锚点"): OutlineFileNode {
  const node = requireOutlineNode(ctx, nodeId);
  if (node.type !== "chapter") {
    throw new Error(`${label}须为章（卷/场景不承载）: ${nodeId}`);
  }
  return node;
}

/**
 * 按 id 取伏笔实体（type === "hook" 且未软删，类型一致性校验）；否则抛错。
 * 伏笔即 type=hook 的实体（用户手动创建或 AI 提案创建），快照用实体自身 updated_at。
 */
export function requireHook(ctx: ToolContext, hookId: string): EntityRow {
  const entity = getEntity(ctx.db, hookId);
  if (entity === null || entity.type !== "hook") {
    throw new Error(`伏笔不存在或已软删: ${hookId}`);
  }
  return entity;
}

/** 提案工具入口统一中止检查（长工具执行中检查 signal；提案生成是同步短操作，入口检查一次即可） */
export function checkProposalAborted(signal?: AbortSignal): void {
  throwIfAborted(signal);
}

/**
 * 提案工具 run 骨架（全部 propose_* 同形）：入口中止检查 → 各自的 build → 只把
 * `{ proposal_id, summary }` 作为 tool_result 回给模型（预览细节走 `Proposal.preview`
 * 随 `tool_execution_end` 的 details 下发）。
 * 参数只有该工具的构建函数——差异全在 build 里，这里不装「走哪条路」的分派开关。
 */
export function proposalRun<Args>(
  build: (ctx: ToolContext, args: Args) => Proposal,
): (ctx: ToolContext, args: Args, signal?: AbortSignal) => ToolProposalResult {
  return (ctx, args, signal) => {
    checkProposalAborted(signal);
    const proposal = build(ctx, args);
    return { proposal_id: proposal.proposal_id, summary: proposal.summary };
  };
}
