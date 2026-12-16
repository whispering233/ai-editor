import { z } from "zod";
import { CHARACTER_PRIORITIES, DEFAULT_ENTITY_LIST_LIMIT, DICTIONARY_ENTITY_TYPES, MAX_ENTITY_LIST_LIMIT, MAX_ENTITY_NAME_CHARS } from "../constants/entity.js";
import { normalizeRelationType, relationTypeSyntaxError } from "../utils/relation-type.js";
import { NOVEL_TXT_LAYOUTS } from "../utils/novel-export.js";
import { HOOK_STATUSES, PAYOFF_TIMING } from "../constants/hook.js";
import { CONFLICT_LEVELS, CHAPTER_FUNCTIONS, CHAPTER_TENSIONS, MAX_CHAPTER_RESULT_SUMMARY_CHARS, MAX_NODE_SUMMARY_CHARS, MAX_NODE_TITLE_CHARS, OUTLINE_STATUS } from "../constants/outline.js";
import { ANALYSIS_LIMITS } from "../constants/analysis.js";
import { MAX_PROMPT_OVERRIDE_CHARS, PROMPT_KEYS } from "../constants/prompt.js";
import { MENTION_DEFAULT_CHAPTER_LIMIT, MENTION_MAX_CHAPTER_LIMIT } from "../constants/mentions.js";
import { INLINE_SUGGESTION_BEFORE_CHARS } from "../constants/inline-suggestion.js";
import { ANNOTATION_KINDS, ANNOTATION_STATUSES } from "../constants/annotation.js";
import { SEARCH_LIMIT_DEFAULT, SEARCH_LIMIT_MAX, SEARCH_QUERY_MAX_CHARS } from "../constants/search.js";
import {
  MAX_PROJECT_LOGLINE_CHARS,
  MAX_PROJECT_PREMISE_CHARS,
  MAX_PROJECT_STORY_CONCEPT_CHARS,
} from "../constants/project.js";
import { BACKUP_FREQUENCIES } from "../constants/backup.js";
import { WORKSPACE_KINDS } from "../constants/workspace.js";
import {
  MAX_PRACTICE_BRIEF_CHARS,
  MAX_PRACTICE_DRAFT_CHARS,
  MAX_PRACTICE_EXCERPT_LABEL_CHARS,
  MAX_PRACTICE_SAMPLE_CHARS,
  MAX_PRACTICE_STYLE_PACK_CHARS,
  MAX_PRACTICE_TOPIC_CHARS,
} from "../constants/practice.js";
import type { ComputeStateResult, DeltaRecord, EntitySummary, ProjectAgents, ProjectConfig, RelationRecord } from "./index.js";
import type { EntityDirectoryItem } from "./entity.js";
import type { CloudBackupEntry, CloudImportBookResult, CloudRemoteBooksResult } from "./cloud.js";
import { entityTypeSchema, nodeTagsSchema } from "./schema-base.js";
import { deductionContextSchema } from "./deduction.js";
import { CONTEXT_SESSION_TYPES, CONTEXT_TEXT_KINDS } from "../constants/context-report.js";
import { TOOL_FAMILIES } from "../constants/tool.js";

export * from "./deduction.js";

export { entityTypeSchema, nodeTagsSchema } from "./schema-base.js";

const timestampFields = { createdAt: z.string(), updatedAt: z.string() };
const idNameFields = { id: z.string(), name: z.string() };
const entityIdentityFields = { id: z.string(), type: entityTypeSchema, name: z.string() };
const targetPairFields = { targetType: z.string(), targetId: z.string() };
const targetSnakeFields = { target_type: z.string(), target_id: z.string() };
const idPathFields = { id: z.string(), path: z.string() };
const pathNameFields = { path: z.string(), name: z.string() };
const idPathNameFields = { id: z.string(), path: z.string(), name: z.string() };
const unknownRecordSchema = z.record(z.string(), z.unknown());

export const projectLanguageSchema = z.enum(["zh", "en"]);

export const workspaceKindSchema = z.enum(WORKSPACE_KINDS);

export const ERROR_CODES = [
  "VALIDATION_ERROR",
  "ENTITY_NOT_FOUND",
  "RELATION_EXISTS",
  "EVENT_ALREADY_MOUNTED",
  "RELATION_NOT_FOUND",
  "OUTLINE_NODE_NOT_FOUND",
  "OUTLINE_ANCESTOR_DELETED",
  "INVALID_PROJECT_PATH",
  "KIND_MISMATCH",
  "PRACTICE_NOT_FOUND",
  "PROPOSAL_STALE",
  "PROPOSAL_NOT_FOUND",
  "PROPOSAL_PROJECT_MISMATCH",
  "SCHEMA_VERSION_MISMATCH",
  "PROJECT_VERSION_NEWER",
  "BACKUP_TARGET_EXISTS",
  "SESSION_NOT_FOUND",
  "SESSION_BUSY",
  "CHAT_BUSY",
  "BRANCH_TARGET_MISSING",
  "THINKING_NOT_FOUND",
  "DOCUMENT_STALE",
  "SNAPSHOT_NOT_FOUND",
  "DEDUCTION_SESSION_NOT_FOUND",
  "DEDUCTION_DRAFT_NOT_FOUND",
  "DEDUCTION_ANCHOR_BROKEN",
  "DEDUCTION_DRAFT_PROMOTED",
  "ANNOTATION_NOT_FOUND",
  "DELTA_CONFLICT",
  "TOOL_RESULT_TOO_LARGE",
] as const;

export const errorCodeSchema = z.enum(ERROR_CODES);

export type ErrorCode = z.infer<typeof errorCodeSchema>;

export function apiSuccessSchema<T extends z.ZodType>(dataSchema: T) {
  return z.object({
    success: z.literal(true),
    data: dataSchema,
  });
}

export const apiErrorSchema = z.object({
  success: z.literal(false),
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    fields: z.array(z.string()).optional(),
  }),
});

export type ApiError = z.infer<typeof apiErrorSchema>;

export const characterDataSchema = z.looseObject({
  role: z.string().optional(),
  description: z.string().optional(),
  alias: z.string().optional(),
  gender: z.string().optional(),
  age: z.union([z.string(), z.number()]).optional(),
  race: z.string().optional(),
  personality: z.array(z.string()).optional(),
  motivation: z.string().optional(),
  ability_panel: z.unknown().optional(),
  custom_fields: unknownRecordSchema.optional(),
  priority: z.enum(CHARACTER_PRIORITIES).nullable().optional(),
});

export const settingDataSchema = z.looseObject({
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
  rules: z.array(z.string()).optional(),
  custom_fields: unknownRecordSchema.optional(),
});

export const locationDataSchema = z.looseObject({
  type: z.string().optional(),
  parent_id: z.string().optional(),
  description: z.string().optional(),
  custom_fields: unknownRecordSchema.optional(),
});

export const hookDataSchema = z.looseObject({
  status: z.enum(HOOK_STATUSES).optional(),
  category: z.string().optional(),
  expected_payoff: z.string().optional(),
  payoff_timing: z.enum(PAYOFF_TIMING).optional(),
  half_life: z.number().int().positive().optional(),
  is_core: z.boolean().optional(),
  notes: z.string().optional(),
  expected_resolve_node_id: z.string().nullable().optional(),
});

export const eventDataSchema = z.looseObject({
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
});

export const timepointDataSchema = z.looseObject({});

export const referenceDataSchema = z.looseObject({
  type: z.string().optional(),
  url: z.string().optional(),
  content: z.string().optional(),
  tags: z.array(z.string()).optional(),
});

export const ENTITY_DATA_SCHEMAS = {
  character: characterDataSchema,
  setting: settingDataSchema,
  location: locationDataSchema,
  hook: hookDataSchema,
  event: eventDataSchema,
  timepoint: timepointDataSchema,
  reference: referenceDataSchema,
} as const;

