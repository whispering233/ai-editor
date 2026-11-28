// 剧情推演类型 + zod schema（**端点契约单源**：docs/api/140-api-deduction.md 的字段逐个对应）
//
// 命名口径（同 `api.ts` 文件头）：**请求体 snake_case / 响应体 camelCase**。
// **两处有意例外（`DeductionAnchor` / `DeductionParams`）**：它们是**输入形状**，又会在响应里原样回显
// （`session.anchor` / `draft.anchor` / `round.params`）——若响应侧再 camelCase 一份，
// 落库（tools）、注入展开（server）、提升解析（server）三处都要各写一层字段转换，收益为零，
// 且转换漏一处就是静默错值。故两者统一 snake_case，**不参与响应侧 camelCase 约定**。
//
// 本文件只依赖叶子模块（constants + `schema-base.ts`）：**禁止 import `./api.js`**——
// `api.ts` 的 `chatSendReqSchema` 要引用本文件的 `deductionContextSchema`，反向引用会形成循环初始化。

import { z } from "zod";
import {
  DEDUCTION_CANDIDATES_PER_ROUND,
  DEDUCTION_CHAPTER_COUNT_MAX,
  DEDUCTION_CHAPTER_COUNT_MIN,
  MAX_DEDUCTION_LABEL_CHARS,
  MAX_DEDUCTION_NAME_CHARS,
} from "../constants/deduction.js";
import { CHAPTER_FUNCTIONS, CHAPTER_TENSIONS, MAX_NODE_SUMMARY_CHARS, MAX_NODE_TITLE_CHARS } from "../constants/outline.js";
import type { OutlineNode } from "./outline.js";
import { entityTypeSchema, nodeTagsSchema } from "./schema-base.js";

// ============ 输入形状（snake_case；响应里原样透传） ============

/**
 * 推演起点（判别联合，**禁止裸 id**）：`outline` = 主大纲的章；`draft` = 某份副大纲的生成章。
 * 提升时要按 `kind` 决定是否递归提升上游 draft——裸 id 只能靠猜，故形状上强制带 `kind`。
 */
export const deductionAnchorSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("outline"), chapter_id: z.string() }).strict(),
  z.object({ kind: z.literal("draft"), draft_id: z.string(), chapter_id: z.string() }).strict(),
]);
export type DeductionAnchor = z.infer<typeof deductionAnchorSchema>;

/** 必含 / 禁忌要素引用（`{ type, id }`）：`type` 复用实体类型枚举，不新增枚举 */
export const deductionEntityRefSchema = z.object({ type: entityTypeSchema, id: z.string() }).strict();
export type DeductionEntityRef = z.infer<typeof deductionEntityRefSchema>;

/**
 * 一轮推演的参数（**随轮落档**，不是推演级设置）：缺省键 = 不约束（不是空值语义）。
 * `labels` = 三格走向标签，每格可为 `null`（= 让 AI 自定）；固定三元组（"混合标签"要能只改一格）。
 */
export const deductionParamsSchema = z
  .object({
    chapter_count: z.number().int().min(DEDUCTION_CHAPTER_COUNT_MIN).max(DEDUCTION_CHAPTER_COUNT_MAX),
    goal: z.string().optional(), // 本轮目标（自由文本；缺省 = 不约束）
    must_include: z.array(deductionEntityRefSchema).optional(),
    forbidden: z.array(deductionEntityRefSchema).optional(),
    tension: z.enum(CHAPTER_TENSIONS).optional(), // 张力度（复用章枚举）
    function: z.enum(CHAPTER_FUNCTIONS).optional(), // 叙事功能（复用章枚举）
    labels: z.tuple([
      z.string().trim().max(MAX_DEDUCTION_LABEL_CHARS).nullable(),
      z.string().trim().max(MAX_DEDUCTION_LABEL_CHARS).nullable(),
      z.string().trim().max(MAX_DEDUCTION_LABEL_CHARS).nullable(),
    ]),
  })
  .strict();
export type DeductionParams = z.infer<typeof deductionParamsSchema>;

