// 启动一致性校验：软删联动兜底补标——以大纲节点软删为准，给「节点已软删、DB 关联记录未软删」的幽灵记录补标 deleted_at（软删先 DB 后 JSON，见 docs/design/10-data-model.md §6）。
// 只做**单方向**（反向推断受实体侧级联干扰，不可靠）；无路由无定时任务、只由打开项目流程调用；outline.json 损坏时跳过（不阻塞打开）；UPDATE 均带 deleted_at IS NULL（幂等）。
import type { ProjectContext } from "./project-context.js";
import { cascadeSoftDeleteRelations, listDeletedNodes, nowIso } from "@whispering233/ai-editor-db";

/** 启动一致性校验结果（供调用方写日志） */
export interface SoftDeleteReconcileResult {
 /** outline.json 中已软删的节点数（本次比对的驱动集合） */
  deletedNodes: number;
 /** 补标的关系数（关联已软删节点但 DB 未软删的 relation_records） */
  relations: number;
 /** 补标的 Delta 数（node_id 命中已软删节点但 DB 未软删的 delta_records） */
  deltas: number;
}

/** 打开项目时执行软删一致性校验：以 `outline.json` 节点软删为准，补标 DB 侧缺失的级联软删（relations 含 plot_edge / deltas，与软删端点共用 `db/queries/trash.ts` 的 `cascadeSoftDeleteRelations`；见 docs/design/30-agent-loop.md §4）。
 * 幂等（UPDATE 限定 `deleted_at IS NULL`）；`outline.json` 损坏时跳过并记日志——**不得**因兜底引入打开流程的行为回退（打开流程此前只读 project.json）。 */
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
  const deletedAt = nowIso(); // ISO 8601 应用层写入
  // 与软删端点是**同一个实现**（幂等：UPDATE 限定 deleted_at IS NULL，重复执行零副作用）
  const { relations, deltas } = cascadeSoftDeleteRelations(project.db, deletedIds, deletedAt);
  return { deletedNodes: deletedIds.length, relations, deltas };
}

/** 一致性校验结果日志（「补标并写日志」）：仅在有已软删节点时输出（无软删节点 = 常规状态，不刷启动日志）；格式：`[consistency] outline 软删节点 N 个，
 * 补标 relation R / delta D` */
export function logSoftDeleteReconcile(result: SoftDeleteReconcileResult): void {
  if (result.deletedNodes > 0) {
    console.log(
      `[consistency] outline 软删节点 ${result.deletedNodes} 个，补标 relation ${result.relations} / delta ${result.deltas}`,
    );
  }
}