export const projectConfigSchema: z.ZodType<ProjectConfig> = z.object({
  ...idNameFields,
  language: projectLanguageSchema,
  kind: workspaceKindSchema,
  authorId: z.string().nullable(),
  schemaVersion: z.number().int(),
  currentPosition: z.string().nullable(),
  deductionNodes: z.array(z.string()),
  backupFrequencyMinutes: z.number().int().nullable(),
  premise: z.string(),
  storyConcept: z.string(),
  logline: z.string(),
  ...timestampFields,
});

export const projectCreateReqSchema = z.strictObject({
  path: z.string(),
  config: z
    .strictObject({
      name: z.string().optional(),
      language: projectLanguageSchema.optional(),
      kind: workspaceKindSchema.optional(),
      author_id: z.string().optional(),
    })
    .optional(),
});
export type ProjectCreateReq = z.infer<typeof projectCreateReqSchema>;

export const projectCreateResSchema = z.object({
  ...idPathFields,
  created: z.literal(true),
});
export type ProjectCreateRes = z.infer<typeof projectCreateResSchema>;

export const projectOpenReqSchema = z.strictObject({
  path: z.string(),
});

export const projectOpenResSchema = z.object({
  ...idNameFields,
  language: projectLanguageSchema,
  config: projectConfigSchema,
  rebuilt: z.literal(true).optional(),
  migrated: z.literal(true).optional(),
  fromVersion: z.number().optional(),
});
export type ProjectOpenRes = z.infer<typeof projectOpenResSchema>;

export const projectCloseResSchema = z.object({
  saved: z.literal(true),
});
export type ProjectCloseRes = z.infer<typeof projectCloseResSchema>;

export const projectDeleteReqSchema = z.strictObject({
  path: z.string(),
  force: z.boolean().optional(),
  delete_remote: z.boolean().optional(),
});

export const projectDeleteResSchema = z.object({
  deleted: z.literal(true),
  path: z.string(),
  pushed: z.object({ fileName: z.string() }).optional(),
  remoteDeleted: z.literal(true).optional(),
  remoteError: z.object({ code: z.string(), message: z.string() }).optional(),
});
export type ProjectDeleteReq = z.infer<typeof projectDeleteReqSchema>;
export type ProjectDeleteRes = z.infer<typeof projectDeleteResSchema>;

export const projectListResSchema = z.object({
  rootPath: z.string(),
  books: z.array(
    z.object({
      ...idNameFields,
      path: z.string(),
      kind: workspaceKindSchema,
      authorId: z.string().nullable(),
      updatedAt: z.string(),
    }),
  ),
  unreadable: z.array(
    z.object({
      name: z.string(),
      path: z.string(),
      reason: z.string(),
    }),
  ),
});
export type ProjectListRes = z.infer<typeof projectListResSchema>;
export type ProjectListBook = ProjectListRes["books"][number];
export type ProjectListUnreadable = ProjectListRes["unreadable"][number];

export const projectConfigUpdateReqSchema = z.strictObject({
  name: z.string().optional(),
  language: projectLanguageSchema.optional(),
  current_position: z.string().nullable().optional(),
  deduction_nodes: z.array(z.string()).optional(),
  backup_frequency_minutes: z.union(BACKUP_FREQUENCIES.map((v) => z.literal(v))).nullable().optional(),
  premise: z.string().max(MAX_PROJECT_PREMISE_CHARS).optional(),
  story_concept: z.string().max(MAX_PROJECT_STORY_CONCEPT_CHARS).optional(),
  logline: z.string().max(MAX_PROJECT_LOGLINE_CHARS).optional(),
});
export type ProjectConfigUpdateReq = z.infer<typeof projectConfigUpdateReqSchema>;

export const projectConfigUpdateResSchema = z.object({
  updated: z.literal(true),
});
export type ProjectConfigUpdateRes = z.infer<typeof projectConfigUpdateResSchema>;

export const projectAgentsGetResSchema: z.ZodType<ProjectAgents> = z.object({
  content: z.string(),
  exists: z.boolean(),
  updatedAt: z.string().nullable(),
});

export const projectAgentsPutReqSchema = z.strictObject({
  content: z.string(),
});

export const projectAgentsPutResSchema = z.object({
  saved: z.literal(true),
  updatedAt: z.string(),
});
export type ProjectAgentsPutRes = z.infer<typeof projectAgentsPutResSchema>;

export const projectBackupReqSchema = z.strictObject({
  name: z.string().optional(),
});
export type ProjectBackupReq = z.infer<typeof projectBackupReqSchema>;

export const projectBackupRenameReqSchema = z.strictObject({
  fileName: z.string(),
  name: z.string().optional(),
});
export type ProjectBackupRenameReq = z.infer<typeof projectBackupRenameReqSchema>;

export const PROJECT_EXPORT_FILE_NAMES = ["project.json", "outline.json", "data.db"] as const;

export const AGENTS_FILE_NAME = "AGENTS.md";

export const PROMPTS_FILE_NAME = "prompts.json";

export const PROJECT_EXPORT_OPTIONAL_FILE_NAMES = [AGENTS_FILE_NAME, PROMPTS_FILE_NAME] as const;

export const novelRangeQueryFields = {
  from_chapter_id: z.string().min(1).optional(),
  to_chapter_id: z.string().min(1).optional(),
} as const;

export const projectExportNovelRangeQuerySchema = z.object(novelRangeQueryFields);

export const projectExportNovelTxtQuerySchema = z.object({
  layout: z.enum(NOVEL_TXT_LAYOUTS).optional(),
  ...novelRangeQueryFields,
});

export type ProjectExportNovelTxtQuery = z.infer<typeof projectExportNovelTxtQuerySchema>;

export const projectImportResSchema = z.object({
  imported: z.literal(true),
  ...idPathNameFields,
  mode: z.enum(["restored", "new"]),
});
export type ProjectImportRes = z.infer<typeof projectImportResSchema>;

export { normalizeRelationMetadata } from "../utils/relation-metadata.js";
export type { RelationMetadata } from "../utils/relation-metadata.js";

export const relationRecordSchema: z.ZodType<RelationRecord> = z.object({
  id: z.string(),
  sourceType: z.string(),
  sourceId: z.string(),
  sourceName: z.string().optional(),
  ...targetPairFields,
  targetName: z.string().optional(),
  relationType: z.string(),
  metadata: unknownRecordSchema.optional(),
  createdAt: z.string(),
});

const entitySummaryObject = z.object({
  ...entityIdentityFields,
  summary: unknownRecordSchema,
  parentId: z.string().optional(),
  parentName: z.string().optional(),
  sortOrder: z.number().int().optional(),
  ...timestampFields,
});

export const entitySummarySchema: z.ZodType<EntitySummary> = entitySummaryObject;

export const entityDirectoryItemSchema: z.ZodType<EntityDirectoryItem> = entitySummaryObject.extend({
  type: z.enum(DICTIONARY_ENTITY_TYPES),
  alias: z.string().optional(),
});

export const entityDirectoryResSchema = z.object({
  items: z.array(entityDirectoryItemSchema),
});
export type EntityDirectoryRes = z.infer<typeof entityDirectoryResSchema>;

export const entityListQuerySchema = z.object({
  q: z.string().optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(MAX_ENTITY_LIST_LIMIT).default(DEFAULT_ENTITY_LIST_LIMIT),
  sort: z.enum(["name", "created_at", "updated_at", "priority"]).optional(),
  order: z.enum(["asc", "desc"]).optional(),
  tag: z.string().optional(),
  parent_id: z.string().optional(),
  url: z.string().optional(),
});

