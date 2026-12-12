import { z } from "zod";
import {
  DEDUCTION_CHAPTER_COUNT_MAX,
  DEDUCTION_CHAPTER_COUNT_MIN,
  MAX_DEDUCTION_FORBIDDEN_CHARS,
  MAX_DEDUCTION_LABEL_CHARS,
  MAX_DEDUCTION_NAME_CHARS,
  MAX_DEDUCTION_PREMISE_CHARS,
} from "../constants/deduction.js";
import { CHAPTER_FUNCTIONS, CHAPTER_TENSIONS, MAX_NODE_SUMMARY_CHARS, MAX_NODE_TITLE_CHARS } from "../constants/outline.js";
import type { OutlineNode } from "./outline.js";
import { entityTypeSchema, nodeTagsSchema } from "./schema-base.js";

export const deductionAnchorSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("outline"), chapter_id: z.string() }).strict(),
  z.object({ kind: z.literal("draft"), draft_id: z.string(), chapter_id: z.string() }).strict(),
  z.object({ kind: z.literal("volume"), volume_id: z.string() }).strict(),
]);
export type DeductionAnchor = z.infer<typeof deductionAnchorSchema>;

export const deductionEntityRefSchema = z.object({ type: entityTypeSchema, id: z.string() }).strict();
export type DeductionEntityRef = z.infer<typeof deductionEntityRefSchema>;

export const deductionParamsSchema = z
  .object({
    chapter_count: z.number().int().min(DEDUCTION_CHAPTER_COUNT_MIN).max(DEDUCTION_CHAPTER_COUNT_MAX),
    premise: z.string().max(MAX_DEDUCTION_PREMISE_CHARS).optional(),
    goal: z.string().optional(),
    must_include: z.array(deductionEntityRefSchema).optional(),
    forbidden: z.string().max(MAX_DEDUCTION_FORBIDDEN_CHARS).optional(),
    tension: z.enum(CHAPTER_TENSIONS).optional(),
    function: z.enum(CHAPTER_FUNCTIONS).optional(),
    labels: z.tuple([
      z.string().trim().max(MAX_DEDUCTION_LABEL_CHARS).nullable(),
      z.string().trim().max(MAX_DEDUCTION_LABEL_CHARS).nullable(),
      z.string().trim().max(MAX_DEDUCTION_LABEL_CHARS).nullable(),
    ]),
  })
  .strict();
export type DeductionParams = z.infer<typeof deductionParamsSchema>;

export const deductionContextSchema = z
  .object({
    session_id: z.string(),
    parent_candidate_id: z.string().optional(),
    replace_round_id: z.string().optional(),
    params: deductionParamsSchema,
  })
  .strict();
export type DeductionContext = z.infer<typeof deductionContextSchema>;

export const deductionChapterSchema = z.object({
  ord: z.number().int().min(0),
  title: z.string().min(1).max(MAX_NODE_TITLE_CHARS),
  summary: z.string().max(MAX_NODE_SUMMARY_CHARS),
  function: z.enum(CHAPTER_FUNCTIONS).optional(),
  tension: z.enum(CHAPTER_TENSIONS).optional(),
  tags: nodeTagsSchema.optional(),
});
export type DeductionChapter = z.infer<typeof deductionChapterSchema>;

export const deductionCandidateSchema = z.object({
  id: z.string(),
  ord: z.number().int().min(0),
  label: z.string().min(1).max(MAX_DEDUCTION_LABEL_CHARS),
  chapters: z.array(deductionChapterSchema),
});
export type DeductionCandidate = z.infer<typeof deductionCandidateSchema>;

export const deductionRoundSchema = z.object({
  id: z.string(),
  parentCandidateId: z.string().nullable(),
  params: deductionParamsSchema,
  selectedCandidateId: z.string().nullable(),
  createdAt: z.string(),
  candidates: z.array(deductionCandidateSchema),
});
export type DeductionRound = z.infer<typeof deductionRoundSchema>;

