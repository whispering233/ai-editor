// Delta 路由：POST /api/v1/delta（追加）/ GET /node/:nodeId（按节点查询）/ POST /compute（状态计算）
//
// 错误映射：参数校验失败（含 per-op 必填、target_type 白名单——schema 层为宽松 z.string，收紧在路由层）→ 400 VALIDATION_ERROR；
// 触发节点不存在/已软删 → 404 OUTLINE_NODE_NOT_FOUND（db 层 insertDelta 不校验节点，路由层拦截防死记录）；POST /delta 触发节点非章 →
// 400 VALIDATION_ERROR（锚点仅章，卷/场景拒绝；/delta/compute 的 at_node_id 不限层级）；目标实体不存在/已软删 → 404 ENTITY_NOT_FOUND。
import { Hono } from "hono";
import { computeState, findOutlineNode, getEntity, insertDelta, listDeltasByNode, readOutlineFile } from "@whispering233/ai-editor-db";
import type { DeltaChange, OutlineFileNode } from "@whispering233/ai-editor-shared";
import { isVisibleNode, ENTITY_TYPES, mapRowToDelta } from "@whispering233/ai-editor-shared";
import { deltaComputeReqSchema, deltaCreateReqSchema } from "@whispering233/ai-editor-shared/schemas";
import { parseJsonBody } from "../json-body.js";
import { HttpError, ok } from "../middleware/error.js";
import { requireCurrentProject, type ProjectContext } from "../project-context.js";

/** Delta 路由（挂载于 /api/v1/delta，index.ts） */
export const deltaRoutes = new Hono();

/** 前置校验大纲节点存在且未软删（防死记录）：db 层 insertDelta / computeState 均不校验触发节点存在性，缺失节点的记录会因可见性规则永久不可见，故路由层拦截并映射 404 OUTLINE_NODE_NOT_FOUND（computeState 的 getOutlinePathIds 对缺失节点抛错，同样由本校验先兜底）。
 * **返回节点**：存在性与层级是两档校验，调用方（POST / 仅章）需拿到节点继续收紧。 */
function assertOutlineNode(project: ProjectContext, nodeId: string): OutlineFileNode {
  const tree = readOutlineFile(project.root);
  const node = findOutlineNode(tree, nodeId);
  if (!isVisibleNode(node)) {
    throw new HttpError(404, "OUTLINE_NODE_NOT_FOUND", `大纲节点不存在: ${nodeId}`);
  }
  return node;
}

/** 变更记录锚点层级校验：触发节点只能是**章**——卷太粗、场景太碎，一章一个状态变化点才是叙事粒度（见 `docs/design/10-data-model.md` §4 与 §14.7）。**只限写入侧**：`/delta/compute` 的 `at_node_id` 不限层级（问某一章某一场时他什么状态是合法查询）；AI 提案通道（propose_add_delta）在 tools 层独立拒绝。 */
function assertDeltaAnchorChapter(node: OutlineFileNode, nodeId: string): void {
  if (node.type !== "chapter") {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      `变更记录的触发节点须为章（卷/场景不承载变更记录）: ${nodeId}`,
    );
  }
}

/** per-op 必填字段校验：op=set → to；update → from+to；add / remove → value。deltaChangeSchema 的字段均 optional——必填语义因 op 而异，由路由层按 op 分派（与 entity.ts validateDataByType「schema 之外按类型精校验」同思路）；不满足 → 400 VALIDATION_ERROR（message 注明 changes 下标与缺失字段）。 */
function validateChangesByOp(changes: DeltaChange[]): void {
  for (let i = 0; i < changes.length; i++) {
    const { op, from, to, value } = changes[i];
    const missing: string[] = [];
    switch (op) {
      case "set":
        if (to === undefined) missing.push("to");
        break;
      case "update":
        if (from === undefined) missing.push("from");
        if (to === undefined) missing.push("to");
        break;
      case "add":
        if (value === undefined) missing.push("value");
        break;
      case "remove":
        if (value === undefined) missing.push("value");
        break;
    }
    if (missing.length > 0) {
      throw new HttpError(400, "VALIDATION_ERROR", `changes[${i}] op=${op} 缺少必填字段: ${missing.join("/")}`);
    }
  }
}