export const entityListResSchema = z.object({
  items: z.array(entitySummarySchema),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
});
export type EntityListRes = z.infer<typeof entityListResSchema>;

export const entityDetailResSchema = z.object({
  ...entityIdentityFields,
  data: unknownRecordSchema,
  relations: z.array(relationRecordSchema),
  deltaCount: z.number().int(),
  ...timestampFields,
});
export type EntityDetailRes = z.infer<typeof entityDetailResSchema>;

export const characterMentionsQuerySchema = z.object({
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(MENTION_MAX_CHAPTER_LIMIT).default(MENTION_DEFAULT_CHAPTER_LIMIT),
});

const characterMentionChapterSchema = z.object({
  chapterId: z.string(),
  chapterLabel: z.string(),
  chapterTitle: z.string(),
  chapterNumber: z.number().int(),
  count: z.number().int(),
  snippets: z.array(z.string()),
});

export const characterMentionsResSchema = z.object({
  items: z.array(characterMentionChapterSchema),
  totalChapters: z.number().int(),
  totalMentions: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
  hasMore: z.boolean(),
  first: characterMentionChapterSchema
    .pick({ chapterId: true, chapterLabel: true, chapterTitle: true, chapterNumber: true })
    .nullable(),
  indexable: z.boolean(),
});
export type CharacterMentionsRes = z.infer<typeof characterMentionsResSchema>;

export const entityCreateReqSchema = z.strictObject({
  name: z.string().min(1).max(MAX_ENTITY_NAME_CHARS),
  data: unknownRecordSchema.optional(),
});
export type EntityCreateReq = z.infer<typeof entityCreateReqSchema>;

export const entityCreateResSchema = z.object({
  ...entityIdentityFields,
  data: unknownRecordSchema,
  createdAt: z.string(),
});
export type EntityCreateRes = z.infer<typeof entityCreateResSchema>;

export const entityUpdateReqSchema = z.strictObject({
  name: z.string().min(1).max(MAX_ENTITY_NAME_CHARS).optional(),
  data: unknownRecordSchema.optional(),
});
export type EntityUpdateReq = z.infer<typeof entityUpdateReqSchema>;

export const entityUpdateResSchema = z.object({
  id: z.string(),
  updated: z.literal(true),
});

export const entityDeleteResSchema = z.object({
  deleted: z.literal(true),
  cascaded: z.object({
    relations: z.number().int(),
    deltas: z.number().int(),
  }),
});
export type EntityDeleteRes = z.infer<typeof entityDeleteResSchema>;

export const relationPathSchema = z.object({
  nodes: z.array(z.object({ type: z.string(), id: z.string(), name: z.string() })),
  edges: z.array(z.object({ from: z.string(), to: z.string(), relationType: z.string() })),
});

export const relationQuerySchema = z.object({
  source_type: z.string().optional(),
  source_id: z.string().optional(),
  target_type: z.string().optional(),
  target_id: z.string().optional(),
  relation_type: z.string().optional(),
  depth: z.coerce.number().int().min(1).max(3),
});

export const relationQueryResSchema = z.object({
  relations: z.array(relationRecordSchema),
  paths: z.array(relationPathSchema).optional(),
});
export type RelationQueryRes = z.infer<typeof relationQueryResSchema>;

export const relationCreateReqSchema = z.strictObject({
  source_type: z.string(),
  source_id: z.string(),
  ...targetSnakeFields,
  relation_type: z
    .string()
    .transform(normalizeRelationType)
    .superRefine((value, ctx) => {
      const message = relationTypeSyntaxError(value);
      if (message !== null) ctx.addIssue({ code: "custom", message });
    }),
  metadata: unknownRecordSchema.optional(),
});
export type RelationCreateReq = z.infer<typeof relationCreateReqSchema>;

export const relationCreateResSchema = z.object({
  id: z.string(),
  relation: z.object({
    sourceType: z.string(),
    sourceId: z.string(),
    ...targetPairFields,
    relationType: z.string(),
  }),
});
export type RelationCreateRes = z.infer<typeof relationCreateResSchema>;

export const relationUpdateMetaReqSchema = z.strictObject({
  metadata: unknownRecordSchema,
});

export const relationDeleteResSchema = z.object({
  deleted: z.literal(true),
});

export const deltaOpSchema = z.enum(["set", "update", "add", "remove"]);

export const deltaChangeSchema = z.object({
  field: z.string(),
  op: deltaOpSchema,
  from: z.union([z.string(), z.number()]).nullable().optional(),
  to: z.union([z.string(), z.number()]).nullable().optional(),
  value: z.union([z.string(), z.number()]).optional(),
});

export const deltaRecordSchema: z.ZodType<DeltaRecord> = z.object({
  id: z.string(),
  nodeId: z.string(),
  ...targetPairFields,
  targetName: z.string().optional(),
  changes: z.array(deltaChangeSchema),
  description: z.string(),
  order: z.number().int(),
  createdAt: z.string(),
});

export const deltaCreateReqSchema = z.strictObject({
  node_id: z.string(),
  ...targetSnakeFields,
  changes: z.array(deltaChangeSchema).min(1),
  description: z.string(),
});
export type DeltaCreateReq = z.infer<typeof deltaCreateReqSchema>;

export const deltaCreateResSchema = z.object({
  id: z.string(),
  applied: deltaRecordSchema,
});
export type DeltaCreateRes = z.infer<typeof deltaCreateResSchema>;

export const deltaByNodeResSchema = z.object({
  nodeId: z.string(),
  deltas: z.array(deltaRecordSchema),
});
export type DeltaByNodeRes = z.infer<typeof deltaByNodeResSchema>;

export const deltaComputeReqSchema = z.strictObject({
  ...targetSnakeFields,
  at_node_id: z.string(),
});
export type DeltaComputeReq = z.infer<typeof deltaComputeReqSchema>;

export const deltaComputeResSchema: z.ZodType<ComputeStateResult> = z.object({
  ...targetPairFields,
  atNodeId: z.string(),
  state: unknownRecordSchema,
  appliedDeltas: z.array(
    z.object({
      nodeId: z.string(),
      description: z.string(),
      changes: z.array(z.unknown()),
      skipped: z
        .array(
          z.object({
            index: z.number().int(),
            field: z.string(),
            expected: z.unknown(),
            actual: z.unknown(),
          }),
        )
        .optional(),
    }),
  ),
  conflicts: z.array(
    z.object({
      deltaId: z.string(),
      field: z.string(),
      expected: z.unknown(),
      actual: z.unknown(),
    }),
  ),
});

export const sceneDataSchema = z.looseObject({
  goal: z.string().max(1000).optional(),
  conflict_levels: z.array(z.enum(CONFLICT_LEVELS)).optional(),
  value_from: z.string().max(200).optional(),
  value_to: z.string().max(200).optional(),
  tags: nodeTagsSchema.optional(),
});

export const chapterDataSchema = z.looseObject({
  reversal: z.string().max(1000).optional(),
  climax_scene: z.string().optional(),
  status: z.enum(OUTLINE_STATUS).optional(),
  tags: nodeTagsSchema.optional(),
  function: z.enum(CHAPTER_FUNCTIONS).optional(),
  tension: z.enum(CHAPTER_TENSIONS).optional(),
  result_summary: z.string().max(MAX_CHAPTER_RESULT_SUMMARY_CHARS).optional(),
});

export const volumeDataSchema = z.looseObject({
  climax_scene: z.string().optional(),
  inciting_scene: z.string().optional(),
});

export const OUTLINE_NODE_DATA_SCHEMAS = {
  scene: sceneDataSchema,
  chapter: chapterDataSchema,
  volume: volumeDataSchema,
} as const;

