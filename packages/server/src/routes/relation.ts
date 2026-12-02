// 关系路由（S3.4）：GET / 查询（k 跳遍历）、POST / 创建（判重）、DELETE /:id 物理删
//
// （可见性联动端点状态；手动删关系 = 物理删）。
// **伏笔锚点仅章（卡片 1.3 + 5.2）**：plants/advances/resolves **无条件**要求源端为章大纲节点
// （assertHookRelationSourceChapter → 400 VALIDATION_ERROR）——卷/场景不承载伏笔标记；
// 「源端为实体」的反向组合（如 person → outline_node）无任何消费者（分析层只认
// outline_node → hook），落库即数据卫生问题，同样拒绝。
// 错误映射（db RelationError → HttpError）：
// RELATION_EXISTS → 409 RELATION_EXISTS（同三元组已存在）
// EVENT_ALREADY_MOUNTED → 409 EVENT_ALREADY_MOUNTED（occurs_at 1:n 重复挂载，G2）
// ENDPOINT_NOT_FOUND → 400 VALIDATION_ERROR（端点不存在/软删是参数问题）
// INVALID_RELATION_TYPE → 400 VALIDATION_ERROR（语法非法——schema 层已按 shared 语法函数拦截，防御分支）
// DELETE 0 影响行 → 404 RELATION_NOT_FOUND
import { Hono } from "hono";
import {
  createRelation,
  deleteRelation,
  findOutlineNode,
  listRelations,
  nowIso,
  readOutlineFile,
  RelationError,
  updateRelationMetadata,
} from "@whispering233/ai-editor-db";
import { isVisibleNode } from "@whispering233/ai-editor-shared";
import { HOOK_RELATION_TYPES, normalizeRelationMetadata } from "@whispering233/ai-editor-shared";
import {
  relationCreateReqSchema,
  relationQuerySchema,
  relationUpdateMetaReqSchema,
} from "@whispering233/ai-editor-shared/schemas";
import { parseJsonBody, parseQuery } from "../json-body.js";
import { HttpError, ok } from "../middleware/error.js";
import { requireCurrentProject, type ProjectContext } from "../project-context.js";

/** 关系路由（挂载于 /api/v1/relation，index.ts） */
export const relationRoutes = new Hono();

/**
 * 伏笔关系源端校验（卡片 1.3 + 5.2）：`plants`/`advances`/`resolves` 的源端**必须是章大纲节点**。
 * - 源端不是大纲节点（实体等）→ 直接拒（卡片 5.2：反向组合无消费者，属数据卫生问题）；
 * - 源端是大纲节点但不是章（卷/场景）→ 拒（伏笔是章级叙事事件，与 Delta 锚点同口径）。
 *
 * **存在性/软删不在此报错**：交由 createRelation 的 ENDPOINT_NOT_FOUND → 400
 * VALIDATION_ERROR 统一处理（避免两处端点错误文案漂移）——仅当节点存在且未软删时校验层级。
 * 与 S13.3 target_type 白名单同模式：shared schema 不动、路由层 400；AI 提案通道
 * （propose_add_relation）在 tools 层独立拒绝。
 */
function assertHookRelationSourceChapter(project: ProjectContext, sourceType: string, sourceId: string): void {
  if (sourceType !== "outline_node") {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      `伏笔关系（plants/advances/resolves）的源端须为章大纲节点，当前为 ${sourceType}: ${sourceId}`,
    );
  }
  const node = findOutlineNode(readOutlineFile(project.root), sourceId);
  if (!isVisibleNode(node)) return;
  if (node.type !== "chapter") {
    throw new HttpError(400, "VALIDATION_ERROR", `伏笔锚点须为章（卷/场景不承载伏笔标记）: ${sourceId}`);
  }
}

// GET /api/v1/relation —— 查询（depth 必填 1|2|3；过滤条件组合；响应 camelCase）
relationRoutes.get("/", (c) => {
  const project = requireCurrentProject();
  // depth 缺失/非法等 → ZodError → 400 VALIDATION_ERROR（含 fields）
  const data = parseQuery(c, relationQuerySchema);
  const { depth, source_type, source_id, target_type, target_id, relation_type } = data;
 // snake_case（请求约定）→ camelCase（db 层接口）；undefined 字段透传（db 可选过滤）。
 // depth 经 schema min(1).max(3) 校验，收窄断言到 db 的 1|2|3 字面量联合
  const result = listRelations(
    project.db,
    { sourceType: source_type, sourceId: source_id, targetType: target_type, targetId: target_id, relationType: relation_type },
    depth as 1 | 2 | 3,
    project.root,
  );
  return c.json(ok(result));
});