/** 变更目标类型白名单校验：仅实体类型——大纲节点代表的故事导致实体变更，结构化信息不进变更记录（历史数据保留展示，仅创建路径拒绝）。**排除 event**（时间轴事件不产生 Delta）：client `delta-create.ts` 已过滤、REST 层同步拒绝、AI 提案通道（tools `proposal/delta.ts`）独立拒绝；db 层 ENTITY_TARGET_TYPES 已含 event 供展示。target_type 宽松，收紧在路由层。 */
function assertDeltaTargetType(targetType: string): void {
  const allowed = ENTITY_TYPES.filter((t) => t !== "event");
  if (!(allowed as readonly string[]).includes(targetType)) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      `非法变更目标类型: ${targetType}（变更目标仅限实体类型: ${allowed.join("/")}；event 不产生 Delta）`,
    );
  }
}

// POST /api/v1/delta —— 追加属性变更（201；order 服务端全局单调生成）。校验顺序：schema → target_type 白名单（400）
// → 触发节点存在性（404）→ 触发节点层级仅章（400）→ per-op 必填（400）→ insert
deltaRoutes.post("/", async (c) => {
  const project = requireCurrentProject();
  // 空 body / 非法 JSON → ZodError → 400 VALIDATION_ERROR（含 fields；缺省 emptyAs: "null"）
  const data = await parseJsonBody(c, deltaCreateReqSchema);
  const { node_id, target_type, target_id, changes, description } = data;
  assertDeltaTargetType(target_type); // S13.3：变更目标仅实体类型（shared schema 不动，路由层收紧）
  const node = assertOutlineNode(project, node_id); // 触发节点必须存在且未软删（防死记录）
  assertDeltaAnchorChapter(node, node_id); // 卡片 1.2：触发节点仅章（卷/场景拒绝）
  validateChangesByOp(changes); // per-op 必填字段
  const row = insertDelta(project.db, {
    nodeId: node_id,
    targetType: target_type,
    targetId: target_id,
    changes,
    description,
  });
  return c.json(ok({ id: row.id, applied: mapRowToDelta(row) }), 201);
});

// GET /api/v1/delta/node/:nodeId —— 按触发节点查询（200）：未定义该端点 404，节点缺失/软删 → 空数组
// （listDeltasByNode 内置可见性三态过滤，触发节点缺失视同不可见）。
deltaRoutes.get("/node/:nodeId", (c) => {
  const project = requireCurrentProject();
  const nodeId = c.req.param("nodeId");
  const deltas = listDeltasByNode(project.db, nodeId, project.root);
  return c.json(ok({ nodeId, deltas }));
});

// POST /api/v1/delta/compute —— 累积状态计算。校验顺序：schema → at_node_id 存在性（404 OUTLINE_NODE_NOT_FOUND，
// computeState 的 getOutlinePathIds 对缺失节点抛错）→ 目标实体存在性（404 ENTITY_NOT_FOUND）→ computeState → 200
deltaRoutes.post("/compute", async (c) => {
  const project = requireCurrentProject();
  // 空 body / 非法 JSON → ZodError → 400 VALIDATION_ERROR（含 fields；缺省 emptyAs: "null"）
  const data = await parseJsonBody(c, deltaComputeReqSchema);
  const { target_type, target_id, at_node_id } = data;
  assertOutlineNode(project, at_node_id);
  if (getEntity(project.db, target_id) === null) {
    throw new HttpError(404, "ENTITY_NOT_FOUND", `实体不存在: ${target_id}`);
  }
  const result = computeState(project.db, project.root, {
    targetType: target_type,
    targetId: target_id,
    atNodeId: at_node_id,
  });
  if (result === null) {
 // 不可达防御分支（上面 getEntity 已确认实体存在；computeState 内部同源查询不会翻案）
    throw new HttpError(404, "ENTITY_NOT_FOUND", `实体不存在: ${target_id}`);
  }
  return c.json(ok(result));
});