export const outlineNodeSchema: z.ZodTypeAny = z.lazy(() =>
  z.object({
    id: z.string(),
    type: z.enum(["volume", "chapter", "scene"]),
    title: z.string(),
    summary: z.string().optional(),
    data: unknownRecordSchema.optional(),
    updatedAt: z.string(),
    deleted: z.boolean().optional(),
    deletedAt: z.string().optional(),
    children: z.array(outlineNodeSchema).optional(),
    metadata: z
      .object({
        hookCount: z.number().int().optional(),
        charCount: z.number().int().optional(),
        deltaCount: z.number().int().optional(),
        textLength: z.number().int().optional(),
        documentUpdatedAt: z.string().optional(),
      })
      .optional(),
  }),
);

export const outlineTreeSchema = z.object({
  id: z.literal("root"),
  type: z.literal("root"),
  schemaVersion: z.number().int(),
  children: z.array(outlineNodeSchema),
});

export const outlineGetQuerySchema = z.object({
  with_metadata: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

export const outlineCreateReqSchema = z.strictObject({
  type: z.enum(["volume", "chapter", "scene"]),
  title: z.string().min(1).max(MAX_NODE_TITLE_CHARS),
  parent_id: z.string(),
  summary: z.string().max(MAX_NODE_SUMMARY_CHARS).optional(),
  data: unknownRecordSchema.optional(),
});
export type OutlineCreateReq = z.infer<typeof outlineCreateReqSchema>;

export const outlineCreateResSchema = z.object({
  id: z.string(),
  type: z.enum(["volume", "chapter", "scene"]),
  title: z.string(),
  parentId: z.string().nullable(),
  updatedAt: z.string(),
});
export type OutlineCreateRes = z.infer<typeof outlineCreateResSchema>;

export const outlineUpdateReqSchema = z.strictObject({
  title: z.string().min(1).max(MAX_NODE_TITLE_CHARS).optional(),
  summary: z.string().max(MAX_NODE_SUMMARY_CHARS).optional(),
  data: unknownRecordSchema.optional(),
});
export type OutlineUpdateReq = z.infer<typeof outlineUpdateReqSchema>;

export const outlineUpdateResSchema = z.object({
  updated: z.literal(true),
});

export const outlineMoveReqSchema = z.strictObject({
  parent_id: z.string(),
  order: z.number().int().min(0),
});
export type OutlineMoveReq = z.infer<typeof outlineMoveReqSchema>;

export const outlineMoveResSchema = z.object({
  moved: z.literal(true),
  previousParentId: z.string(),
  newParentId: z.string(),
});
export type OutlineMoveRes = z.infer<typeof outlineMoveResSchema>;

export const entityMoveReqSchema = z.strictObject({
  order: z.number().int().min(0),
});
export type EntityMoveReq = z.infer<typeof entityMoveReqSchema>;

export const entityMoveResSchema = z.object({
  moved: z.literal(true),
});
export type EntityMoveRes = z.infer<typeof entityMoveResSchema>;

export const settingMoveReqSchema = z.strictObject({
  parent_id: z.string().nullable(),
  order: z.number().int().min(0).optional(),
});

export const eventMoveToReqSchema = z.strictObject({
  timepoint_id: z.string().nullable(),
  order: z.number().int().min(0),
});
export type EventMoveToReq = z.infer<typeof eventMoveToReqSchema>;

export const outlineDeleteResSchema = z.object({
  deleted: z.literal(true),
  cascaded: z.object({
    children: z.number().int(),
    relations: z.number().int(),
    deltas: z.number().int(),
  }),
});
export type OutlineDeleteRes = z.infer<typeof outlineDeleteResSchema>;

export const trashListResSchema = z.object({
  entities: z.array(
    z.object({ id: z.string(), type: z.string(), name: z.string(), deletedAt: z.string() }),
  ),
  nodes: z.array(
    z.object({ id: z.string(), type: z.string(), title: z.string(), deletedAt: z.string() }),
  ),
});

export const trashRestoreEntityResSchema = z.object({
  restored: z.literal(true),
  restoredRelations: z.number().int(),
  restoredDeltas: z.number().int(),
});
export type TrashRestoreEntityRes = z.infer<typeof trashRestoreEntityResSchema>;

export const trashRestoreNodeResSchema = z.object({
  restored: z.literal(true),
  restoredChildren: z.number().int(),
  restoredRelations: z.number().int(),
  restoredDeltas: z.number().int(),
});
export type TrashRestoreNodeRes = z.infer<typeof trashRestoreNodeResSchema>;

export const trashPurgeResSchema = z.object({
  purged: z.literal(true),
});
export type TrashPurgeRes = z.infer<typeof trashPurgeResSchema>;

export const trashClearResSchema = z.object({
  purgedEntities: z.number().int(),
  purgedNodes: z.number().int(),
});

export type TrashClearRes = z.infer<typeof trashClearResSchema>;

export const manuscriptGetResSchema = z.object({
  chapterNodeId: z.string(),
  content: z.string(),
  updatedAt: z.string().nullable(),
  charCount: z.number().int(),
});

export const manuscriptPutReqSchema = z.strictObject({
  content: z.string(),
  base_updated_at: z.string().optional(),
  force_snapshot: z.boolean().optional(),
});

export const manuscriptPutResSchema = z.object({
  updated: z.literal(true),
  updatedAt: z.string(),
  charCount: z.number().int(),
});
export const manuscriptTextResSchema = z.object({
  chapterNodeId: z.string(),
  text: z.string(),
  charCount: z.number().int().nonnegative(),
});
export type ManuscriptTextRes = z.infer<typeof manuscriptTextResSchema>;

export type ManuscriptGetRes = z.infer<typeof manuscriptGetResSchema>;
export type ManuscriptPutReq = z.infer<typeof manuscriptPutReqSchema>;
export type ManuscriptPutRes = z.infer<typeof manuscriptPutResSchema>;

export const manuscriptRestoreReqSchema = z.strictObject({
  snapshot_id: z.number().int().positive(),
});
export type ManuscriptRestoreReq = z.infer<typeof manuscriptRestoreReqSchema>;

export const writingStatsResSchema = z.object({
  today: z.string(),
  totalChars: z.number().int(),
  totalDays: z.number().int(),
  days: z.array(
    z.object({
      date: z.string(),
      chars: z.number().int(),
    }),
  ),
});
export type WritingStatsRes = z.infer<typeof writingStatsResSchema>;

export const textAnalysisKeywordSchema = z.object({
  word: z.string(),
  count: z.number().int().positive(),
  chapters: z.number().int().positive(),
});
export type TextAnalysisKeyword = z.infer<typeof textAnalysisKeywordSchema>;

const textAnalysisKeywordsReqSchema = z.strictObject({
  min_doc_freq: z.number().int().min(ANALYSIS_LIMITS.minDocFreq.min).max(ANALYSIS_LIMITS.minDocFreq.max).optional(),
  min_doc_ratio: z.number().min(ANALYSIS_LIMITS.minDocRatio.min).max(ANALYSIS_LIMITS.minDocRatio.max).optional(),
  min_count: z.number().int().min(ANALYSIS_LIMITS.minCount.min).max(ANALYSIS_LIMITS.minCount.max).optional(),
});

const textAnalysisWordListSchema = z
  .array(z.string().trim().min(1).max(ANALYSIS_LIMITS.wordList.maxChars))
  .max(ANALYSIS_LIMITS.wordList.maxItems);

export const textAnalysisReqSchema = z.strictObject({
  keywords: textAnalysisKeywordsReqSchema.optional(),
  entity_exempt: z.boolean().optional(),
  stopwords: textAnalysisWordListSchema.optional(),
  keep_words: textAnalysisWordListSchema.optional(),
});
export type TextAnalysisReq = z.infer<typeof textAnalysisReqSchema>;

export const textAnalysisResSchema = z.object({
  summary: z.object({
    chapters: z.number().int().nonnegative(),
    chars: z.number().int().nonnegative(),
  }),
  words: z.array(
    z.object({
      word: z.string(),
      count: z.number().int().positive(),
      chapters: z.number().int().positive(),
      kind: z.enum(["entity", "plain"]),
    }),
  ),
  keywords: z.object({
    entities: z.array(textAnalysisKeywordSchema),
    plain: z.array(textAnalysisKeywordSchema),
  }),
});
export type TextAnalysisRes = z.infer<typeof textAnalysisResSchema>;

export const annotationReviewContextSchema = z.strictObject({
  chapter_id: z.string().min(1),
});

export type AnnotationReviewContext = z.infer<typeof annotationReviewContextSchema>;

export const completionContextSchema = z.strictObject({
  chapter_id: z.string().min(1),
  before_cursor: z.string().max(INLINE_SUGGESTION_BEFORE_CHARS),
});

export const chatSendReqSchema = z.strictObject({
  message: z.string(),
  session_id: z.string().optional(),
  branch: z.enum(["edit", "regenerate"]).optional(),
  branch_from: z.string().min(1).optional(),
  context: z
    .object({
      focus_entity_type: entityTypeSchema.optional(),
      focus_entity_id: z.string().optional(),
      focus_node_id: z.string().optional(),
      focus_deduction: z.boolean().optional(),
      deduction_prep: z.boolean().optional(),
      practice_sample_id: z.string().optional(),
      practice_free_piece_id: z.string().optional(),
      deduction: deductionContextSchema.optional(),
      completion: completionContextSchema.optional(),
      annotation_review: annotationReviewContextSchema.optional(),
    })
    .optional(),
}).superRefine((value, ctx) => {
    const review = value.context?.annotation_review;
    if (review !== undefined) {
      if (value.context?.deduction !== undefined) {
        ctx.addIssue({ code: "custom", path: ["context", "annotation_review"], message: "annotation_review 与 deduction 互斥" });
      }
      if (value.context?.completion !== undefined) {
        ctx.addIssue({ code: "custom", path: ["context", "annotation_review"], message: "annotation_review 与 completion 互斥" });
      }
    }
    if (value.branch !== undefined && value.branch_from !== undefined) {
      ctx.addIssue({ code: "custom", path: ["branch_from"], message: "branch 与 branch_from 互斥" });
      return;
    }
    if (value.branch !== undefined) {
      if (value.session_id === undefined) {
        ctx.addIssue({ code: "custom", path: ["session_id"], message: "branch 需要 session_id（新会话没有可回退的消息）" });
      }
      if (value.context !== undefined) {
        ctx.addIssue({ code: "custom", path: ["context"], message: "branch 与 context 互斥（编辑历史消息不重新注入聚焦段）" });
      }
      if (value.branch === "edit" && value.message.trim() === "") {
        ctx.addIssue({ code: "custom", path: ["message"], message: "branch=edit 的 message 不能为空" });
      }
    }
    if (value.branch_from !== undefined) {
      if (value.session_id === undefined) {
        ctx.addIssue({ code: "custom", path: ["session_id"], message: "branch_from 需要 session_id" });
      }
      if (value.message.trim() === "") {
        ctx.addIssue({ code: "custom", path: ["message"], message: "branch_from 的 message 不能为空" });
      }
      if (
        value.context?.deduction !== undefined ||
        value.context?.completion !== undefined ||
        value.context?.annotation_review !== undefined
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["context"],
          message:
            "branch_from 与 context.deduction / context.completion / context.annotation_review 互斥（回退分支不重新注入本轮上下文）",
        });
      }
    }
  });