/** `POST /chat` 的 `context.deduction`（推演没有专用生成端点，见 140 文档「生成」） */
export const deductionContextSchema = z
  .object({
    session_id: z.string(), // 目标推演
    parent_candidate_id: z.string().optional(), // 从哪个候选继续（缺省 = 根轮）
    replace_round_id: z.string().optional(), // 重跑：要替换掉的旧轮 id（必须属本推演且为叶子轮）
    params: deductionParamsSchema, // 本轮参数；服务端校验后作为轮次快照落库
  })
  .strict();
export type DeductionContext = z.infer<typeof deductionContextSchema>;

// ============ 候选与轮次（响应形状 camelCase；候选内章节只有序号、没有 id） ============

/** 候选里的章（未落地的骨架 ⇒ 只有候选内序号 `ord`，没有 `id`；摘要上限复用节点摘要常量） */
export const deductionChapterSchema = z.object({
  ord: z.number().int().min(0),
  title: z.string().min(1).max(MAX_NODE_TITLE_CHARS),
  summary: z.string().max(MAX_NODE_SUMMARY_CHARS),
  function: z.enum(CHAPTER_FUNCTIONS).optional(),
  tension: z.enum(CHAPTER_TENSIONS).optional(),
  tags: nodeTagsSchema.optional(), // 剧情线标签（与节点同 schema；走向标签不在这里，见 MAX_DEDUCTION_LABEL_CHARS）
});
export type DeductionChapter = z.infer<typeof deductionChapterSchema>;

/** 一份候选 = 走向标签 + 有序章骨架（`id` / `ord` 由服务端生成，模型不得提供） */
export const deductionCandidateSchema = z.object({
  id: z.string(), // 'dc-*'
  ord: z.number().int().min(0), // 候选内序号（服务端按数组序归一，0-based）
  label: z.string().min(1).max(MAX_DEDUCTION_LABEL_CHARS), // 走向标签（候选属性，不是 data.tags）
  chapters: z.array(deductionChapterSchema),
});
export type DeductionCandidate = z.infer<typeof deductionCandidateSchema>;

/** 一轮推演（三条候选同刻同构；`params` 是输入形状，原样回显） */
export const deductionRoundSchema = z.object({
  id: z.string(), // 'dr-*'
  parentCandidateId: z.string().nullable(), // null = 根轮
  params: deductionParamsSchema,
  selectedCandidateId: z.string().nullable(), // null = 未选（同轮多次选中只留最后一次）
  createdAt: z.string(),
  candidates: z.array(deductionCandidateSchema),
});
export type DeductionRound = z.infer<typeof deductionRoundSchema>;

// ============ 推演会话 ============

