// 提案路由：POST /api/v1/proposal/:proposalId/confirm | reject
//
// 错误映射：不存在/已过期 → 404 PROPOSAL_NOT_FOUND；所属项目 ≠ 当前项目 → 409 PROPOSAL_PROJECT_MISMATCH（get 返回 null 而 peek 仍可见）；
// 快照重校验失败 → 409 PROPOSAL_STALE；执行失败 → 500 INTERNAL_ERROR。一次性消费（「提案是毫秒级交互对象、无跨会话恢复」）：
// confirm/reject 任一动作到达即终态（确认成功、快照过期、执行失败、拒绝都 remove 出仓）——残留会让无引用提案被重复执行；消费方 = agent `defaultProposalStore` + tools `executeProposal`。
import { Hono } from "hono";
import { defaultProposalStore } from "@whispering233/ai-editor-agent";
import { executeProposal } from "@whispering233/ai-editor-tools";
import type { Proposal, ProposalReference } from "@whispering233/ai-editor-tools";
import { isVisibleNode } from "@whispering233/ai-editor-shared";
import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import { findOutlineNode, getDeltaRow, getEntity, getRelation, readOutlineFile } from "@whispering233/ai-editor-db";
import { HttpError, ok } from "../middleware/error.js";
import { requireCurrentProject, type ProjectContext } from "../project-context.js";

/** 提案路由（挂载于 /api/v1/proposal，index.ts） */
export const proposalRoutes = new Hono();

/** 快照校验失败统一映射 409 PROPOSAL_STALE（存在性 + updated_at 任一失败即 STALE） */
function throwProposalStale(ref: ProposalReference): never {
  throw new HttpError(
    409,
    "PROPOSAL_STALE",
    `提案引用对象已变化或不存在: kind=${ref.kind} id=${ref.id}（请重新生成提案）`,
  );
}

/**
 * 单条引用快照重校验：
 * - kind=entity：getEntity 查 entities（已过滤软删）——不存在/软删 → null → STALE；
 * 存在则比对实体自身 updated_at（软删/还原亦刷新版本戳，语义统一）
 * - kind=relation：getRelation（自身软删 + 端点软删联动过滤）——不可见 → STALE；
 * 存在则比对关系自身 updated_at
 * - kind=delta：getDeltaRow（记录级：自身软删视为不存在）——不存在 → STALE；比对自身 updated_at
 * - kind=outline_node：findOutlineNode 查**调用方预读的树**（S2：references 含多条 outline_node
 * 时不重复读文件；校验前同步读树一次，无间隙）——节点不存在或软删→ STALE；
 * - `check: "exists"`（大纲**父容器**引用：propose_outline_node 的父节点 /
 * propose_move_node 的目标父节点）：只校验存在且未软删，**不比对 updated_at**——
 * 父节点版本戳含 children 变更，同父下新增/移入本身就会推进它，按版本比对会把
 * 同父下第二个合法提案误判为过期；
 * - `check` 缺省（"version"）：存在则比对**节点级** updated_at
 * - default（防静默，oracle S1）：未知 kind 属上层调度/构造 bug（仅 4 类引用），
 * 跳过校验直接放行会让提案绕过快照重校验，按内部错误显式拒绝
 * 三种 DB 引用不查大纲可见性联动（getRelation 例外——其 API 内置端点过滤）：
 * 提案引用的是记录本身，以「存在性 + 自身 updated_at」为准。
 */
function assertReferenceFresh(project: ProjectContext, tree: OutlineFileTree, ref: ProposalReference): void {
  switch (ref.kind) {
    case "entity": {
      const row = getEntity(project.db, ref.id);
      if (row === null || row.updated_at !== ref.updated_at) throwProposalStale(ref);
      return;
    }
    case "relation": {
      const row = getRelation(project.db, ref.id, project.root);
      if (row === null || row.updated_at !== ref.updated_at) throwProposalStale(ref);
      return;
    }
    case "delta": {
      const row = getDeltaRow(project.db, ref.id);
      if (row === null || row.updated_at !== ref.updated_at) throwProposalStale(ref);
      return;
    }
    case "outline_node": {
      const node = findOutlineNode(tree, ref.id);
      if (!isVisibleNode(node)) {
        throwProposalStale(ref);
      }
 // 父容器引用只校验存在性（父节点版本戳会被同父下其他新增/移入推进）
      if (ref.check !== "exists" && node.updated_at !== ref.updated_at) {
        throwProposalStale(ref);
      }
      return;
    }
    default: {
 // 防静默：never 断言提供编译期穷尽性——未来 ProposalReferenceKind 新增成员时
 // 本行编译报错，强制补 case 而非静默漏校验（oracle S1）
      const exhaustive: never = ref.kind;
      throw new HttpError(500, "INTERNAL_ERROR", `未知提案引用类型: ${String(exhaustive)}`);
    }
  }
}