export type ChatSendReq = z.infer<typeof chatSendReqSchema>;

export const chatSessionSummarySchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  lastMessage: z.string(),
  messageCount: z.number().int(),
  ...timestampFields,
});

export const chatSessionsResSchema = z.object({
  sessions: z.array(chatSessionSummarySchema),
});
export type ChatSessionsRes = z.infer<typeof chatSessionsResSchema>;

export const chatContextUsageSchema = z.object({
  tokens: z.number().nonnegative().nullable(),
  percent: z.number().nonnegative().nullable(),
  contextWindow: z.number().int().positive(),
  estimated: z.literal(true).optional(),
});
export type ChatContextUsage = z.infer<typeof chatContextUsageSchema>;

export const chatUsageSchema = z.object({
  input: z.number().nonnegative(),
  output: z.number().nonnegative(),
  cacheRead: z.number().nonnegative(),
  cacheWrite: z.number().nonnegative(),
  total: z.number().nonnegative(),
  cost: z.number().nonnegative(),
  cacheHitRate: z.number().min(0).max(1).optional(),
  subscription: z.boolean(),
});
export type ChatUsage = z.infer<typeof chatUsageSchema>;

export const chatSpeedSchema = z.object({
  outputTokens: z.number().positive(),
  ms: z.number().nonnegative(),
  tps: z.number().positive(),
});
export type ChatSpeed = z.infer<typeof chatSpeedSchema>;

export const chatThinkingPreviewSchema = z.object({
  preview: z.string(),
  deferred: z.literal(true),
  blockIndex: z.number().int(),
  length: z.number().int(),
});

export type ChatSessionMessage = z.infer<typeof chatMessagesResSchema>["messages"][number];
export type ChatThinkingPreview = z.infer<typeof chatThinkingPreviewSchema>;
export type ChatSessionSummary = z.infer<typeof chatSessionSummarySchema>;

export const chatBranchAlternativeSchema = z.object({
  leafId: z.string(),
  questionPreview: z.string(),
  answerPreview: z.string(),
  continuable: z.boolean(),
  createdAt: z.string(),
});
export type ChatBranchAlternative = z.infer<typeof chatBranchAlternativeSchema>;

export const chatBranchPointSchema = z.object({
  messageId: z.string(),
  alternatives: z.array(chatBranchAlternativeSchema).min(1),
});
export type ChatBranchPoint = z.infer<typeof chatBranchPointSchema>;

export const chatBranchMetaSchema = z.object({
  leafId: z.string().nullable(),
  activeLeafId: z.string().nullable(),
  branchPoints: z.array(chatBranchPointSchema),
});

export const chatMessagesResSchema = z.object({
  sessionId: z.string(),
  messages: z.array(
    z.object({
      id: z.string(),
      role: z.enum(["user", "assistant", "tool"]),
      content: z.string().nullable().optional(),
      thinking: z.array(chatThinkingPreviewSchema).optional(),
      toolCalls: z.array(z.unknown()).optional(),
      toolCallId: z.string().nullable().optional(),
      isError: z.boolean().optional(),
      createdAt: z.string(),
    }),
  ),
  usage: chatUsageSchema,
  contextUsage: chatContextUsageSchema.optional(),
}).extend(chatBranchMetaSchema.shape);
export type ChatMessagesRes = z.infer<typeof chatMessagesResSchema>;

export const chatBranchesResSchema = chatBranchMetaSchema;
export type ChatBranchesRes = z.infer<typeof chatBranchesResSchema>;

export const chatThinkingResSchema = z.object({
  thinking: z.string(),
});
export type ChatThinkingRes = z.infer<typeof chatThinkingResSchema>;

export const chatSessionDeleteResSchema = z.object({
  deleted: z.literal(true),
});
export type ChatSessionDeleteRes = z.infer<typeof chatSessionDeleteResSchema>;

export const proposalConfirmResSchema = z.object({
  confirmed: z.literal(true),
  result: z.unknown(),
});
export type ProposalConfirmRes = z.infer<typeof proposalConfirmResSchema>;

