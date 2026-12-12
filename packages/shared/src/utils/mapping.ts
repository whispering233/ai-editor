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

export function snakeToCamelKey(key: string): string {
  return key.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());
}

export function camelToSnakeKey(key: string): string {
  return key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

export function mapRowToEntity(row: EntityRow): Entity {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    data: row.data,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export function mapEntityToRow(entity: Entity): EntityRow {
  return {
    id: entity.id,
    type: entity.type,
    name: entity.name,
    data: entity.data,
    sort_order: null,
    created_at: entity.createdAt,
    updated_at: entity.updatedAt,
    deleted_at: entity.deletedAt ?? null,
  };
}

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

function mapFileVolumeToVolume(file: OutlineFileVolume): OutlineVolume {
  return {
    id: file.id,
    type: "volume",
    title: file.title,
    summary: file.summary,
    data: file.data,
    updatedAt: file.updated_at,
    deleted: file.deleted,
    deletedAt: file.deleted_at,
    children: file.children?.map(mapFileChapterToChapter),
  };
}

function mapFileChapterToChapter(file: OutlineFileChapter): OutlineChapter {
  return {
    id: file.id,
    type: "chapter",
    title: file.title,
    summary: file.summary,
    data: file.data,
    updatedAt: file.updated_at,
    deleted: file.deleted,
    deletedAt: file.deleted_at,
    children: file.children?.map(mapFileSceneToScene),
  };
}

function mapFileSceneToScene(file: OutlineFileScene): OutlineScene {
  return {
    id: file.id,
    type: "scene",
    title: file.title,
    summary: file.summary,
    data: file.data,
    updatedAt: file.updated_at,
    deleted: file.deleted,
    deletedAt: file.deleted_at,
  };
}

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

export function mapOutlineFileToTree(file: OutlineFileTree): OutlineTree {
  return {
    id: file.id,
    type: "root",
    schemaVersion: file.schema_version,
    children: file.children.map(mapFileNodeToNode) as OutlineTree["children"],
  };
}

function mapVolumeToFileVolume(node: OutlineVolume): OutlineFileVolume {
  return {
    id: node.id,
    type: "volume",
    title: node.title,
    summary: node.summary,
    data: node.data,
    updated_at: node.updatedAt,
    deleted: node.deleted,
    deleted_at: node.deletedAt,
    children: node.children?.map(mapChapterToFileChapter),
  };
}

function mapChapterToFileChapter(node: OutlineChapter): OutlineFileChapter {
  return {
    id: node.id,
    type: "chapter",
    title: node.title,
    summary: node.summary,
    data: node.data,
    updated_at: node.updatedAt,
    deleted: node.deleted,
    deleted_at: node.deletedAt,
    children: node.children?.map(mapSceneToFileScene),
  };
}

function mapSceneToFileScene(node: OutlineScene): OutlineFileScene {
  return {
    id: node.id,
    type: "scene",
    title: node.title,
    summary: node.summary,
    data: node.data,
    updated_at: node.updatedAt,
    deleted: node.deleted,
    deleted_at: node.deletedAt,
  };
}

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

export function mapTreeToOutlineFile(tree: OutlineTree): OutlineFileTree {
  return {
    id: tree.id,
    type: "root",
    schema_version: tree.schemaVersion,
    children: tree.children.map(mapNodeToFileNode) as OutlineFileTree["children"],
  };
}

function resolveBackupFrequencyMinutes(value: number | null | undefined): number | null {
  if (value === undefined) return DEFAULT_BACKUP_FREQUENCY_MINUTES;
  if (value === null || value === 0) return null;
  return value;
}

export function mapProjectFileToConfig(file: ProjectFileConfig): ProjectConfig {
  const kind = resolveWorkspaceKind(file.kind);
  return {
    id: file.id,
    name: file.name,
    language: file.language,
    kind,
    authorId: kind === "practice" ? (resolveAuthor(file.author_id)?.id ?? null) : null,
    schemaVersion: file.schema_version,
    currentPosition: file.current_position,
    deductionNodes: file.deduction_nodes ?? [],
    backupFrequencyMinutes: resolveBackupFrequencyMinutes(file.backup_frequency_minutes),
    premise: typeof file.premise === "string" ? file.premise : "",
    storyConcept: typeof file.story_concept === "string" ? file.story_concept : "",
    logline: typeof file.logline === "string" ? file.logline : "",
    createdAt: file.created_at,
    updatedAt: file.updated_at,
  };
}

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
