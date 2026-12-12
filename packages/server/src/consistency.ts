import type { ProjectContext } from "./project-context.js";
import { cascadeSoftDeleteRelations, listDeletedNodes, nowIso } from "@whispering233/ai-editor-db";

export interface SoftDeleteReconcileResult {
  deletedNodes: number;
  relations: number;
  deltas: number;
}

export function reconcileSoftDelete(project: ProjectContext): SoftDeleteReconcileResult {
  let deletedIds: string[];
  try {
    deletedIds = listDeletedNodes(project.root).map((n) => n.id);
  } catch (err) {
    console.error(
      `[consistency] outline.json 读取失败，跳过一致性校验: ${err instanceof Error ? err.message : String(err)}`,
    );
    return { deletedNodes: 0, relations: 0, deltas: 0 };
  }
  if (deletedIds.length === 0) {
    return { deletedNodes: 0, relations: 0, deltas: 0 };
  }
  const deletedAt = nowIso();
  const { relations, deltas } = cascadeSoftDeleteRelations(project.db, deletedIds, deletedAt);
  return { deletedNodes: deletedIds.length, relations, deltas };
}

export function logSoftDeleteReconcile(result: SoftDeleteReconcileResult): void {
  if (result.deletedNodes > 0) {
    console.log(
      `[consistency] outline 软删节点 ${result.deletedNodes} 个，补标 relation ${result.relations} / delta ${result.deltas}`,
    );
  }
}