export const proposalRejectResSchema = z.object({
  rejected: z.literal(true),
});
export type ProposalRejectRes = z.infer<typeof proposalRejectResSchema>;

export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

export const modelInfoSchema = z.object({
  id: z.string(),
  provider: z.string(),
  displayName: z.string(),
  contextWindow: z.number(),
  maxTokens: z.number(),
  reasoning: z.boolean(),
});
export type LlmModelInfo = z.infer<typeof modelInfoSchema>;

export const settingsProviderSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  authConfigured: z.boolean(),
  authSource: z.string().optional(),
  models: z.array(modelInfoSchema),
});
export type SettingsProvider = z.infer<typeof settingsProviderSchema>;

export const settingsLlmGetResSchema = z.object({
  provider: z.string(),
  model: z.string(),
  thinkingLevel: z.enum(THINKING_LEVELS),
  providers: z.array(settingsProviderSchema),
});
export type SettingsLlmGetRes = z.infer<typeof settingsLlmGetResSchema>;

export const settingsLlmPutReqSchema = z.strictObject({
  provider: z.string().optional(),
  model: z.string().optional(),
  thinking_level: z.enum(THINKING_LEVELS).optional(),
  api_key: z.object({ provider: z.string(), key: z.string() }).optional(),
});
export type SettingsLlmPutReq = z.infer<typeof settingsLlmPutReqSchema>;

export const settingsLlmPutResSchema = z.object({
  saved: z.literal(true),
});
export type SettingsLlmPutRes = z.infer<typeof settingsLlmPutResSchema>;

export const searchConfigFileSchema = z.strictObject({
  apiKey: z.string().optional(),
});
export type SearchConfigFile = z.infer<typeof searchConfigFileSchema>;

export const CONFIG_FILE_NAMES = ["auth.json", "models.json", "settings.json", "search.json"] as const;
export type ConfigFileName = (typeof CONFIG_FILE_NAMES)[number];

export const settingsPiDirResSchema = z.object({
  dir: z.string(),
  defaultDir: z.string(),
});
export type SettingsPiDirRes = z.infer<typeof settingsPiDirResSchema>;

export const settingsPiDirPutReqSchema = z.strictObject({
  dir: z.string(),
});

export const promptsBuiltinSchema = z.object({
  novel: z.string(),
  practice: z.string(),
  deduction: z.string(),
  completion: z.string(),
});

const promptOverrideFields = {
  novel: z.string().optional(),
  practice: z.string().optional(),
  deduction: z.string().optional(),
  completion: z.string().optional(),
};

export const projectPromptsResSchema = z.object({
  enabled: z.boolean(),
  fileStatus: z.enum(["ok", "missing", "invalid"]),
  error: z.string().optional(),
  maxChars: z.number().int().positive(),
  keys: z.array(z.enum(PROMPT_KEYS)),
  builtin: promptsBuiltinSchema,
  prompts: z.object(promptOverrideFields),
  legacy: z
    .object({
      prompts: z.strictObject(promptOverrideFields),
    })
    .optional(),
});
export type PromptsFileStatus = z.infer<typeof projectPromptsResSchema>["fileStatus"];
export type ProjectPromptsRes = z.infer<typeof projectPromptsResSchema>;

export const projectPromptsPutReqSchema = z.strictObject({
  enabled: z.boolean(),
  prompts: z.strictObject({
    novel: z.string().max(MAX_PROMPT_OVERRIDE_CHARS).optional(),
    practice: z.string().max(MAX_PROMPT_OVERRIDE_CHARS).optional(),
    deduction: z.string().max(MAX_PROMPT_OVERRIDE_CHARS).optional(),
    completion: z.string().max(MAX_PROMPT_OVERRIDE_CHARS).optional(),
  }),
});

export const configFileGetResSchema = z.object({
  name: z.enum(CONFIG_FILE_NAMES),
  exists: z.boolean(),
  content: z.string(),
});
export type ConfigFileGetRes = z.infer<typeof configFileGetResSchema>;

export const configFilePutReqSchema = z.strictObject({
  content: z.string(),
});

export const configFilePutResSchema = z.object({
  saved: z.literal(true),
});

export const namesResolveReqSchema = z.strictObject({
  ids: z.array(z.string()).max(50),
});

export const namesResolveResSchema = z.object({
  names: z.record(z.string(), z.object({ label: z.string(), name: z.string() }).nullable()),
});

export type NamesResolveResult = z.infer<typeof namesResolveResSchema>;

export const practiceFeedbackSchema = z.object({
  dimensions: z.array(
    z.object({
      name: z.string(),
      sample_trait: z.string(),
      draft_trait: z.string(),
      sample_quotes: z.array(z.string()),
      draft_quotes: z.array(z.string()),
      advice: z.string(),
    }),
  ),
  summary: z.string().optional(),
});
export type PracticeFeedbackCard = z.infer<typeof practiceFeedbackSchema>;

export const practiceFeedbackReadSchema = z
  .custom<PracticeFeedbackCard>(
    (value) => typeof value === "object" && value !== null && !Array.isArray(value),
  )
  .nullable();

export const practiceTopicSourceSchema = z.enum(["user", "ai"]);
export type PracticeTopicSource = z.infer<typeof practiceTopicSourceSchema>;

export const practiceSampleSummarySchema = z.object({
  id: z.string(),
  workId: z.string().nullable(),
  excerptLabel: z.string(),
  charCount: z.number().int(),
  hasDraft: z.boolean(),
  hasFeedback: z.boolean(),
  ...timestampFields,
});
export type PracticeSampleSummary = z.infer<typeof practiceSampleSummarySchema>;

export const practiceSamplesResSchema = z.object({ samples: z.array(practiceSampleSummarySchema) });
export type PracticeSamplesRes = z.infer<typeof practiceSamplesResSchema>;

export const practiceSampleCreateReqSchema = z.strictObject({
  work_id: z.string().nullable().optional(),
  excerpt_label: z.string().trim().max(MAX_PRACTICE_EXCERPT_LABEL_CHARS).optional(),
  text: z.string().trim().min(1).max(MAX_PRACTICE_SAMPLE_CHARS),
});

export const practiceSampleDetailResSchema = z.object({
  id: z.string(),
  workId: z.string().nullable(),
  excerptLabel: z.string(),
  text: z.string(),
  draft: z.string(),
  feedback: practiceFeedbackReadSchema,
  ...timestampFields,
});
export type PracticeSampleDetail = z.infer<typeof practiceSampleDetailResSchema>;

export const practicePieceSummarySchema = z.object({
  id: z.string(),
  topic: z.string(),
  brief: z.string(),
  topicSource: practiceTopicSourceSchema,
  charCount: z.number().int(),
  hasDraft: z.boolean(),
  hasFeedback: z.boolean(),
  ...timestampFields,
});
export type PracticePieceSummary = z.infer<typeof practicePieceSummarySchema>;

export const practicePiecesResSchema = z.object({ pieces: z.array(practicePieceSummarySchema) });
export type PracticePiecesRes = z.infer<typeof practicePiecesResSchema>;

export const practicePieceCreateReqSchema = z.strictObject({
  topic_source: practiceTopicSourceSchema,
  topic: z.string().trim().max(MAX_PRACTICE_TOPIC_CHARS).optional(),
  brief: z.string().trim().max(MAX_PRACTICE_BRIEF_CHARS).optional(),
}).superRefine((value, ctx) => {
    const topic = value.topic ?? "";
    if (value.topic_source === "user" && topic === "") {
      ctx.addIssue({ code: "custom", path: ["topic"], message: "用户自拟题目不能为空" });
      return;
    }
    if (value.topic_source === "ai" && topic !== "") {
      ctx.addIssue({ code: "custom", path: ["topic"], message: "让 AI 出题时题目必须留空" });
    }
  });