// POST /api/v1/relation —— 创建（判重 409；端点存在性校验；201）
// metadata 经 shared `normalizeRelationMetadata` 归一（label/description trim、空串删键、其余键保留）；
// 与 PUT 同口径——归一只有这一处实现，路由内不手写 trim。
relationRoutes.post("/", async (c) => {
  const project = requireCurrentProject();
  // 空 body / 非法 JSON → ZodError → 400 VALIDATION_ERROR（含 relation_type 语法校验（trim 非空/≤32/禁控制字符，卡片 8.2）、字段校验）
  const data = await parseJsonBody(c, relationCreateReqSchema);
  const { source_type, source_id, target_type, target_id, relation_type, metadata } = data;
 // 伏笔关系源端仅章（卡片 1.3 + 5.2）：plants/advances/resolves 无条件要求源端为章大纲节点
  if ((HOOK_RELATION_TYPES as readonly string[]).includes(relation_type)) {
    assertHookRelationSourceChapter(project, source_type, source_id);
  }
  let row;
  try {
 // 两条写入不变式（occurs_at 1:n、设定层级防环）已下沉到 db.createRelation——
 // REST 与 AI 执行器共用同一实现，不在此重复判定。
    row = createRelation(
      project.db,
      {
        sourceType: source_type,
        sourceId: source_id,
        targetType: target_type,
        targetId: target_id,
        relationType: relation_type,
        ...(metadata !== undefined ? { metadata: normalizeRelationMetadata(metadata) } : {}),
      },
      project.root,
    );
  } catch (err) {
    throw mapRelationError(err);
  }
  return c.json(
    ok({
      id: row.id,
      relation: {
        sourceType: row.source_type,
        sourceId: row.source_id,
        targetType: row.target_type,
        targetId: row.target_id,
        relationType: row.relation_type,
      },
    }),
    201,
  );
});

// DELETE /api/v1/relation/:id —— 物理删除（不进回收站）
relationRoutes.delete("/:id", (c) => {
  const project = requireCurrentProject();
  const id = c.req.param("id");
  const changes = deleteRelation(project.db, id);
  if (changes === 0) {
    throw new HttpError(404, "RELATION_NOT_FOUND", `关系不存在: ${id}`);
  }
  return c.json(ok({ deleted: true as const }));
});

// PUT /api/v1/relation/:id —— 更新关系元数据（「PUT /relation/:id」：
// metadata 整体替换（非浅合并），清空传 {}；三元组不可变——要改连接请删后重建。
// 404 语义：不存在或已软删（软删关系不可编辑）；db 层 null → 404。
// metadata 经 shared `normalizeRelationMetadata` 归一（label/description trim、空串删键、其余键保留）；
// 与 POST 创建侧同一实现，整体替换非浅合并。
relationRoutes.put("/:id", async (c) => {
  const project = requireCurrentProject();
  const id = c.req.param("id");
  // 空 body / 非法 JSON → ZodError → 400 VALIDATION_ERROR（metadata 必填、strict 拒绝未知键）
  const data = await parseJsonBody(c, relationUpdateMetaReqSchema);
  const metadata = normalizeRelationMetadata(data.metadata);
  const row = updateRelationMetadata(project.db, id, metadata, nowIso());
  if (row === null) {
    throw new HttpError(404, "RELATION_NOT_FOUND", `关系不存在: ${id}`);
  }
  return c.json(ok({ updated: true as const }));
});

/** RelationError → HttpError 映射（文件头注释表） */
export function mapRelationError(err: unknown): never {
  if (err instanceof RelationError) {
    switch (err.code) {
      case "RELATION_EXISTS":
        throw new HttpError(409, "RELATION_EXISTS", err.message);
      case "EVENT_ALREADY_MOUNTED":
 // occurs_at 1:n 重复挂载（G2）——409，与 RELATION_EXISTS 同冲突语义
        throw new HttpError(409, "EVENT_ALREADY_MOUNTED", err.message);
      case "ENDPOINT_NOT_FOUND":
      case "INVALID_RELATION_TYPE":
      // 设定层级自指/成环：建关系时由 db.createRelation 抛出（与 moveSetting 同一错误码）
      case "SETTING_CYCLE":
        throw new HttpError(400, "VALIDATION_ERROR", err.message);
    }
  }
  throw err instanceof Error ? err : new HttpError(500, "INTERNAL_ERROR", "关系操作失败");
}
