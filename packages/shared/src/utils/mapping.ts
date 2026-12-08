// 文件字段 ↔ API 字段映射（通用约定指定位置：@whispering233/ai-editor-shared/utils）
// 约定：请求体/查询参数 snake_case，响应体 camelCase，
// outline.json / project.json / data.db 行内部 snake_case；
// **嵌套 data 对象内部字段原样透传**（如 expected_payoff 保持 snake_case，2026-08 修订），
// camelCase 映射仅应用于 API 顶层字段。
// 两侧锚点：T1.1 定义的双套类型（*Row / OutlineFile* / ProjectFileConfig ↔ API 形态）

import type { DeltaRecord, DeltaRow, Entity, EntityRow, RelationRecord, RelationRow } from "../types/entity.js";
import type {
  OutlineChapter,
  OutlineFileChapter,
  OutlineFileNode,
  OutlineFileScene,
  OutlineFileTree,
  OutlineFileVolume,
  OutlineNode,
  OutlineScene,
  OutlineTree,
  OutlineVolume,
} from "../types/outline.js";
import type { ProjectConfig, ProjectFileConfig } from "../types/project.js";
import { DEFAULT_BACKUP_FREQUENCY_MINUTES } from "../constants/backup.js";
import { resolveWorkspaceKind } from "../constants/workspace.js";
import { resolveAuthor } from "../authors/catalog.js";

/** 单层键映射：snake_case → camelCase（仅用于顶层字段，不递归 data） */
export function snakeToCamelKey(key: string): string {
  return key.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());
}