export const practicePieceDetailResSchema = z.object({
  id: z.string(),
  topic: z.string(),
  brief: z.string(),
  topicSource: practiceTopicSourceSchema,
  draft: z.string(),
  feedback: practiceFeedbackReadSchema,
  ...timestampFields,
});
export type PracticePieceDetail = z.infer<typeof practicePieceDetailResSchema>;

export const practiceDraftPutReqSchema = z.strictObject({
  draft: z.string().max(MAX_PRACTICE_DRAFT_CHARS),
});

export const practiceDraftPutResSchema = z.object({ updatedAt: z.string() });
export type PracticeDraftPutRes = z.infer<typeof practiceDraftPutResSchema>;

export const practiceDeleteResSchema = z.object({ deleted: z.literal(true) });
export type PracticeDeleted = z.infer<typeof practiceDeleteResSchema>;

export const practiceStylePackResSchema = z.object({
  authorId: z.string(),
  content: z.string(),
  customized: z.boolean(),
  updatedAt: z.string().nullable(),
});
export type PracticeStylePack = z.infer<typeof practiceStylePackResSchema>;

export const practiceStylePackPutReqSchema = z.strictObject({
  content: z.string().trim().min(1).max(MAX_PRACTICE_STYLE_PACK_CHARS),
});

export const cloudConfigPutReqSchema = z.strictObject({
  url: z.string().optional(),
  username: z.string().optional(),
  password: z.string().optional(),
  device: z.string().optional(),
  autoPush: z.boolean().optional(),
});
export type CloudConfigPutReq = z.infer<typeof cloudConfigPutReqSchema>;

export const cloudPushReqSchema = z.strictObject({
  file_name: z.string().optional(),
  force: z.boolean().optional(),
});
export type CloudPushReq = z.infer<typeof cloudPushReqSchema>;

export const cloudPullReqSchema = z.strictObject({
  file_name: z.string().optional(),
});
export type CloudPullReq = z.infer<typeof cloudPullReqSchema>;

export const cloudBackupEntrySchema: z.ZodType<CloudBackupEntry> = z.object({
  fileName: z.string(),
  createdAt: z.string(),
  kind: z.enum(["auto", "manual"]),
  name: z.string().optional(),
  device: z.string(),
  stats: z.object({ characters: z.number(), settings: z.number(), chapters: z.number() }).optional(),
  size: z.number(),
});

export const cloudRemoteBooksResSchema: z.ZodType<CloudRemoteBooksResult> = z.object({
  books: z.array(
    z.object({
      dirName: z.string(),
      name: z.string().nullable(),
      projectId: z.string().nullable(),
      localExists: z.boolean(),
      backups: z.array(cloudBackupEntrySchema),
    }),
  ),
});

export const cloudImportBookReqSchema = z.strictObject({
  dir_name: z.string(),
  file_name: z.string().optional(),
});
export type CloudImportBookReq = z.infer<typeof cloudImportBookReqSchema>;

export const cloudImportBookResSchema: z.ZodType<CloudImportBookResult> = z.object({
  imported: z.literal(true),
  ...idPathNameFields,
  fileName: z.string(),
  size: z.number(),
});

export const contextSessionsResSchema = z.object({
  chat: z.array(chatSessionSummarySchema),
  deduction: z.array(chatSessionSummarySchema),
  completion: z.array(chatSessionSummarySchema),
});
export type ContextSessionsRes = z.infer<typeof contextSessionsResSchema>;

export const contextSystemSectionSchema = z.object({
  name: z.string(),
  label: z.string(),
  chars: z.number().int().nonnegative(),
  preview: z.string(),
});

export const contextToolFamilyEntrySchema = z.object({
  family: z.enum(TOOL_FAMILIES),
  label: z.string(),
  count: z.number().int().nonnegative(),
  chars: z.number().int().nonnegative(),
});

export const contextToolEntrySchema = z.object({
  name: z.string(),
  family: z.enum(TOOL_FAMILIES),
  chars: z.number().int().nonnegative(),
  descriptionChars: z.number().int().nonnegative(),
  paramsChars: z.number().int().nonnegative(),
  preview: z.string(),
});

export const contextTurnSchema = z.object({
  entryId: z.string(),
  index: z.number().int().positive(),
  chars: z.number().int().nonnegative(),
  messages: z.number().int().nonnegative(),
  images: z.number().int().nonnegative(),
  user: z.number().int().nonnegative(),
  assistant: z.number().int().nonnegative(),
  toolResult: z.number().int().nonnegative(),
  thinking: z.number().int().nonnegative(),
  other: z.number().int().nonnegative(),
  toolNames: z.array(z.string()),
  preview: z.string(),
});
export type ContextReportTurn = z.infer<typeof contextTurnSchema>;

export const contextReportResSchema = z.object({
  session: z.object({
    id: z.string(),
    type: z.enum(CONTEXT_SESSION_TYPES),
    name: z.string().optional(),
    model: z.string().nullable(),
    thinkingLevel: z.string(),
    ...timestampFields,
    entries: z.number().int().nonnegative(),
  }),
  totals: z.object({
    chars: z.number().int().nonnegative(),
    images: z.number().int().nonnegative(),
    turns: z.number().int().nonnegative(),
    messages: z.number().int().nonnegative(),
    leading: z.object({
      chars: z.number().int().nonnegative(),
      messages: z.number().int().nonnegative(),
    }),
  }),
  lastRequest: z
    .object({
      tokens: z.number().int().nonnegative(),
      input: z.number().int().nonnegative(),
      cacheRead: z.number().int().nonnegative(),
      cacheWrite: z.number().int().nonnegative(),
      trailingMessages: z.number().int().nonnegative(),
    })
    .optional(),
  compactions: z.array(
    z.object({
      entryId: z.string(),
      tokensBefore: z.number().int().nonnegative(),
      summaryChars: z.number().int().nonnegative(),
    }),
  ),
  system: z.object({
    available: z.boolean(),
    chars: z.number().int().nonnegative(),
    sections: z.array(contextSystemSectionSchema),
  }),
  tools: z.object({
    chars: z.number().int().nonnegative(),
    families: z.array(contextToolFamilyEntrySchema),
    items: z.array(contextToolEntrySchema),
  }),
  turns: z.array(contextTurnSchema),
  turnsOmitted: z.number().int().nonnegative(),
});
export type ContextReport = z.infer<typeof contextReportResSchema>;

export const contextTextQuerySchema = z.object({
  kind: z.enum(CONTEXT_TEXT_KINDS),
  name: z.string().optional(),
  key: z.string().optional(),
});
export type ContextTextQuery = z.infer<typeof contextTextQuerySchema>;

export const contextTextResSchema = z.object({
  kind: z.enum(CONTEXT_TEXT_KINDS),
  text: z.string(),
  chars: z.number().int().nonnegative(),
  truncated: z.boolean(),
});
export type ContextTextRes = z.infer<typeof contextTextResSchema>;

export const searchQuerySchema = z.object({
  q: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(1).max(SEARCH_QUERY_MAX_CHARS)),
  limit: z.coerce.number().int().min(1).max(SEARCH_LIMIT_MAX).default(SEARCH_LIMIT_DEFAULT),
});
export type SearchQuery = z.infer<typeof searchQuerySchema>;

export const searchChapterHitSchema = z.object({
  chapterId: z.string(),
  title: z.string(),
  chapterNumber: z.number().int(),
  snippet: z.string(),
});
export type SearchChapterHit = z.infer<typeof searchChapterHitSchema>;

export const searchEntityHitSchema = z.object({
  type: entityTypeSchema,
  ...idNameFields,
});
export type SearchEntityHit = z.infer<typeof searchEntityHitSchema>;