/** 取当前项目提案（confirm/reject 共用，项目绑定）：store.get(id, projectId) 校验项目归属；返回 null 时 peek 区分两种不可见——peek 可见 ⇒ 属于其他项目 → 409 PROPOSAL_PROJECT_MISMATCH（不误报 404）；peek 不可见 ⇒ 不存在或已过期 → 404 PROPOSAL_NOT_FOUND（peek 走仓内惰性过期清理，超期条目同样归 404）。 */
function resolveProposal(proposalId: string, projectId: string): Proposal {
  const proposal = defaultProposalStore.get(proposalId, projectId);
  if (proposal !== null) return proposal;
  if (defaultProposalStore.peek(proposalId) !== null) {
    throw new HttpError(409, "PROPOSAL_PROJECT_MISMATCH", `提案所属项目与当前项目不一致: ${proposalId}`);
  }
  throw new HttpError(404, "PROPOSAL_NOT_FOUND", `提案不存在或已过期: ${proposalId}`);
}

// POST /api/v1/proposal/:proposalId/confirm —— 用户确认提案：项目归属解析（404/409）→ 快照逐条重校验（按引用 check 语义，失败 409 PROPOSAL_STALE）→
// executeProposal({ db, outlineDir: project.root, projectId }, proposal) → 200 { confirmed: true, result }；提案移除在 finally 中，404/409 MISMATCH 在 try 之前抛出、不消费。
proposalRoutes.post("/:proposalId/confirm", (c) => {
  const project = requireCurrentProject();
  const proposal = resolveProposal(c.req.param("proposalId"), project.config.id);
  try {
 // 快照重校验（存在性 + updated_at 比对，任一失败 409 PROPOSAL_STALE）；
 // 树在校验前读一次（S2：多条 outline_node 引用不重复读文件，同步读取无间隙）
    const tree = readOutlineFile(project.root);
    for (const ref of proposal.references) {
      assertReferenceFresh(project, tree, ref);
    }
    let result: unknown;
    try {
      result = executeProposal(
        { db: project.db, outlineDir: project.root, projectId: project.config.id },
        proposal,
      );
    } catch (err) {
 // 执行失败（幂等冲突/数据竞争/防御校验抛错）：未定义该错误码，按 500 内部错误呈现；
 // 前端按通用错误引导重新生成，不保留重试（重试仍会失败）
      throw new HttpError(500, "INTERNAL_ERROR", err instanceof Error ? err.message : "提案执行失败");
    }
    return c.json(ok({ confirmed: true, result }));
  } finally {
 // 一次性消费（瞬态交互对象）：终态即移除——残留只会让重复 confirm
 // 对无引用提案（propose_create_entity）产生重复执行，或对过期提案反复返回 409
    defaultProposalStore.remove(proposal.proposal_id);
  }
});

// POST /api/v1/proposal/:proposalId/reject —— 用户拒绝提案。项目归属校验与 confirm 同语义（拒绝同样是不可逆消费动作，
// 跨项目拒绝会误伤他项目待确认提案，故 404/409 MISMATCH 同 confirm）；校验通过 → 移除（拒绝即消费）→ 200 { rejected: true }。
proposalRoutes.post("/:proposalId/reject", (c) => {
  const project = requireCurrentProject();
  const proposal = resolveProposal(c.req.param("proposalId"), project.config.id);
  defaultProposalStore.remove(proposal.proposal_id);
  return c.json(ok({ rejected: true }));
});