export const deductionSessionSchema = z.object({
  id: z.string(),
  name: z.string(),
  anchor: deductionAnchorSchema,
  roundCount: z.number().int().min(0),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DeductionSession = z.infer<typeof deductionSessionSchema>;

export const deductionDraftChapterSchema = z.object({
  id: z.string(),
  title: z.string().min(1).max(MAX_NODE_TITLE_CHARS),
  summary: z.string().max(MAX_NODE_SUMMARY_CHARS),
  function: z.enum(CHAPTER_FUNCTIONS).optional(),
  tension: z.enum(CHAPTER_TENSIONS).optional(),
  tags: nodeTagsSchema.optional(),
});
export type DeductionDraftChapter = z.infer<typeof deductionDraftChapterSchema>;

export const deductionDraftSchema = z.object({
  id: z.string(),
  name: z.string(),
  anchor: deductionAnchorSchema,
  chapters: z.array(deductionDraftChapterSchema),
  promotedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DeductionDraft = z.infer<typeof deductionDraftSchema>;

export const deductionDraftSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  chapterCount: z.number().int().min(0),
  anchor: deductionAnchorSchema,
  promotedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DeductionDraftSummary = z.infer<typeof deductionDraftSummarySchema>;

export const deductionInheritedSchema = z.object({
  kind: z.enum(["outline", "draft"]),
  nodes: z.array(z.object({ id: z.string(), title: z.string(), type: z.enum(["volume", "chapter"]) })),
  broken: z.boolean().optional(),
});
export type DeductionInherited = z.infer<typeof deductionInheritedSchema>;

export const deductionSessionsResSchema = z.object({ sessions: z.array(deductionSessionSchema) });
export type DeductionSessionsRes = z.infer<typeof deductionSessionsResSchema>;

export const deductionSessionCreateReqSchema = z
  .object({
    name: z.string().trim().min(1).max(MAX_DEDUCTION_NAME_CHARS),
    anchor: deductionAnchorSchema,
  })
  .strict();
export type DeductionSessionCreateReq = z.infer<typeof deductionSessionCreateReqSchema>;

export const deductionSessionCreateResSchema = z.object({ session: deductionSessionSchema });
export type DeductionSessionCreateRes = z.infer<typeof deductionSessionCreateResSchema>;

export const deductionSessionDetailResSchema = z.object({
  session: deductionSessionSchema,
  rounds: z.array(deductionRoundSchema),
});
export type DeductionSessionDetailRes = z.infer<typeof deductionSessionDetailResSchema>;

export const deductionSessionPatchReqSchema = z
  .object({
    name: z.string().trim().min(1).max(MAX_DEDUCTION_NAME_CHARS).optional(),
  })
  .strict();
export type DeductionSessionPatchReq = z.infer<typeof deductionSessionPatchReqSchema>;

export const deductionSessionPatchResSchema = z.object({ session: deductionSessionSchema });
export type DeductionSessionPatchRes = z.infer<typeof deductionSessionPatchResSchema>;

export const deductionSessionDeleteResSchema = z.object({ deleted: z.literal(true) });

export const deductionSelectReqSchema = z
  .object({
    round_id: z.string(),
    candidate_id: z.string(),
  })
  .strict();
export type DeductionSelectReq = z.infer<typeof deductionSelectReqSchema>;

export const deductionSelectResSchema = z.object({
  round: z.object({ id: z.string(), selectedCandidateId: z.string().nullable() }),
});
export type DeductionSelectRes = z.infer<typeof deductionSelectResSchema>;

export const deductionDraftCreateReqSchema = z
  .object({
    session_id: z.string(),
    candidate_id: z.string(),
    name: z.string().trim().min(1).max(MAX_DEDUCTION_NAME_CHARS),
  })
  .strict();
export type DeductionDraftCreateReq = z.infer<typeof deductionDraftCreateReqSchema>;

export const deductionDraftCreateResSchema = z.object({ draft: deductionDraftSchema });
export type DeductionDraftCreateRes = z.infer<typeof deductionDraftCreateResSchema>;

export const deductionDraftsResSchema = z.object({ drafts: z.array(deductionDraftSummarySchema) });
export type DeductionDraftsRes = z.infer<typeof deductionDraftsResSchema>;

export const deductionDraftDetailResSchema = z.object({
  draft: deductionDraftSchema,
  inherited: deductionInheritedSchema,
});
export type DeductionDraftDetailRes = z.infer<typeof deductionDraftDetailResSchema>;

export const deductionDraftPatchChapterSchema = z
  .object({
    id: z.string(),
    title: z.string().min(1).max(MAX_NODE_TITLE_CHARS).optional(),
    summary: z.string().max(MAX_NODE_SUMMARY_CHARS).optional(),
    function: z.enum(CHAPTER_FUNCTIONS).optional(),
    tension: z.enum(CHAPTER_TENSIONS).optional(),
    tags: nodeTagsSchema.optional(),
  })
  .strict();
export type DeductionDraftPatchChapter = z.infer<typeof deductionDraftPatchChapterSchema>;

export const deductionDraftPatchReqSchema = z
  .object({
    name: z.string().trim().min(1).max(MAX_DEDUCTION_NAME_CHARS).optional(),
    chapters: z.array(deductionDraftPatchChapterSchema).optional(),
  })
  .strict();
export type DeductionDraftPatchReq = z.infer<typeof deductionDraftPatchReqSchema>;

export const deductionDraftPatchResSchema = z.object({ draft: deductionDraftSchema });
export type DeductionDraftPatchRes = z.infer<typeof deductionDraftPatchResSchema>;

export const deductionDraftDeleteResSchema = z.object({ deleted: z.literal(true) });

export const deductionPromoteReqSchema = z.object({}).strict();
export type DeductionPromoteReq = z.infer<typeof deductionPromoteReqSchema>;

export const deductionPromotedEntrySchema = z.object({
  draftId: z.string(),
  name: z.string(),
  createdNodeIds: z.array(z.string()),
  volumeId: z.string(),
});
export type DeductionPromotedEntry = z.infer<typeof deductionPromotedEntrySchema>;

export const deductionPromoteResSchema = z.object({
  alreadyPromoted: z.boolean(),
  promoted: z.array(deductionPromotedEntrySchema),
  nodes: z.array(z.custom<OutlineNode>()),
});
export type DeductionPromoteRes = z.infer<typeof deductionPromoteResSchema>;
