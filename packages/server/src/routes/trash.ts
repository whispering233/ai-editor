// 回收站路由（S2.2 大纲侧 + S4.3 实体侧）：GET /trash、restore 实体/节点、purge 实体/节点、clear 全部清空
//
// 组织说明：大纲侧（S2.2）与实体侧（S4.3）同文件；relation/delta 级联 helper 在 db 包
// queries/trash.ts（S4.1 下沉）；实体 restore/purge 为纯 DB 操作（无 outline.json 侧），
// 写序天然满足「先 DB 后 JSON」。
// restore 祖先链校验（大纲侧）：存在软删祖先 → 409 OUTLINE_ANCESTOR_DELETED。
// purge 语义拦截（两侧同构）：未软删对象拒绝 purge——仅用于回收站清理。
// clear（全部清空）：一次读树 + 一次原子写（db 的 purgeOutlineNodes），空回收站幂等返回 0/0。
import { Hono } from "hono";
import { cascadePurge, cascadeRestore, deleteAnnotationsByChapter, deleteDocumentsByOwner, deleteSnapshotsByOwner, findOutlineNode, getOutlinePathIds, readOutlineFile } from "@whispering233/ai-editor-db";
import { getEntityPurgeState, listDeletedEntities, listDeletedNodes, purgeEntity, purgeOutlineNode, purgeOutlineNodes, restoreEntity, restoreOutlineNode } from "@whispering233/ai-editor-db";
import { isVisibleNode } from "@whispering233/ai-editor-shared";
import type { OutlineFileNode, OutlineFileTree } from "@whispering233/ai-editor-shared";
import { nowIso } from "@whispering233/ai-editor-db";
import { HttpError, ok } from "../middleware/error.js";
import { requireCurrentProject } from "../project-context.js";
import { collectSubtreeIds, mapOutlineError } from "./outline.js";
import { parseTypeParam } from "./entity.js";

/** 回收站路由（挂载于 /api/v1/trash，index.ts） */
export const trashRoutes = new Hono();

// GET /api/v1/trash —— 回收站列表（大纲侧 + 实体侧）
trashRoutes.get("/", (c) => {
  const project = requireCurrentProject();
  const nodes = listDeletedNodes(project.root).map((n) => ({
    id: n.id,
    type: n.type,
    title: n.title,
    deletedAt: n.deleted_at,
  }));
 // 实体侧：db 层 listDeletedEntities 已返回 camelCase deletedAt（S4.1），直接透传
  return c.json(ok({ entities: listDeletedEntities(project.db), nodes }));
});

// POST /api/v1/trash/outline/:nodeId/restore —— 还原（级联还原子树 + 关联关系与 Delta）
// 写序：**先 DB 后 JSON**——先级联还原 relation/delta，再原子写 outline.json。
// 祖先链预校验必须在 DB 级联**之前**：409 拒绝的请求不产生任何副作用
// （restoreOutlineNode 内部的校验在 JSON 写前，但 DB 已先行——此处路由层先拦截）
trashRoutes.post("/outline/:nodeId/restore", (c) => {
  const project = requireCurrentProject();
  const nodeId = c.req.param("nodeId");
  const tree = readOutlineFile(project.root);
  const subtreeIds = collectSubtreeIds(tree, nodeId); // 404 语义
 // 0. 祖先链预校验：存在软删祖先 → 409，且不产生任何 DB 副作用
  const path = getOutlinePathIds(tree, nodeId);
  for (const ancestorId of path.slice(1, -1)) {
    const ancestor = findOutlineNode(tree, ancestorId);
    if (ancestor?.deleted === true) {
      throw new HttpError(409, "OUTLINE_ANCESTOR_DELETED", `存在软删祖先 ${ancestorId}，请先还原祖先再还原本节点`);
    }
  }
 // 1. DB 级联还原（全部还原，不因另一端仍软删而跳过）
  const { relations, deltas } = cascadeRestore(project.db, subtreeIds);
 // 2. JSON 原子写（还原节点 + 递归子树；db 层校验为双保险）
  let restoredChildren: number;
  try {
    restoredChildren = restoreOutlineNode(project.root, nodeId, nowIso()).children;
  } catch (err) {
    throw mapOutlineError(err); // OUTLINE_ANCESTOR_DELETED → 409（预校验后不可达，防御）
  }
  return c.json(ok({ restored: true as const, restoredChildren, restoredRelations: relations, restoredDeltas: deltas }));
});