export const searchChaptersGroupSchema = z.object({
  items: z.array(searchChapterHitSchema),
  total: z.number().int().nonnegative(),
  truncated: z.boolean(),
});
export const searchEntitiesGroupSchema = z.object({
  items: z.array(searchEntityHitSchema),
  total: z.number().int().nonnegative(),
  truncated: z.boolean(),
});

export const searchResSchema = z.object({
  q: z.string(),
  chapters: searchChaptersGroupSchema,
  entities: searchEntitiesGroupSchema,
});
export type SearchRes = z.infer<typeof searchResSchema>;

export const diagnosticsSeveritySchema = z.enum(["error", "warning"]);
const diagnosticsSeverityField = { severity: diagnosticsSeveritySchema };
export type DiagnosticsSeverity = z.infer<typeof diagnosticsSeveritySchema>;

export const diagnosticsRelationRuleSchema = z.enum([
  "symmetric_missing",
  "mutually_exclusive",
  "mutual_kill",
]);
export type DiagnosticsRelationRule = z.infer<typeof diagnosticsRelationRuleSchema>;

const diagnosticsEntityRefSchema = z.object(entityIdentityFields);

export const annotationStatusSchema = z.enum(ANNOTATION_STATUSES);

export const annotationKindSchema = z.enum(ANNOTATION_KINDS);

export const annotationItemSchema = z.object({
  id: z.string(),
  chapterId: z.string(),
  quote: z.string(),
  body: z.string(),
  author: z.literal("ai"),
  status: annotationStatusSchema,
  kind: annotationKindSchema,
  ...timestampFields,
});

export const annotationListResSchema = z.object({
  items: z.array(annotationItemSchema),
  counts: z.object({
    open: z.number().int().nonnegative(),
    resolved: z.number().int().nonnegative(),
    dismissed: z.number().int().nonnegative(),
  }),
});

export const annotationPatchReqSchema = z.strictObject({
  status: annotationStatusSchema,
});

export const annotationPatchResSchema = z.object({
  id: z.string(),
  status: annotationStatusSchema,
  updatedAt: z.string(),
});

export const annotationDeleteResSchema = z.object({ deleted: z.literal(true) });

export const annotationListQuerySchema = z.object({
  chapter_id: z.string().min(1),
});

export type AnnotationItem = z.infer<typeof annotationItemSchema>;
export type AnnotationListRes = z.infer<typeof annotationListResSchema>;
export type AnnotationPatchReq = z.infer<typeof annotationPatchReqSchema>;
export type AnnotationPatchRes = z.infer<typeof annotationPatchResSchema>;
export type AnnotationDeleteRes = z.infer<typeof annotationDeleteResSchema>;
export type AnnotationListQuery = z.infer<typeof annotationListQuerySchema>;

export const diagnosticsHealthResSchema = z.object({
  generatedAt: z.string(),
  scanned: z.object({
    entities: z.number().int().nonnegative(),
    relations: z.number().int().nonnegative(),
    chapters: z.number().int().nonnegative(),
    hooks: z.number().int().nonnegative(),
  }),
  truncated: z.boolean(),
  counts: z.object({
    error: z.number().int().nonnegative(),
    warning: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
  }),
  groups: z.object({
    entityIssues: z.array(
      z.object({
        entityId: z.string(),
        entityType: entityTypeSchema,
        entityName: z.string(),
        ...diagnosticsSeverityField,
        field: z.string(),
        description: z.string(),
      }),
    ),
    relationConflicts: z.array(
      z.object({
        rule: diagnosticsRelationRuleSchema,
        ...diagnosticsSeverityField,
        entityA: diagnosticsEntityRefSchema,
        entityB: diagnosticsEntityRefSchema,
        field: z.literal("relations"),
        description: z.string(),
      }),
    ),
    orphans: z.object({
      unusedCharacters: z.array(
        z.object({
          ...idNameFields,
          lastActiveChapter: z.number().int().nullable(),
          ...diagnosticsSeverityField,
          description: z.string(),
        }),
      ),
      unresolvedDeltas: z.array(
        z.object({
          id: z.string(),
          nodeId: z.string(),
          ...targetPairFields,
          reason: z.string(),
          ...diagnosticsSeverityField,
          description: z.string(),
        }),
      ),
      danglingRelations: z.array(
        z.object({
          id: z.string(),
          sourceId: z.string(),
          targetId: z.string(),
          relationType: z.string(),
          reason: z.string(),
          ...diagnosticsSeverityField,
        }),
      ),
      inconsistentSoftDeletes: z.array(
        z.object({
          kind: z.enum(["relation", "delta"]),
          recordId: z.string(),
          nodeId: z.string().nullable(),
          endpointId: z.string().nullable(),
          ...diagnosticsSeverityField,
          description: z.string(),
        }),
      ),
    }),
    hookHealth: z.object({
      currentChapter: z.number().int().nullable(),
      activeCount: z.number().int().nonnegative(),
      stale: z.array(z.object({ id: z.string(), name: z.string(), severity: z.literal("warning") })),
      overdue: z.array(z.object({ id: z.string(), name: z.string(), severity: z.literal("warning") })),
      blockedChains: z.array(
        z.object({
          hookId: z.string(),
          hookName: z.string(),
          blockedBy: z.array(z.object({ id: z.string(), name: z.string() })),
          severity: z.literal("warning"),
        }),
      ),
      writtenUnresolved: z.array(
        z.object({
          ...idNameFields,
          status: z.string(),
          expectedResolveNodeId: z.string(),
          expectedResolveChapterNumber: z.number().int(),
          expectedResolveChapterTitle: z.string(),
          severity: z.literal("warning"),
        }),
      ),
    }),
  }),
});
export type DiagnosticsHealthRes = z.infer<typeof diagnosticsHealthResSchema>;

export const healthResSchema = z.object({ status: z.literal("ok") });

export const manuscriptSnapshotsResSchema = z.object({
  snapshots: z.array(
    z.object({ seq: z.number().int(), createdAt: z.string(), charCount: z.number().int() }),
  ),
});
export type ManuscriptSnapshotsRes = z.infer<typeof manuscriptSnapshotsResSchema>;

export const manuscriptSnapshotDetailResSchema = z.object({
  seq: z.number().int(),
  createdAt: z.string(),
  charCount: z.number().int(),
  content: z.string(),
});
export type ManuscriptSnapshotDetailRes = z.infer<typeof manuscriptSnapshotDetailResSchema>;

export const hookExpectedResSchema = z.object({
  items: z.array(z.object({ id: z.string(), name: z.string(), status: z.enum(HOOK_STATUSES) })),
});
export type HookExpectedRes = z.infer<typeof hookExpectedResSchema>;

export const hookWrittenUnresolvedResSchema = z.object({
  items: z.array(
    z.object({
      ...idNameFields,
      status: z.enum(HOOK_STATUSES),
      expectedResolveNodeId: z.string(),
      expectedResolveChapterNumber: z.number().int(),
      expectedResolveChapterTitle: z.string(),
    }),
  ),
});
export type HookWrittenUnresolvedRes = z.infer<typeof hookWrittenUnresolvedResSchema>;

export const projectBackupRestoreResSchema = z.object({
  restored: z.literal(true),
  snapshot: z.object({ fileName: z.string(), createdAt: z.string() }),
});
export type ProjectBackupRestoreRes = z.infer<typeof projectBackupRestoreResSchema>;

export const projectRenameResSchema = z.object({
  renamed: z.literal(true),
  ...pathNameFields,
});
export type ProjectRenameRes = z.infer<typeof projectRenameResSchema>;

export const relationUpdateResSchema = z.object({ updated: z.literal(true) });
export type RelationUpdateRes = z.infer<typeof relationUpdateResSchema>;