/** 推演（列表项 / 详情 / 创建与改名响应**共用一个形状**：详情多出的 `roundCount` 服务端本就算得出） */
export const deductionSessionSchema = z.object({
  id: z.string(), // 'dd-*'
  name: z.string(),
  anchor: deductionAnchorSchema,
  roundCount: z.number().int().min(0),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DeductionSession = z.infer<typeof deductionSessionSchema>;

// ============ 副大纲（draft） ============

/**
 * draft 的**生成章**：出生即带最终 `ch-*` id（提升时原样写入 outline.json，不重新分配），
 * 字段集 = 大纲章的既有字段集（不新增枚举）。
 */
export const deductionDraftChapterSchema = z.object({
  id: z.string(), // 'ch-*'（与大纲节点同一 id 空间）
  title: z.string().min(1).max(MAX_NODE_TITLE_CHARS),
  summary: z.string().max(MAX_NODE_SUMMARY_CHARS),
  function: z.enum(CHAPTER_FUNCTIONS).optional(),
  tension: z.enum(CHAPTER_TENSIONS).optional(),
  tags: nodeTagsSchema.optional(),
});
export type DeductionDraftChapter = z.infer<typeof deductionDraftChapterSchema>;

/** 副大纲详情（`GET/PATCH /deduction/drafts/:id`）：`promotedAt` 非 null = 已提升 → 只读 */
export const deductionDraftSchema = z.object({
  id: z.string(), // 'df-*'
  name: z.string(), // 允许重名（不同 draft 可同名）
  anchor: deductionAnchorSchema, // = 推演的 anchor 原样拷贝（不引入第三种锚点）
  chapters: z.array(deductionDraftChapterSchema), // 只含生成章；继承段不存内容
  promotedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DeductionDraft = z.infer<typeof deductionDraftSchema>;

/** 副大纲列表项（**列表不回生成章正文**，只给章数） */
export const deductionDraftSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  chapterCount: z.number().int().min(0),
  anchor: deductionAnchorSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DeductionDraftSummary = z.infer<typeof deductionDraftSummarySchema>;

/**
 * 起点之前的只读上下文（服务端现读，draft 不存内容）：
 * `nodes` 从链首到起点章（含）——链上只可能是卷与章，场景不会出现在祖先链上。
 * `broken = true` 时 `nodes` 为空数组，提升会被拒（`DEDUCTION_ANCHOR_BROKEN`）。
 */
export const deductionInheritedSchema = z.object({
  kind: z.enum(["outline", "draft"]),
  nodes: z.array(z.object({ id: z.string(), title: z.string(), type: z.enum(["volume", "chapter"]) })),
  broken: z.boolean().optional(),
});
export type DeductionInherited = z.infer<typeof deductionInheritedSchema>;

// ============ 端点：推演会话 ============

/** GET /api/v1/deduction/sessions（起点已失效的推演照常列出，破损只在详情里标） */
export const deductionSessionsResSchema = z.object({ sessions: z.array(deductionSessionSchema) });
export type DeductionSessionsRes = z.infer<typeof deductionSessionsResSchema>;

/** POST /api/v1/deduction/sessions（起点创建后不可改） */
export const deductionSessionCreateReqSchema = z
  .object({
    name: z.string().trim().min(1).max(MAX_DEDUCTION_NAME_CHARS), // 空串 → 400
    anchor: deductionAnchorSchema,
  })
  .strict();
export type DeductionSessionCreateReq = z.infer<typeof deductionSessionCreateReqSchema>;

export const deductionSessionCreateResSchema = z.object({ session: deductionSessionSchema });
export type DeductionSessionCreateRes = z.infer<typeof deductionSessionCreateResSchema>;

/** GET /api/v1/deduction/sessions/:id：**一次返回整棵树**（轮次按 createdAt 升序，树由 parentCandidateId 重建） */
export const deductionSessionDetailResSchema = z.object({
  session: deductionSessionSchema,
  rounds: z.array(deductionRoundSchema),
});
export type DeductionSessionDetailRes = z.infer<typeof deductionSessionDetailResSchema>;

/** PATCH /api/v1/deduction/sessions/:id（空对象 = 幂等） */
export const deductionSessionPatchReqSchema = z
  .object({
    name: z.string().trim().min(1).max(MAX_DEDUCTION_NAME_CHARS).optional(),
  })
  .strict();
export type DeductionSessionPatchReq = z.infer<typeof deductionSessionPatchReqSchema>;

export const deductionSessionPatchResSchema = z.object({ session: deductionSessionSchema });
export type DeductionSessionPatchRes = z.infer<typeof deductionSessionPatchResSchema>;

/** DELETE /api/v1/deduction/sessions/:id（物理删，不级联删 draft） */
export const deductionSessionDeleteResSchema = z.object({ deleted: z.literal(true) });

/** POST /api/v1/deduction/sessions/:id/select（`round_id` 必须属本推演且为末轮） */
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

// ============ 端点：副大纲 ============

/** POST /api/v1/deduction/drafts：把「起点到该候选」的整条路径冻结成一份 draft */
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

/** GET /api/v1/deduction/drafts */
export const deductionDraftsResSchema = z.object({ drafts: z.array(deductionDraftSummarySchema) });
export type DeductionDraftsRes = z.infer<typeof deductionDraftsResSchema>;

/** GET /api/v1/deduction/drafts/:id（`inherited` = 起点之前的只读上下文） */
export const deductionDraftDetailResSchema = z.object({
  draft: deductionDraftSchema,
  inherited: deductionInheritedSchema,
});
export type DeductionDraftDetailRes = z.infer<typeof deductionDraftDetailResSchema>;

/**
 * PATCH /api/v1/deduction/drafts/:id 的生成章条目：
 * **部分合并**（未传字段保留原值），`chapters` 里缺省的章 = 删除；章 `id` 不可改（它是落地身份）。
 */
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

/** PATCH /api/v1/deduction/drafts/:id（已提升 → 400 DEDUCTION_DRAFT_PROMOTED） */
export const deductionDraftPatchReqSchema = z
  .object({
    name: z.string().trim().min(1).max(MAX_DEDUCTION_NAME_CHARS).optional(),
    chapters: z.array(deductionDraftPatchChapterSchema).optional(),
  })
  .strict();
export type DeductionDraftPatchReq = z.infer<typeof deductionDraftPatchReqSchema>;

export const deductionDraftPatchResSchema = z.object({ draft: deductionDraftSchema });
export type DeductionDraftPatchRes = z.infer<typeof deductionDraftPatchResSchema>;

/** DELETE /api/v1/deduction/drafts/:id（物理删，下游 draft 不级联删、锚点转破损） */
export const deductionDraftDeleteResSchema = z.object({ deleted: z.literal(true) });

/** POST /api/v1/deduction/drafts/:id/promote（空 body） */
export const deductionPromoteReqSchema = z.object({}).strict();
export type DeductionPromoteReq = z.infer<typeof deductionPromoteReqSchema>;

/** 一份被落地的 draft（`createdNodeIds` = 本次写入 outline.json 的章 id，客户端据此可点跳） */
export const deductionPromotedEntrySchema = z.object({
  draftId: z.string(),
  name: z.string(),
  createdNodeIds: z.array(z.string()),
  volumeId: z.string(), // = 起点章所属卷（v1 不跨卷）
});
export type DeductionPromotedEntry = z.infer<typeof deductionPromotedEntrySchema>;

/**
 * POST /api/v1/deduction/drafts/:id/promote 的响应。
 * `nodes` = 落地后的节点投影：形状单源 = 大纲节点类型 `OutlineNode`（+ `api.ts` 的 `outlineNodeSchema`），
 * 这里**只做类型断言、不做二次结构校验**——节点由 `GET /outline` 同一份树数据投影而来，
 * 在本文件重新 import 大纲 schema 会形成 `api.ts ↔ deduction.ts` 循环初始化（见文件头）。
 */
export const deductionPromoteResSchema = z.object({
  alreadyPromoted: z.boolean(), // true = 幂等命中，本次未写任何东西（不是 409）
  promoted: z.array(deductionPromotedEntrySchema), // 从链首到本 draft（含上游连带）
  nodes: z.array(z.custom<OutlineNode>()),
});
export type DeductionPromoteRes = z.infer<typeof deductionPromoteResSchema>;

// ============ 提交工具 `submit_deduction_round` 的入参 ============
//
// 工具入参同属「输入形状」⇒ snake_case；**候选 / 章都 `.strict()`**：模型多给一个键就失败
// （`id` / `ord` 由服务端生成，绝不接受模型提供）。
// K3 的 TypeBox schema 必须与本组同形（两处各自表达「工具声明」与「服务端校验」，由测试守住同值）。

/** 工具入参里的章：只有大纲章的既有字段集，没有 `id` / `ord` */
export const deductionChapterInputSchema = z
  .object({
    title: z.string().min(1).max(MAX_NODE_TITLE_CHARS),
    summary: z.string().max(MAX_NODE_SUMMARY_CHARS),
    function: z.enum(CHAPTER_FUNCTIONS).optional(),
    tension: z.enum(CHAPTER_TENSIONS).optional(),
    tags: nodeTagsSchema.optional(),
  })
  .strict();
export type DeductionChapterInput = z.infer<typeof deductionChapterInputSchema>;

/** 工具入参里的候选：只有 `label` + `chapters`（**不允许 id / ord**） */
export const deductionCandidateInputSchema = z
  .object({
    label: z.string().trim().min(1).max(MAX_DEDUCTION_LABEL_CHARS),
    chapters: z.array(deductionChapterInputSchema),
  })
  .strict();
export type DeductionCandidateInput = z.infer<typeof deductionCandidateInputSchema>;

/** `submit_deduction_round` 入参：候选数必须**恰好等于** `DEDUCTION_CANDIDATES_PER_ROUND` */
export const submitDeductionRoundInputSchema = z
  .object({
    candidates: z.array(deductionCandidateInputSchema).length(DEDUCTION_CANDIDATES_PER_ROUND),
  })
  .strict();
export type SubmitDeductionRoundInput = z.infer<typeof submitDeductionRoundInputSchema>;