// DELETE /api/v1/trash/outline/:nodeId —— 物理清除（purge，不可恢复；仅用于回收站清理）
// 写序：**先 DB 后 JSON**——先物理清除 relation/delta，再原子写 outline.json
trashRoutes.delete("/outline/:nodeId", (c) => {
  const project = requireCurrentProject();
  const nodeId = c.req.param("nodeId");
  const tree = readOutlineFile(project.root);
  const subtreeIds = collectSubtreeIds(tree, nodeId); // 404 语义
 // 回收站语义拦截（oracle 审核建议）：purge 仅用于回收站清理——节点未软删拒绝，
 // 防误调把未进回收站的数据物理清掉
  if (!isSoftDeleted(tree, nodeId)) {
    throw new HttpError(400, "VALIDATION_ERROR", `节点未软删，purge 仅用于回收站清理: ${nodeId}`);
  }
 // 1. DB 物理清除关联关系与 Delta
  cascadePurge(project.db, subtreeIds);
 // 1b. 正文行与历史快照连带物理删（卡 12.4 / 章级历史）：仅章可写正文（写入侧守卫）——卷/场景 id 命中 0 行，幂等；
 // 软删章的行与快照在软删期间保留（端点 404），此处为不可恢复的物理删
  for (const id of subtreeIds) {
    deleteDocumentsByOwner(project.db, "chapter", id);
    deleteSnapshotsByOwner(project.db, "chapter", id);
    // 批注（2026-12）：生命周期跟随章——软删期间保留（列表为空、PATCH/DELETE 404），
    // 还原后原样可见；purge 才物理删，不留孤儿行（docs/design/95-annotations.md §6）
    deleteAnnotationsByChapter(project.db, id);
  }
 // 2. JSON 原子写（移除整棵子树；物理删除的极端崩溃窗口：DB 已清、JSON 未清，
 // 不在 S4.2 一致性校验范围——其只兜软删联动，同步操作中途
 // 崩溃概率极低，注释明示）
  purgeOutlineNode(project.root, nodeId);
  return c.json(ok({ purged: true as const }));
});

// POST /api/v1/trash/entity/:type/:id/restore —— 还原软删实体
// 纯 DB 操作：自身 deleted_at 置 NULL + updated_at 刷新（S4.1 db 层），级联还原关联关系与 Delta
// （全部还原，不因另一端仍软删而跳过——可见性由查询层兜底，端点还原后自动可见）。
// db 层幂等：实体不存在、类型不匹配或未软删 → null → 404。
// reference：正文行（document_records）在软删期间保留，本路径无需处理——还原后原样可见
// （卡 12.7b：`references/` 文件联动已退役）。
trashRoutes.post("/entity/:type/:id/restore", (c) => {
  const project = requireCurrentProject();
  const type = parseTypeParam(c.req.param("type"));
  const id = c.req.param("id");
  const result = restoreEntity(project.db, type, id);
  if (result === null) {
    throw new HttpError(404, "ENTITY_NOT_FOUND", `实体不存在或未软删: ${id}`);
  }
  return c.json(
    ok({ restored: true as const, restoredRelations: result.restoredRelations, restoredDeltas: result.restoredDeltas }),
  );
});

// DELETE /api/v1/trash/entity/:type/:id —— 物理清除（purge；不可恢复，
// 仅用于回收站清理）。拦截顺序与 outline purge 同构：先 404（不存在）后 400（未软删）——
// 未软删对象拒绝，防误调把未进回收站的数据物理清掉（oracle 审核建议）。
trashRoutes.delete("/entity/:type/:id", (c) => {
  const project = requireCurrentProject();
  const type = parseTypeParam(c.req.param("type"));
  const id = c.req.param("id");
 // 存在性 + 软删状态检查（查询在 db 层 = getEntityPurgeState，HTTP 语义留在本层：
 // purgeEntity 明确不校验「必须已软删」，outline purge 的 isSoftDeleted 同构）
  const purgeState = getEntityPurgeState(project.db, type, id);
  if (purgeState === "missing") {
    throw new HttpError(404, "ENTITY_NOT_FOUND", `实体不存在: ${id}`);
  }
  if (purgeState === "active") {
    throw new HttpError(400, "VALIDATION_ERROR", `实体未软删，purge 仅用于回收站清理: ${id}`);
  }
  if (purgeEntity(project.db, type, id) === null) {
    throw new HttpError(404, "ENTITY_NOT_FOUND", `实体不存在: ${id}`); // 防御（上一步已确认存在）
  }
 // reference 正文行连带物理删（卡 12.7a）：软删期间行保留（还原后原样可见），
 // purge 时随实体一并清行；其余类型 id 命中 0 行，幂等
  if (type === "reference") {
    deleteDocumentsByOwner(project.db, "reference", id);
  }
  return c.json(ok({ purged: true as const }));
});

