import type { DictionaryEntityType } from "../constants/entity.js";

export type EntityType = "character" | "setting" | "location" | "hook" | "event" | "timepoint" | "reference";

export interface Entity {
  id: string;
  type: EntityType;
  name: string;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface EntitySummary {
  id: string;
  type: EntityType;
  name: string;
  summary: Record<string, unknown>;
  parentId?: string;
  parentName?: string;
  sortOrder?: number;
  createdAt: string;
  updatedAt: string;
}

export interface EntityDirectoryItem extends EntitySummary {
  type: DictionaryEntityType;
  alias?: string;
}

export interface EntityRow {
  id: string;
  type: EntityType;
  name: string;
  data: Record<string, unknown>;
  sort_order: number | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface RelationRecord {
  id: string;
  sourceType: string;
  sourceId: string;
  sourceName?: string;
  targetType: string;
  targetId: string;
  targetName?: string;
  relationType: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface RelationPathNode {
  type: string;
  id: string;
  name: string;
}

export interface RelationPathEdge {
  from: string;
  to: string;
  relationType: string;
}

export interface RelationPath {
  nodes: RelationPathNode[];
  edges: RelationPathEdge[];
}

export interface RelationQueryResult {
  relations: RelationRecord[];
  paths?: RelationPath[];
}

export interface RelationRow {
  id: string;
  source_type: string;
  source_id: string;
  target_type: string;
  target_id: string;
  relation_type: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export type DeltaOp = "set" | "update" | "add" | "remove";

export interface DeltaChange {
  field: string;
  op: DeltaOp;
  from?: string | number | null;
  to?: string | number | null;
  value?: string | number;
}

export interface DeltaRecord {
  id: string;
  nodeId: string;
  targetType: string;
  targetId: string;
  targetName?: string;
  changes: DeltaChange[];
  description: string;
  order: number;
  createdAt: string;
}

export interface DeltaRow {
  id: string;
  node_id: string;
  target_type: string;
  target_id: string;
  changes: DeltaChange[];
  description: string;
  order: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface AppliedDeltaSkippedChange {
  index: number;
  field: string;
  expected: unknown;
  actual: unknown;
}

export interface AppliedDelta {
  nodeId: string;
  description: string;
  changes: unknown[];
  skipped?: AppliedDeltaSkippedChange[];
}

export interface DeltaConflict {
  deltaId: string;
  field: string;
  expected: unknown;
  actual: unknown;
}

export interface ComputeStateResult {
  targetType: string;
  targetId: string;
  atNodeId: string;
  state: Record<string, unknown>;
  appliedDeltas: AppliedDelta[];
  conflicts: DeltaConflict[];
}