/** 单层键映射：camelCase → snake_case */
export function camelToSnakeKey(key: string): string {
  return key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

// ============ 实体（entities 表 ↔ API） ============

/** EntityRow → Entity（created_at → createdAt、deleted_at → deletedAt；data 原样透传） */
export function mapRowToEntity(row: EntityRow): Entity {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    data: row.data, // 嵌套对象原样透传（2026-08 修订），不做递归 camelCase
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

/** Entity → EntityRow（API → 存储；deletedAt 缺失时置 null） */
export function mapEntityToRow(entity: Entity): EntityRow {
  return {
    id: entity.id,
    type: entity.type,
    name: entity.name,
    data: entity.data,
 // API 形态不暴露 sort_order（列表摘要 sortOrder 由服务端从行提取），映射默认 null
    sort_order: null,
    created_at: entity.createdAt,
    updated_at: entity.updatedAt,
    deleted_at: entity.deletedAt ?? null,
  };
}

// ============ 关系（relation_records 表 ↔ API） ============

/**
 * RelationRow → RelationRecord（字段映射；metadata NULL → undefined）
 * 注意：存储的 updated_at / deleted_at 在 API 形态中不暴露（RelationRecord 仅 createdAt）；
 * sourceName/targetName 为服务端联表填充，Row 本身不含
 */
export function mapRowToRelation(row: RelationRow): RelationRecord {
  return {
    id: row.id,
    sourceType: row.source_type,
    sourceId: row.source_id,
    targetType: row.target_type,
    targetId: row.target_id,
    relationType: row.relation_type,
    metadata: row.metadata ?? undefined,
    createdAt: row.created_at,
  };
}

// ============ Delta（delta_records 表 ↔ API） ============

/** DeltaRow → DeltaRecord（字段映射；changes 原样透传） */
export function mapRowToDelta(row: DeltaRow): DeltaRecord {
  return {
    id: row.id,
    nodeId: row.node_id,
    targetType: row.target_type,
    targetId: row.target_id,
    changes: row.changes,
    description: row.description,
    order: row.order,
    createdAt: row.created_at,
  };
}

// ============ 大纲（outline.json ↔ API，children 递归映射） ============

/** OutlineFileVolume → OutlineVolume（递归映射 children） */
function mapFileVolumeToVolume(file: OutlineFileVolume): OutlineVolume {
  return {
    id: file.id,
    type: "volume",
    title: file.title,
    summary: file.summary,
    data: file.data, // 嵌套 data 原样透传（不做递归 camelCase）
    updatedAt: file.updated_at,
    deleted: file.deleted,
    deletedAt: file.deleted_at,
    children: file.children?.map(mapFileChapterToChapter),
  };
}

/** OutlineFileChapter → OutlineChapter（递归映射 children） */
function mapFileChapterToChapter(file: OutlineFileChapter): OutlineChapter {
  return {
    id: file.id,
    type: "chapter",
    title: file.title,
    summary: file.summary,
    data: file.data, // 嵌套 data 原样透传
    updatedAt: file.updated_at,
    deleted: file.deleted,
    deletedAt: file.deleted_at,
    children: file.children?.map(mapFileSceneToScene),
  };
}

/** OutlineFileScene → OutlineScene（叶子，无 children） */
function mapFileSceneToScene(file: OutlineFileScene): OutlineScene {
  return {
    id: file.id,
    type: "scene",
    title: file.title,
    summary: file.summary,
    data: file.data, // 嵌套 data 原样透传
    updatedAt: file.updated_at,
    deleted: file.deleted,
    deletedAt: file.deleted_at,
  };
}

/** OutlineFileNode → OutlineNode（按 type 分派递归映射；支持**存量**「直挂 root 的 chapter」——
 * 2026-09 前旧数据形状，读容忍；写入侧 `assertCanHold` 已拒绝） */
function mapFileNodeToNode(file: OutlineFileNode): OutlineNode {
  switch (file.type) {
    case "volume":
      return mapFileVolumeToVolume(file);
    case "chapter":
      return mapFileChapterToChapter(file);
    case "scene":
      return mapFileSceneToScene(file);
  }
}

/** OutlineFileTree → OutlineTree（schema_version → schemaVersion；软删字段 deleted_at ↔ deletedAt 一并映射） */
export function mapOutlineFileToTree(file: OutlineFileTree): OutlineTree {
  return {
    id: file.id,
    type: "root",
    schemaVersion: file.schema_version,
 // root.children 为 (volume|chapter) 联合（允许直挂章），按 type 分派映射
    children: file.children.map(mapFileNodeToNode) as OutlineTree["children"],
  };
}

/** OutlineVolume → OutlineFileVolume */
function mapVolumeToFileVolume(node: OutlineVolume): OutlineFileVolume {
  return {
    id: node.id,
    type: "volume",
    title: node.title,
    summary: node.summary,
    data: node.data, // 嵌套 data 原样透传
    updated_at: node.updatedAt,
    deleted: node.deleted,
    deleted_at: node.deletedAt,
    children: node.children?.map(mapChapterToFileChapter),
  };
}

/** OutlineChapter → OutlineFileChapter */
function mapChapterToFileChapter(node: OutlineChapter): OutlineFileChapter {
  return {
    id: node.id,
    type: "chapter",
    title: node.title,
    summary: node.summary,
    data: node.data, // 嵌套 data 原样透传
    updated_at: node.updatedAt,
    deleted: node.deleted,
    deleted_at: node.deletedAt,
    children: node.children?.map(mapSceneToFileScene),
  };
}

/** OutlineScene → OutlineFileScene */
function mapSceneToFileScene(node: OutlineScene): OutlineFileScene {
  return {
    id: node.id,
    type: "scene",
    title: node.title,
    summary: node.summary,
    data: node.data, // 嵌套 data 原样透传
    updated_at: node.updatedAt,
    deleted: node.deleted,
    deleted_at: node.deletedAt,
  };
}

/** OutlineNode → OutlineFileNode（按 type 分派递归映射；支持**存量**「直挂 root 的 chapter」——读容忍） */
function mapNodeToFileNode(node: OutlineNode): OutlineFileNode {
  switch (node.type) {
    case "volume":
      return mapVolumeToFileVolume(node);
    case "chapter":
      return mapChapterToFileChapter(node);
    case "scene":
      return mapSceneToFileScene(node);
  }
}

/** OutlineTree → OutlineFileTree（updatedAt ↔ updated_at、schemaVersion ↔ schema_version） */
export function mapTreeToOutlineFile(tree: OutlineTree): OutlineFileTree {
  return {
    id: tree.id,
    type: "root",
    schema_version: tree.schemaVersion,
    children: tree.children.map(mapNodeToFileNode) as OutlineFileTree["children"],
  };
}

// ============ 项目（project.json ↔ API） ============

/**
 * 备份频率读侧语义（/ project.json，宽松读取）：
 * 字段缺失 → 缺省 10（新项目默认开启）；显式 null / 0 → null（关闭）；
 * 其余数值原样透传（枚举校验只在写侧执行，旧数据脏值不在此拦截）
 */
function resolveBackupFrequencyMinutes(value: number | null | undefined): number | null {
  if (value === undefined) return DEFAULT_BACKUP_FREQUENCY_MINUTES;
  if (value === null || value === 0) return null;
  return value;
}

/** 项目文件配置 → API 配置（camelCase 映射 + kind / author_id 读侧兜底） */
export function mapProjectFileToConfig(file: ProjectFileConfig): ProjectConfig {
  const kind = resolveWorkspaceKind(file.kind); // 缺 kind / 未知值 → 缺省 novel（读侧兜底，不落盘）
  return {
    id: file.id,
    name: file.name,
    language: file.language,
    kind,
 // 预置作家 id：**仅练习工作区有值**，且 author_id 需命中预置清单（缺失 / 未知 → null，不落盘）
    authorId: kind === "practice" ? (resolveAuthor(file.author_id)?.id ?? null) : null,
    schemaVersion: file.schema_version,
    currentPosition: file.current_position,
    deductionNodes: file.deduction_nodes ?? [], // 旧文件缺字段 → 空数组（读侧兜底，不落盘）
    backupFrequencyMinutes: resolveBackupFrequencyMinutes(file.backup_frequency_minutes),
    premise: typeof file.premise === "string" ? file.premise : "", // 旧文件缺键 / 坏值 → 空串（读侧兜底，不落盘）
    storyConcept: typeof file.story_concept === "string" ? file.story_concept : "", // 同上（不进系统提示）
    logline: typeof file.logline === "string" ? file.logline : "", // 同上（进系统提示，排在前提之前）
    createdAt: file.created_at,
    updatedAt: file.updated_at,
  };
}

/** ProjectConfig → ProjectFileConfig（全量映射：backup_frequency_minutes / deduction_nodes 恒写入——本函数非 patch 路径，
 * 写全对象即显式；`prompt` 已移除——新写入不产生该字段）。
 * **`kind` 不在此映射**：工作区类型只在创建时显式写入，读侧兜底不回写（见 ProjectFileConfig.kind） */
export function mapConfigToProjectFile(config: ProjectConfig): ProjectFileConfig {
  return {
    id: config.id,
    name: config.name,
    language: config.language,
    schema_version: config.schemaVersion,
    current_position: config.currentPosition,
    deduction_nodes: config.deductionNodes,
    backup_frequency_minutes: config.backupFrequencyMinutes,
    premise: config.premise,
    story_concept: config.storyConcept,
    logline: config.logline,
    created_at: config.createdAt,
    updated_at: config.updatedAt,
  };
}