/**
 * 回收站清空的大纲目标（一次遍历）：命中软删标记且父未软删的节点 = 顶层，连同它的**整棵子树 id**
 * 一起返回（子孙随父物理消失，不论其自身 deleted 标记）。已软删节点不再深入——子树已整棵收集。
 */
function collectPurgeTargets(tree: OutlineFileTree): { topLevelIds: string[]; subtreeIds: string[] } {
  const topLevelIds: string[] = [];
  const subtreeIds: string[] = [];
  const kidsOf = (node: OutlineFileNode): OutlineFileNode[] =>
    (node as { children?: OutlineFileNode[] }).children ?? [];
  const collectSubtree = (node: OutlineFileNode): void => {
    subtreeIds.push(node.id);
    for (const child of kidsOf(node)) collectSubtree(child);
  };
  const visit = (nodes: readonly OutlineFileNode[]): void => {
    for (const node of nodes) {
      if (node.deleted === true) {
        topLevelIds.push(node.id);
        collectSubtree(node);
        continue;
      }
      visit(kidsOf(node));
    }
  };
  visit(tree.children);
  return { topLevelIds, subtreeIds };
}

// POST /api/v1/trash/clear —— 一次性清空回收站（物理清除，不可恢复）
// 写序与单条 purge 一致（**先 DB 后 JSON**）：一次读树 → 取顶层软删节点 + 收集整棵子树 id →
// 一次 cascadePurge → 按 id 清正文行 / 历史快照 / 批注 → **一次原子写**移除这些顶层节点；
// 实体侧逐个 purgeEntity 并清 reference 正文行。空回收站（或已被并发清掉）→ 200 { 0, 0 }，
// 幂等、不返回 400 / 404（docs/api/70-api-trash.md §POST /trash/clear）。
trashRoutes.post("/clear", (c) => {
  const project = requireCurrentProject();
  const tree = readOutlineFile(project.root);
  const { topLevelIds, subtreeIds } = collectPurgeTargets(tree);
  if (subtreeIds.length > 0) {
    // 1. DB 物理清除关联关系与 Delta（一次 IN 查询）
    cascadePurge(project.db, subtreeIds);
    // 2. 正文行 / 历史快照 / 批注连带物理删（与单条 purge 同口径；非章 id 命中 0 行，幂等）
    for (const id of subtreeIds) {
      deleteDocumentsByOwner(project.db, "chapter", id);
      deleteSnapshotsByOwner(project.db, "chapter", id);
      deleteAnnotationsByChapter(project.db, id);
    }
  }
  // 3. 一次原子写：移除全部顶层软删节点及其子树（并发已清掉的 id 静默跳过）
  const purgedNodes = purgeOutlineNodes(project.root, topLevelIds);
  // 4. 实体侧：逐个物理清除（含 reference 正文行）；purgeEntity 返回 null = 已被并发清掉
  let purgedEntities = 0;
  for (const entity of listDeletedEntities(project.db)) {
    if (purgeEntity(project.db, entity.type, entity.id) === null) continue;
    purgedEntities += 1;
    if (entity.type === "reference") {
      deleteDocumentsByOwner(project.db, "reference", entity.id);
    }
  }
  return c.json(ok({ purgedEntities, purgedNodes }));
});

/** 判断节点是否已软删（purge 拦截校验用） */
function isSoftDeleted(tree: OutlineFileTree, nodeId: string): boolean {
  return !isVisibleNode(findOutlineNode(tree, nodeId));
}
