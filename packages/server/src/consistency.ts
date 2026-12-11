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

/**
 * 打开项目时执行软删一致性校验：
 * 以 outline.json 节点软删为准，补标 DB 侧缺失的级联软删——
 * - relations：source 或 target 命中已软删节点 → 置 deleted_at（含 plot_edge）
 * - deltas：node_id 命中已软删节点 → 置 deleted_at
 * 与软删端点共用同一实现（`db/queries/trash.ts` cascadeSoftDeleteRelations；端点 id 按前缀域隔离：节点 vol-/ch-/sc- 与
 * 实体 char-/set-/loc-/hook- 互斥，按 id 匹配即等价于按端点类型过滤）。
 *
 * 幂等：UPDATE 限定 deleted_at IS NULL → 一致状态零补标、无副作用。
 * 异常语义：outline.json 损坏（JSON.parse 抛错）时跳过本次校验并 console.error——
 * 打开流程此前不读 outline.json（readProjectFile 只读 project.json），兜底不得引入行为回退。
 *
 * @param project 已打开的项目上下文（root 供读 outline.json，db 供补标 SQL）
 * @returns { deletedNodes, relations, deltas } 补标计数（供调用方写日志）
 */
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
