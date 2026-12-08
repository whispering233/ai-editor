// API Zod schema（@whispering233/ai-editor-shared/types/api.ts，单一事实来源）
// 命名约定：请求体/查询参数 snake_case，响应体 camelCase；
// 嵌套 data 对象内部字段原样透传（snake_case，如 expected_payoff）。
// **校验执行边界（2026-08 修订）**：schema 定义于此，但**校验仅在服务端执行**——
// client 只消费推断出的类型与常量，不打包校验函数（避免 50KB 级依赖进浏览器包）。
// zod 版本：^4（注意 v4 API：z.record 必须两参、z.enum 接受 readonly 数组）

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

/**
 * 剧情推演的 schema 定义在 `deduction.ts`（本文件要引用它的 `deductionContextSchema`，单文件会成循环）。
 * 这里原样转出，使 `/schemas` 子路径仍是**唯一的运行时 schema 入口**（服务端不再需要第二个子路径）。
 */
export * from "./deduction.js";

/**
 * 基础 schema（`entityTypeSchema` / `nodeTagsSchema`）定义在叶子模块 `schema-base.ts`：
 * 本文件与 `deduction.ts` 都要用，同文件会形成 `api.ts ↔ deduction.ts` 的循环初始化；
 * 此处原样转出，`/schemas` 子路径的既有导入面不变。
 */
export { entityTypeSchema, nodeTagsSchema } from "./schema-base.js";

// ============ 基础 schema ============

/** 项目语言（project.json） */
export const projectLanguageSchema = z.enum(["zh", "en"]);

/** 工作区类型（project.json `kind`；枚举取值 = shared WORKSPACE_DIRS 键集） */
export const workspaceKindSchema = z.enum(WORKSPACE_KINDS);

// ============ ErrorCode（单一来源：REST / SSE / 工具共用，「错误码」） ============

/**
 * 错误码全量枚举
 * 文档出处：各端点错误响应；DELTA_CONFLICT 为 2026-08 修订废弃码
 * （computeState 改为 skipped/conflicts 字段呈现，不再返回 409——保留枚举兼容历史引用）；
 * 末尾四个为 命名（文档未给具体码名，按语义命名，供 SSE error 事件使用）
 */
export const ERROR_CODES = [
 // ---- 提取（现行）----
  "VALIDATION_ERROR", // 400 参数校验失败（entity/delta/outline 创建等）
  "ENTITY_NOT_FOUND", // 404 实体不存在（详情/更新/删除/restore）
  "RELATION_EXISTS", // 409 关系已存在
  "EVENT_ALREADY_MOUNTED", // 409 事件已挂载时间点，occurs_at 1:n 重复挂载拒绝（G2）
  "RELATION_NOT_FOUND", // 404 关系不存在
  "OUTLINE_NODE_NOT_FOUND", // 404 大纲节点不存在（compute / path / restore / purge）
  "OUTLINE_ANCESTOR_DELETED", // 409 restore 时存在软删祖先
  "INVALID_PROJECT_PATH", // 400 create/open 路径校验失败
  "KIND_MISMATCH", // 400 工作区类型不匹配：小说语义端点/字段被练习工作区（或反向）访问；文案固定为「该端点仅适用于小说工作区」/「该端点仅适用于练习工作区」
  "PRACTICE_NOT_FOUND", // 404 练习样本 / 自由练习篇不存在
  "PROPOSAL_STALE", // 409 确认时引用快照不一致
  "PROPOSAL_NOT_FOUND", // 404 proposal_id 不存在
  "PROPOSAL_PROJECT_MISMATCH", // 409 提案所属项目 ≠ 当前项目
  "SCHEMA_VERSION_MISMATCH", // 409 导入 zip 的 data.db user_version 与当前程序版本不匹配（拒绝导入，不静默重建）
  "PROJECT_VERSION_NEWER", // 409 open 时项目 data.db user_version 高于当前程序版本（拒绝打开并提示升级程序，堵降级数据丢失）
  "BACKUP_TARGET_EXISTS", // 409 重命名备份目标文件名已存在（B2.6：renameSync 目标存在会静默覆盖——显式拒绝防数据丢失）
  "SESSION_NOT_FOUND", // 404 会话不存在（消息/思维链/删除端点：id 经磁盘发现未命中）
  "SESSION_BUSY", // 409 删除会话时该会话有在途 SSE 流（拒删）
  "CHAT_BUSY", // 409 当前项目已有在途 chat 流（单项目单流约束，docs/api/80-api-chat.md）
  "BRANCH_TARGET_MISSING", // 400 编辑重发 / 重新生成时活动分支没有 user 消息可回退（空会话 / 只有系统消息）
  "THINKING_NOT_FOUND", // 404 思维链全文端点：blockIndex 越界或该块非 thinking
  "DOCUMENT_STALE", // 409 保存章正文时版本戳不一致（另一标签页/窗口已写入；参考资料正文无版本戳、不在本码覆盖范围）；**仅当请求携带 base_updated_at 时校验**，省略 = 覆盖保存（拒绝隐式丢失他人写入）
  "SNAPSHOT_NOT_FOUND", // 404 章级历史快照不存在（restore 指定的 snapshot_id / 单份读取的 seq 未命中该章的快照）
  "DEDUCTION_SESSION_NOT_FOUND", // 404 剧情推演不存在（详情 / 改名 / 删除 / 选中 / 存为副大纲）
  "DEDUCTION_DRAFT_NOT_FOUND", // 404 副大纲（draft）不存在（详情 / 编辑 / 删除 / 提升；也是边界起点 kind=draft 时）
  "DEDUCTION_ANCHOR_BROKEN", // 400 推演 / 副大纲的起点链已断（上游 draft 已删、起点章或卷已 purge）——提升不跳段落地
  "DEDUCTION_DRAFT_PROMOTED", // 400 已提升的副大纲禁止编辑（promotedAt 非空 ⇒ 改了会与 outline.json 里同 id 的副本静默分叉）
  "ANNOTATION_NOT_FOUND", // 404 批注不存在（或它挂的章已不可见——不可见对象一律按不存在处理）
 // ---- 废弃（保留兼容）----
  "DELTA_CONFLICT", // 已废弃（2026-08 修订：computeState 以 conflicts 字段替代 409）
 // ---- 命名（调试日志用）----
  "TOOL_RESULT_TOO_LARGE", // 单条工具结果超 token 上限：截断 + 结构化提示（不终止对话；同时写 usage 类别调试日志）
] as const;

/** ErrorCode 枚举 schema */
export const errorCodeSchema = z.enum(ERROR_CODES);

/** 错误码类型（REST 响应 / SSE error 事件 / 工具结果共用） */
export type ErrorCode = z.infer<typeof errorCodeSchema>;

// ============ 通用响应包裹（「通用约定」） ============

/** 成功响应包裹：{ success: true, data: T } */
export function apiSuccessSchema<T extends z.ZodType>(dataSchema: T) {
  return z.object({
    success: z.literal(true),
    data: dataSchema,
  });
}

/** 错误响应包裹：{ success: false, error: { code, message, fields? } } */
export const apiErrorSchema = z.object({
  success: z.literal(false),
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    fields: z.array(z.string()).optional(), // 校验失败时指出具体字段（VALIDATION_ERROR）
  }),
});

/** 错误响应类型 */
export type ApiError = z.infer<typeof apiErrorSchema>;

// ============ 实体 data 字段 schema（创建接口 + +） ============

/**
 * character 专属字段（**不可变**：role/description；**可变**：alias/gender/age/race/motivation/personality[]/ability_panel；
 * custom_fields）——分层与不变式见 `docs/db/10-db-novel.md`「人物 data 分层」。
 * 注意：data 嵌套对象内部字段原样透传（snake_case，如 custom_fields），顶层字段才是 camelCase
 *
 * **2026-09 修订**：`status` 彻底移除（旧残留由 `.passthrough()` 容错，不再解析/展示）；
 * `abilities[]` → `ability_panel`（007 迁移）；`description` 为必填（**仅前端校验**——服务端不硬校验，
 * 保护 AI 提案/旧数据/备份导入三条路径）；`priority` = 角色优先级档（**有序枚举**，
 * 取值单一定义 = shared `CHARACTER_PRIORITIES`；缺省 = 未分级，清除 = `null`）。
 * `ability_panel` 为**宽校验**声明（`z.unknown()`，不约束结构）：面板是用户自定义字段树，
 * 结构防御在读取端（shared `parseAbilityPanel`）——服务端绝不因面板结构问题拒绝写入。
 */
export const characterDataSchema = z
  .object({
    role: z.string().optional(),
    description: z.string().optional(),
    alias: z.string().optional(), // 假名/化名（单值：当前位置时这个人的化名）
    gender: z.string().optional(),
    age: z.union([z.string(), z.number()]).optional(), // 年龄文本或数字皆可（未定死类型）
    race: z.string().optional(),
    personality: z.array(z.string()).optional(),
    motivation: z.string().optional(),
    ability_panel: z.unknown().optional(), // 能力面板树（宽校验；解析见 shared parseAbilityPanel）
    custom_fields: z.record(z.string(), z.unknown()).optional(),
    priority: z.enum(CHARACTER_PRIORITIES).nullable().optional(), // 角色优先级档（null = 未分级；见 docs/db/10-db-novel.md）
  })
  .passthrough(); // 允许未知字段（创作工具，用户自定义字段自由）

/** setting 专属字段（description/tags/rules/custom_fields；
 * `tags` = 分类标签（K2，2026-08：分类统一字段，前后端同名）；
 * `rules` = 规则条款（恢复原始语义，仅设定详情页编辑）；
 * `parent_id`（层级 belongs_to）与 `category`（废弃）不参与新字段，旧残留 passthrough 容错） */
export const settingDataSchema = z
  .object({
    description: z.string().optional(),
    tags: z.array(z.string()).optional(),
    rules: z.array(z.string()).optional(),
    custom_fields: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

/** location 专属字段（type/parent_id/description/custom_fields） */
export const locationDataSchema = z
  .object({
    type: z.string().optional(),
    parent_id: z.string().optional(),
    description: z.string().optional(),
    custom_fields: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

/** hook 专属字段（status/category/expected_payoff/payoff_timing/half_life/is_core/notes/expected_resolve_node_id） */
export const hookDataSchema = z
  .object({
    status: z.enum(HOOK_STATUSES).optional(),
    category: z.string().optional(), // 自由填（HOOK_CATEGORIES 仅为前端建议值）
    expected_payoff: z.string().optional(),
    payoff_timing: z.enum(PAYOFF_TIMING).optional(),
    half_life: z.number().int().positive().optional(), // 章数；缺省映射见
    is_core: z.boolean().optional(),
    notes: z.string().optional(),
    expected_resolve_node_id: z.string().nullable().optional(), // ready_to_resolve 依据
  })
  .passthrough();

/** event 专属字段（时间轴事件：description/tags[]；字段名 snake_case） */
export const eventDataSchema = z
  .object({
    description: z.string().optional(),
    tags: z.array(z.string()).optional(),
  })
  .passthrough(); // 允许未知字段（创作工具，用户自定义字段自由）

/** timepoint 专属字段（G2 时间标签点）：data 空——时间标签文本 = name，可重命名，YAGNI 不加 data 字段 */
export const timepointDataSchema = z.object({}).passthrough();

/** reference 专属字段（参考资料：type 自由文本分类 / url 外源链接 / tags 标签数组 / content 正文块数组 JSON）；
 * type 缺省 material 写入侧兜底；url 可选（纯本地笔记不需要，外源链接才填）。
 *
 * **content 只是端点对外的字段名**（2026-09 reference 特例）：真相存 `document_records`
 * （`owner_kind='reference'`，见 docs/api/30-api-entity.md「reference 特例」），entities.data 里
 * **不落** content——服务端路由层把请求里的 data.content 拆出、详情响应里再装回（存储形态见 docs/db/10-db-novel.md）。
 * `kind` / `file_name` / `file_mtime` / `source` **已废弃**（旧值不读、不迁移；`.passthrough()` 容错存量残留）。 */
export const referenceDataSchema = z
  .object({
    type: z.string().optional(), // 自由文本分类（取消预置枚举；缺省 material 写入侧兜底）
    url: z.string().optional(), // 外源链接 URL（可选——纯本地笔记不需要）
    content: z.string().optional(), // 块数组 JSON 字符串（拆分点：路由层写入 document_records，不进 data）
    tags: z.array(z.string()).optional(),
  })
  .passthrough(); // 允许未知字段（创作工具，用户自定义字段自由）

/**
 * 各类型 data schema 注册表（服务端按实体 type 选用精确 schema 校验）
 * 创建/更新请求中的 data 本体使用宽松 record（entityCreateReqSchema），
 * 精确校验在服务端 route 层按 type 调用对应 schema
 */
export const ENTITY_DATA_SCHEMAS = {
  character: characterDataSchema,
  setting: settingDataSchema,
  location: locationDataSchema,
  hook: hookDataSchema,
  event: eventDataSchema,
  timepoint: timepointDataSchema, // G2 时间标签点：data 空
  reference: referenceDataSchema, // 参考资料
} as const;

// ============ project 端点（「项目管理」） ============

/** ProjectConfig 响应（GET /api/v1/project/config；与 types/project.ts 的 ProjectConfig 对齐；
 * 项目规则不在本结构里——唯一事实源 = 项目目录 AGENTS.md） */
export const projectConfigSchema: z.ZodType<ProjectConfig> = z.object({
  id: z.string(),
  name: z.string(),
  language: projectLanguageSchema,
  kind: workspaceKindSchema, // 工作区类型（恒下发；服务端兜底后输出，旧文件缺 kind → novel）
  authorId: z.string().nullable(), // 预置作家 id（仅练习工作区有值；缺 author_id / 小说工作区 → null）
  schemaVersion: z.number().int(), //
  currentPosition: z.string().nullable(), // 「当前位置」节点 id；null = 未设置
  deductionNodes: z.array(z.string()), // 推演边界标记（章节点 id 数组；顺序 = 可见章先序；缺字段 = [] 由读侧兜底）
  backupFrequencyMinutes: z.number().int().nullable(), // 自动备份频率；null = 关闭；缺省 10 由读侧兜底
  premise: z.string(), // 项目级故事前提（缺键 / 非字符串 → 空串，由读侧兜底）
  storyConcept: z.string(), // 故事构思（缺键 / 坏值 → 空串，由读侧兜底；不进系统提示）
  logline: z.string(), // 一句话主线（缺键 / 坏值 → 空串，由读侧兜底；进系统提示，排在前提之前）
  createdAt: z.string(),
  updatedAt: z.string(),
});

// POST /api/v1/project/create
export const projectCreateReqSchema = z
  .object({
    path: z.string(), // 项目目录绝对路径（校验）
    config: z
      .object({
        name: z.string().optional(),
        language: projectLanguageSchema.optional(),
        kind: workspaceKindSchema.optional(), // 工作区类型（缺省 novel）；落 project.json，决定目录约定之外的工具集/提示词/导航
        author_id: z.string().optional(), // **仅 kind = "practice"**：预置作家 id（shared AUTHOR_CATALOG 的键）——
 //  novel 传入 / 值不在预置清单 → 400 VALIDATION_ERROR（成员校验在路由层，见 docs/api/10-api-project.md）
 // prompt 已移除：strict schema 不接受该字段（传入 → 400 VALIDATION_ERROR）；
 // 项目规则改由 PUT /api/v1/project/agents 写入 
      })
      .strict()
      .optional(),
  })
  .strict();

export const projectCreateResSchema = z.object({
  id: z.string(),
  path: z.string(),
  created: z.literal(true),
});

// POST /api/v1/project/open
export const projectOpenReqSchema = z
  .object({
    path: z.string(), // 必须包含 project.json
  })
  .strict();

export const projectOpenResSchema = z.object({
  id: z.string(),
  name: z.string(),
  language: projectLanguageSchema,
  config: projectConfigSchema,
});

// POST /api/v1/project/close
export const projectCloseResSchema = z.object({
  saved: z.literal(true),
});

// POST /api/v1/project/delete（删书：本地目录 + 可选云端目录）
// 语义（docs/api/10-api-project.md）：**删除不可恢复**——该书 `.backups/` 在书目录内，随目录一并消失。
// - `path` 须是 `<创作根>/books/` 的**直接子目录**且含 project.json（否则 400 INVALID_PROJECT_PATH）
// - 该书有云同步记录（`cloud.json` 已配置 **且** 有 book state）→ 删前先推一份最新副本上云；
//   推送失败默认中止不删，`force` 才继续（最新改动不上云的风险由用户确认时承担）
// - `delete_remote` = 本地删除**之后**的 best-effort：失败不回退本地已删的结果，以 `remoteError` 告知
export const projectDeleteReqSchema = z
  .object({
    path: z.string(), // 书目录绝对路径（books/ 直接子目录 + 含 project.json）
    force: z.boolean().optional(), // true = 云端前置推送失败时仍删本机（缺省 false = 中止，不删任何东西）
    delete_remote: z.boolean().optional(), // true = 同时删云端书目录并清 cloud.json 的该书 state（缺省 false = 云端备份原样保留）
  })
  .strict();

export const projectDeleteResSchema = z.object({
  deleted: z.literal(true),
  path: z.string(),
  /** 删除前推送成功的那一份（云盘已配置且该书有同步记录时才有） */
  pushed: z.object({ fileName: z.string() }).optional(),
  /** delete_remote 且云端目录删除成功 */
  remoteDeleted: z.literal(true).optional(),
  /** delete_remote 失败：本地已删、云端保留（best-effort，UI 提示可去云盘网页手动清理） */
  remoteError: z.object({ code: z.string(), message: z.string() }).optional(),
});
export type ProjectDeleteReq = z.infer<typeof projectDeleteReqSchema>;
export type ProjectDeleteRes = z.infer<typeof projectDeleteResSchema>;

// GET /api/v1/project/list（书架模式 S1.5：列出创作根各工作区目录下的工作区，供根首页书架展示）
export const projectListResSchema = z.object({
 /** 创作根（server 启动参数 projectRoot） */
  rootPath: z.string(),
 /** 各工作区目录（books/ + practice/）下含 project.json 的工作区，按 updatedAt 倒序（跨目录统一排序） */
  books: z.array(
    z.object({
 /** project.json 的 id——**项目身份**：当前书高亮 / 已打开判定一律按它，不按 name */
      id: z.string(),
 /** 目录名（书名） */
      name: z.string(),
 /** 书目录绝对路径（books/<name>） */
      path: z.string(),
 /** 工作区类型（旧文件缺 kind → 服务端经 shared 兜底 novel 后输出） */
      kind: workspaceKindSchema,
 /** 预置作家 id（**仅练习工作区**；project.json 的 author_id 缺失 / 未知 → null）——客户端据此
  * 与预置作家清单对应，解析不到的练习行客户端不展示（存量目录留盘） */
      authorId: z.string().nullable(),
 /** project.json 的 updated_at（ISO 8601，应用层写入） */
      updatedAt: z.string(),
    }),
  ),
 /** 有 project.json 但读不出来的目录（不列进 books；客户端据此给可重试提示） */
  unreadable: z.array(
    z.object({
 /** 目录名（读不出 name，只能用目录名） */
      name: z.string(),
 /** 目录绝对路径 */
      path: z.string(),
 /** 原始错误消息（排障用，非稳定契约） */
      reason: z.string(),
    }),
  ),
});
export type ProjectListRes = z.infer<typeof projectListResSchema>;
export type ProjectListBook = ProjectListRes["books"][number];
export type ProjectListUnreadable = ProjectListRes["unreadable"][number];

// PUT /api/v1/project/config
export const projectConfigUpdateReqSchema = z
  .object({
    name: z.string().optional(),
    language: projectLanguageSchema.optional(),
 // prompt 已移除：strict schema 不接受该字段（传入 → 400 VALIDATION_ERROR）；
 // 项目规则改由 PUT /api/v1/project/agents 写入 
    current_position: z.string().nullable().optional(), // 须指向存在的非软删大纲节点（服务端校验）
 /**
 * 推演边界标记（**全量替换**；服务端去重 + 按可见章先序归一后写入）：
 * 逐 id 须存在 + 未软删 + 是 chapter（不存在/已软删 → 400 OUTLINE_NODE_NOT_FOUND，
 * 非章 → 400 VALIDATION_ERROR）；[] = 清空全部标记；省略 = 不动
 */
    deduction_nodes: z.array(z.string()).optional(),
 /**
 * 自动备份频率（修订）：仅接受枚举 1/5/10/15/30/60（BACKUP_FREQUENCIES），其他（含 0）→ 400
 * VALIDATION_ERROR；null = 关闭（写入 null）——0 仅读侧兼容旧数据语义，写侧一律用 null 表示关闭
 */
    backup_frequency_minutes: z.union(BACKUP_FREQUENCIES.map((v) => z.literal(v))).nullable().optional(),
 /**
 * 项目级故事前提（**全量替换**；空串 = 清空）：上限 = shared `MAX_PROJECT_PREMISE_CHARS`，越界 400；
 * 省略 = 不动。仅小说工作区可写（练习工作区 → 400 KIND_MISMATCH）
 */
    premise: z.string().max(MAX_PROJECT_PREMISE_CHARS).optional(),
 /**
 * 故事构思（**全量替换**；空串 = 清空）：上限 = shared `MAX_PROJECT_STORY_CONCEPT_CHARS`，越界 400；
 * 省略 = 不动。**不进系统提示** ⇒ 永不触发「在途对话 409」与运行时释放；仅小说工作区可写
 */
    story_concept: z.string().max(MAX_PROJECT_STORY_CONCEPT_CHARS).optional(),
 /**
 * 一句话主线（**全量替换**；空串 = 清空）：上限 = shared `MAX_PROJECT_LOGLINE_CHARS`，越界 400；
 * 省略 = 不动。与 `premise` 同权：**值与已存不同**且在途 → 409，值变化后释放运行时；仅小说工作区可写
 */
    logline: z.string().max(MAX_PROJECT_LOGLINE_CHARS).optional(),
  })
  .strict();

export const projectConfigUpdateResSchema = z.object({
  updated: z.literal(true),
});

// GET /api/v1/project/agents（项目规则文件——唯一事实源）
// 语义：无当前项目 → 409 NO_PROJECT_OPEN；文件不存在不报错（exists:false + 空串）；
// updatedAt = 文件 mtime（ISO 8601，外部修改检测依据）；读取每次实时读文件不缓存
export const projectAgentsGetResSchema: z.ZodType<ProjectAgents> = z.object({
  content: z.string(), // 文件内容（文件不存在 → 空串）
  exists: z.boolean(), // 文件是否存在（false 时 content 为空串）
  updatedAt: z.string().nullable(), // 文件 mtime（ISO 8601；文件不存在 → null）
});

// PUT /api/v1/project/agents（设置页直接编辑 文件内容）
// 语义：整体替换（非追加）；空串 = 清空规则（保留空文件不删除）；文件不存在自动创建；
// 写入走原子写（同款）；写入后返回新 mtime（前端更新本地比对基线）
export const projectAgentsPutReqSchema = z
  .object({
    content: z.string(), // 完整内容（整体替换；空串 = 清空规则文件，保留空文件不删除）
  })
  .strict();

export const projectAgentsPutResSchema = z.object({
  saved: z.literal(true),
  updatedAt: z.string(), // 写入后的文件 mtime（ISO 8601）——前端更新本地比对基线
});

// POST /api/v1/project/backup（新增：手动备份可携带自定义名称）
// - 请求体可选 `name`（string）；空串/缺省 → 无自定义名称（纯时间戳文件名）。
// - **形状校验仅限类型**（oracle 审核 P2-1：zod 与 sanitize 的「.zip 剥离 + 长度」判定
// 顺序曾在 schema 内重复实现导致误拒——如 29 字符 + ".zip" schema 判超长而 sanitize 判合法）；
// **名称规则（trim/.zip 剥离/长度/字符集）权威判定全部收敛在 shared sanitizeBackupName**——
// writeBackup 为唯一执行点，非法 → 400 VALIDATION_ERROR。
export const projectBackupReqSchema = z
  .object({
    name: z.string().optional(),
  })
  .strict();
export type ProjectBackupReq = z.infer<typeof projectBackupReqSchema>;

// POST /api/v1/project/backup/rename：重命名备份（只改名称段，时间戳与 kind 保持）
// - 请求体 fileName 必填；name 可选——非空 → sanitize（非法 400）；空串/缺省 → 清除名称段
export const projectBackupRenameReqSchema = z
  .object({
    fileName: z.string(),
    name: z.string().optional(),
  })
  .strict();
export type ProjectBackupRenameReq = z.infer<typeof projectBackupRenameReqSchema>;

// ============ 导出/导入端点（产品承诺「数据主权归用户」） ============

/**
 * 导出 zip 内固定三文件名（GET /api/v1/project/export 的 zip 条目名与数据文件
 * 原名一致——import 侧按此固定名校验，缺失即坏包）
 */
export const PROJECT_EXPORT_FILE_NAMES = ["project.json", "outline.json", "data.db"] as const;

/** 项目规则文件名（项目根目录，与 project.json 同级；唯一持久化上下文通道） */
export const AGENTS_FILE_NAME = "AGENTS.md";

/** 书级内核提示词覆盖文件名（工作区根目录，与 AGENTS.md 同级；可选文件） */
export const PROMPTS_FILE_NAME = "prompts.json";

/**
 * 包内**可选**条目（与上面的「必需三文件」相对）：`AGENTS.md` = 项目规则、`prompts.json` = 书级提示词，
 * **存在才打包**，故一个包内条目数为 3–5。备份 / 导出 / 云端同一个包；读侧按**严格镜像**——
 * 包内缺该条目 = 该项目当时没有那份文件（旧包亦然），恢复 / 拉取 / 导入会删除本机对应文件
 * （见 `docs/design/40-cloud-sync.md` §3）。
 */
export const PROJECT_EXPORT_OPTIONAL_FILE_NAMES = [AGENTS_FILE_NAME, PROMPTS_FILE_NAME] as const;

/**
 * GET /api/v1/project/export：
 * - **响应为二进制 zip（application/zip），非 JSON 包裹**——「成功响应
 * {success,data}」通用约定的显式例外；Content-Disposition: attachment;
 * filename*=UTF-8''<书名>.zip（RFC 5987）
 * - zip 内三文件：project.json + outline.json + data.db（导出前 wal_checkpoint(TRUNCATE)
 * 保证 data.db 主文件完整快照；key 存用户级配置，天然不入包）+ **可选** `AGENTS.md`（项目规则，存在才含）
 * - 错误：无当前项目 → 409 NO_PROJECT_OPEN（服务端补充码，与 /config 一致）；
 * 三文件缺失任一 → 500 INTERNAL_ERROR（打开的项目三文件必然齐全，缺失即损坏）
 * - 二进制响应不走 Zod parse——以本注释 + PROJECT_EXPORT_FILE_NAMES 常量表达
 */

/**
 * 四条正文出口（md / TXT / EPUB / DOCX）共用的章区间 Query 片段：
 * 语义单源 = shared `resolveNovelRange`（按全书可见章序切片）；**项目包导出不接受范围**。
 */
export const novelRangeQueryFields = {
  from_chapter_id: z.string().min(1).optional(),
  to_chapter_id: z.string().min(1).optional(),
} as const;

/** GET /api/v1/project/export-novel-zip / export-novel-epub / export-novel-docx 的 Query */
export const projectExportNovelRangeQuerySchema = z.object(novelRangeQueryFields);

/**
 * GET /api/v1/project/export-novel-txt（Query）：`layout` 缺省 = `preserve`（服务端按缺省取）。
 * 响应同样**非 JSON 包裹**（`text/plain; charset=utf-8`，契约见
 * `docs/api/10-api-project.md` §GET /api/v1/project/export-novel-txt），故无 res schema。
 * 非法取值 → 400 VALIDATION_ERROR（本 schema 的唯一消费点 = 该路由）。
 */
export const projectExportNovelTxtQuerySchema = z.object({
  layout: z.enum(NOVEL_TXT_LAYOUTS).optional(),
  // 章区间（四条正文出口共用同一份字段定义，语义见 shared `resolveNovelRange`）
  ...novelRangeQueryFields,
});

export type ProjectExportNovelTxtQuery = z.infer<typeof projectExportNovelTxtQuerySchema>;

// POST /api/v1/project/import（已落）
// - 请求：multipart/form-data 文件上传——field "file"（zip 备份包）+ field "name"（书名，
// 必填；禁路径分隔符/纯点/控制字符，与 client 新建项目同规则）——目标目录为
// 服务端决定的 创作根/books/<name>/（客户端不可指定路径，防越权）
// - 服务端流程：解压到临时目录 → 校验（条目白名单 = PROJECT_EXPORT_FILE_NAMES
// 三文件名 + project.json/outline.json 顶层data.db user_version 匹配）→
// 原子搬入新书目录（新建，不覆盖现有项目）→ 返回 200
// - 错误码：坏包/缺文件/未知条目/不符 → 400 VALIDATION_ERROR；data.db user_version
// 与当前程序版本不匹配 → 409 SCHEMA_VERSION_MISMATCH（拒绝导入，不静默重建）；
// 目标书名已存在 → 409 PROJECT_ALREADY_EXISTS（服务端补充码，与 create 同语义）
export const projectImportResSchema = z.object({
  imported: z.literal(true),
  id: z.string(), // 项目 project_id（覆盖恢复 = 书架目标项目原 id；导入新书 = 沿用 zip 内 project.json 的 id）
  path: z.string(), // 书目录绝对路径（创作根/books/<name>/ 或去重名 books/<name> (N)/）
  name: z.string(), // 书名（新书目录名；project.json 内部 name 同此——「目录名 = 书名」不变式）
 /** 分流：restored = zip 内 id 匹配书架 → 覆盖恢复；new = 导入为新书（前端按此提示 toast） */
  mode: z.enum(["restored", "new"]),
});
export type ProjectImportRes = z.infer<typeof projectImportResSchema>;

// ============ entity 端点（「实体 CRUD」） ============

// 关系 metadata 归一（定义在 utils，根入口需 zod-free；服务端从 /schemas 或根即可取）
export { normalizeRelationMetadata } from "../utils/relation-metadata.js";
export type { RelationMetadata } from "../utils/relation-metadata.js";

/**
 * 关系（GET /api/v1/relation depth=1 项；与 types/entity.ts RelationRecord 对齐）
 * 定义于此处供 entity 详情响应（relations: RelationSummary[]，形状同 RelationRecord，
 * 未单独列字段）与 relation 查询共用，避免同结构两处定义漂移
 */
export const relationRecordSchema: z.ZodType<RelationRecord> = z.object({
  id: z.string(),
  sourceType: z.string(),
  sourceId: z.string(),
  sourceName: z.string().optional(), // 联表填充
  targetType: z.string(),
  targetId: z.string(),
  targetName: z.string().optional(),
  relationType: z.string(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  createdAt: z.string(),
});

/** EntitySummary 对象字面量（不带注解，供名录 schema `.extend`；对外 schema 见下） */
const entitySummaryObject = z.object({
  id: z.string(),
  type: entityTypeSchema,
  name: z.string(),
  summary: z.record(z.string(), z.unknown()), // 从 data 提取的关键摘要字段
 // M2（2026-08）：仅 setting 列表填充（层级 = belongs_to）
  parentId: z.string().optional(),
  parentName: z.string().optional(),
 // 手动排序位（2026-08）：仅 setting 类型填充（entities.sort_order 列）
  sortOrder: z.number().int().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/** EntitySummary（GET /api/v1/entity/:type 列表项；与 types/entity.ts 对齐） */
export const entitySummarySchema: z.ZodType<EntitySummary> = entitySummaryObject;

/** 全量名录条目（GET /api/v1/entity/directory）：type 收窄为三类 + alias */
export const entityDirectoryItemSchema: z.ZodType<EntityDirectoryItem> = entitySummaryObject.extend({
  type: z.enum(DICTIONARY_ENTITY_TYPES),
  alias: z.string().optional(),
});

export const entityDirectoryResSchema = z.object({
  items: z.array(entityDirectoryItemSchema),
});

// GET /api/v1/entity/:type（Query：snake_case）
export const entityListQuerySchema = z.object({
  q: z.string().optional(), // 模糊匹配 name
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(MAX_ENTITY_LIST_LIMIT).default(DEFAULT_ENTITY_LIST_LIMIT),
  // sort=priority（2026-09）：角色优先级档——档位升序（主角在前）→ 未分级沉底 → 同级 updated_at 降序
  // → id 升序（rank 由 shared `CHARACTER_PRIORITIES` 顺序派生）；仅 character 有档位，
  // 其余类型退化为「最近更新降序」。语义见 docs/api/30-api-entity.md
  sort: z.enum(["name", "created_at", "updated_at", "priority"]).optional(),
  order: z.enum(["asc", "desc"]).optional(),
 // 标签包含筛选（2026-08）：data 数组字段（setting.rules / event.tags）包含该标签即命中
  tag: z.string().optional(),
 // 上级设定筛选（2026-08，仅 setting 类型生效，其他类型路由层忽略）：匹配 = 实体在设定层级树
 // （belongs_to）中直接或间接属于该上级（递归子树，不含上级自身）；复用 listSettingHierarchyEdges
 // 建邻接表 DFS 收集后代集合走 db JS 过滤路径（total = 过滤后总数）；与 q/tag/排序/分页组合（AND）；
 // 指向不存在的设定（含已软删）→ 空结果（宽松，同 tag 无匹配不 404）；不传 = 不过滤
  parent_id: z.string().optional(),
 // 来源筛选（2026-11，仅 reference 类型生效，其他类型路由层忽略）：匹配 = 两侧都归一后相等
 // （归一单源 = shared `normalizeSourceUrl`，口径见 docs/api/30-api-entity.md「来源判重」）；
 // 走 db JS 过滤路径（total = 过滤后总数）；不传或空串 = 不过滤（空串归一为 undefined，同 parent_id 先例）；
 // 用途 = 来源判重（只告知，不拦截）
  url: z.string().optional(),
});

export const entityListResSchema = z.object({
  items: z.array(entitySummarySchema),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
});

// GET /api/v1/entity/:type/:id（详情：含紧邻 1 跳关系与 Delta 计数）
export const entityDetailResSchema = z.object({
  id: z.string(),
  type: entityTypeSchema,
  name: z.string(),
  data: z.record(z.string(), z.unknown()), // 完整字段（嵌套 snake_case 原样透传）
  relations: z.array(relationRecordSchema), // RelationSummary（形状同 RelationRecord）
  deltaCount: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

// GET /api/v1/entity/character/:id/mentions（人物正文提及；仅人物）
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

// POST /api/v1/entity/:type（Req：name 必填 1-100；data 宽松 record，按 type 的精确 schema 见 ENTITY_DATA_SCHEMAS）
export const entityCreateReqSchema = z
  .object({
    name: z.string().min(1).max(MAX_ENTITY_NAME_CHARS),
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const entityCreateResSchema = z.object({
  id: z.string(),
  type: entityTypeSchema,
  name: z.string(),
  data: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});

// PUT /api/v1/entity/:type/:id（partial update：仅合并传入的 data 字段）
export const entityUpdateReqSchema = z
  .object({
    name: z.string().min(1).max(MAX_ENTITY_NAME_CHARS).optional(),
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const entityUpdateResSchema = z.object({
  id: z.string(),
  updated: z.literal(true),
});

// DELETE /api/v1/entity/:type/:id（软删 + 级联计数）
export const entityDeleteResSchema = z.object({
  deleted: z.literal(true),
  cascaded: z.object({
    relations: z.number().int(),
    deltas: z.number().int(),
  }),
});

// ============ relation 端点（「关系管理」） ============

// relationRecordSchema 定义于 entity 区（entity 详情 relations 与 relation 查询共用，避免重复定义）

/** 路径结构（depth>=2） */
export const relationPathSchema = z.object({
  nodes: z.array(z.object({ type: z.string(), id: z.string(), name: z.string() })),
  edges: z.array(z.object({ from: z.string(), to: z.string(), relationType: z.string() })),
});

// GET /api/v1/relation（Query：depth 必填 1|2|3）
export const relationQuerySchema = z.object({
  source_type: z.string().optional(),
  source_id: z.string().optional(),
  target_type: z.string().optional(),
  target_id: z.string().optional(),
  relation_type: z.string().optional(),
  depth: z.coerce.number().int().min(1).max(3), // 1=紧邻, 2=k跳, 3=全量遍历
});

export const relationQueryResSchema = z.object({
  relations: z.array(relationRecordSchema),
  paths: z.array(relationPathSchema).optional(), // depth>=2 时返回
});

// POST /api/v1/relation（relation_type 自由字符串：预定义 17 类 ∪ 自定义类型，语法校验单一来源 =
// shared `utils/relation-type.ts`；收窄为枚举的只剩 AI 工具层，见 packages/tools/src/schemas/relation.ts）
export const relationCreateReqSchema = z
  .object({
    source_type: z.string(),
    source_id: z.string(),
    target_type: z.string(),
    target_id: z.string(),
    relation_type: z
      .string()
      .transform(normalizeRelationType)
      .superRefine((value, ctx) => {
        const message = relationTypeSyntaxError(value);
        if (message !== null) ctx.addIssue({ code: "custom", message });
      }),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const relationCreateResSchema = z.object({
  id: z.string(),
  relation: z.object({
    sourceType: z.string(),
    sourceId: z.string(),
    targetType: z.string(),
    targetId: z.string(),
    relationType: z.string(),
  }),
});

// PUT /api/v1/relation/:id（「PUT /relation/:id」：metadata **整体替换**，含清空传 {}）
export const relationUpdateMetaReqSchema = z
  .object({
    metadata: z.record(z.string(), z.unknown()),
  })
  .strict();

// DELETE /api/v1/relation/:id（物理删除，不进回收站）
export const relationDeleteResSchema = z.object({
  deleted: z.literal(true),
});

// ============ delta 端点（「Delta 变更追踪」） ============

/** 变更操作类型（2026-08 修订语义：set/update/add/remove，见） */
export const deltaOpSchema = z.enum(["set", "update", "add", "remove"]);

/** 单条属性变更 */
export const deltaChangeSchema = z.object({
  field: z.string(),
  op: deltaOpSchema,
  from: z.union([z.string(), z.number()]).nullable().optional(), // op=update 时服务端要求必填
  to: z.union([z.string(), z.number()]).nullable().optional(), // op=set/update 时服务端要求必填；add/remove 用 value
  value: z.union([z.string(), z.number()]).optional(), // op=add/remove 时使用
});

/** DeltaRecord（响应；与 types/entity.ts 对齐） */
export const deltaRecordSchema: z.ZodType<DeltaRecord> = z.object({
  id: z.string(),
  nodeId: z.string(),
  targetType: z.string(),
  targetId: z.string(),
  targetName: z.string().optional(), // 联表填充
  changes: z.array(deltaChangeSchema),
  description: z.string(),
  order: z.number().int(), // 服务端生成，全局单调递增
  createdAt: z.string(),
});

// POST /api/v1/delta（Req：无 order 入参——服务端生成）
export const deltaCreateReqSchema = z
  .object({
    node_id: z.string(),
    target_type: z.string(),
    target_id: z.string(),
    changes: z.array(deltaChangeSchema).min(1),
    description: z.string(),
  })
  .strict();

export const deltaCreateResSchema = z.object({
  id: z.string(),
  applied: deltaRecordSchema,
});

// GET /api/v1/delta/node/:nodeId
export const deltaByNodeResSchema = z.object({
  nodeId: z.string(),
  deltas: z.array(deltaRecordSchema),
});

// POST /api/v1/delta/compute（章序前缀累积：章序 ≤ 目标进度章的全部章）
export const deltaComputeReqSchema = z
  .object({
    target_type: z.string(),
    target_id: z.string(),
    at_node_id: z.string(), // 目标节点（不限层级）——映射为进度章：章→自身 / 场景→所属章 / 卷→该卷最后一个未软删章
  })
  .strict();

export const deltaComputeResSchema: z.ZodType<ComputeStateResult> = z.object({
  targetType: z.string(),
  targetId: z.string(),
  atNodeId: z.string(),
  state: z.record(z.string(), z.unknown()), // 初始 data + 章序前缀（章序 ≤ 进度章）的全部 Delta 累积
  appliedDeltas: z.array(
    z.object({
      nodeId: z.string(),
      description: z.string(),
      changes: z.array(z.unknown()),
      skipped: z
        .array(
          z.object({
            index: z.number().int(), // 在 changes 数组中的下标
            field: z.string(),
            expected: z.unknown(),
            actual: z.unknown(),
          }),
        )
        .optional(), // op=update 且当前值 ≠ from 时跳过该 change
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

// ============ outline 端点（「大纲操作」，严格三层） ============

/**
 * 大纲节点 data 字段 schema（麦基《故事》字段集，outline.json「节点结构化信息」节）：
 * scene——goal/conflict_levels/value_from/value_to/tags；chapter——reversal/climax_scene
 * + 工作面四字段 status/tags/function/tension + 实际摘要 result_summary；volume——climax_scene/inciting_scene。
 * 宽松语义与 ENTITY_DATA_SCHEMAS 一致：
 * - `.passthrough` 允许未知字段（创作工具，用户自定义字段自由，未知字段原样保留透传）
 * - 引用字段（climax_scene/inciting_scene）仅类型校验（字符串），不校验存在性/范围（MVP 宽松）
 * 请求体 data 本体使用宽松 record（outlineCreateReqSchema），精确校验在服务端 route 层按层级选用
 */
export const sceneDataSchema = z
  .object({
    goal: z.string().max(1000).optional(), // 场景目标/欲望（麦基 Scene）
    conflict_levels: z.array(z.enum(CONFLICT_LEVELS)).optional(), // 冲突三层次多选
    value_from: z.string().max(200).optional(), // 开场价值
    value_to: z.string().max(200).optional(), // 收场价值（「No scene that doesn't turn」）
    tags: nodeTagsSchema.optional(), // 剧情线标签（场景级只开 schema，UI 本轮不开放）
  })
  .passthrough();

export const chapterDataSchema = z
  .object({
    reversal: z.string().max(1000).optional(), // 章末反转（单文本）
    climax_scene: z.string().optional(), // 章高潮场景引用（宽松：仅字符串，MVP 不校验引用范围）
    // 工作面四字段（2026-11）：作者自己的进度与分类，与分析面 reversal/climax_scene 不混
    status: z.enum(OUTLINE_STATUS).optional(), // 写作状态（缺省即草稿）
    tags: nodeTagsSchema.optional(), // 剧情线标签
    function: z.enum(CHAPTER_FUNCTIONS).optional(), // 叙事功能
    tension: z.enum(CHAPTER_TENSIONS).optional(), // 张力度
    // 实际摘要（作者或 AI 回填「本章实际写了什么」；空串 = 无摘要，与缺省等价）
    result_summary: z.string().max(MAX_CHAPTER_RESULT_SUMMARY_CHARS).optional(),
  })
  .passthrough();

export const volumeDataSchema = z
  .object({
    climax_scene: z.string().optional(), // 幕高潮场景引用（宽松）
    inciting_scene: z.string().optional(), // 激励事件落位（宽松）
  })
  .passthrough();

/**
 * 各层级 data schema 注册表（服务端按节点 type 选用精确 schema 校验，
 * 与 ENTITY_DATA_SCHEMAS 同构；type 三选一 scene/chapter/volume，root 无 data）
 */
export const OUTLINE_NODE_DATA_SCHEMAS = {
  scene: sceneDataSchema,
  chapter: chapterDataSchema,
  volume: volumeDataSchema,
} as const;

/** 大纲节点（递归 schema；type 三选一 + children 可选，比 T1.1 的判别联合宽松——
 * 严格三层（卷→章→场景、scene 无 children）的类型约束由 types/outline.ts 承担，服务端负责层级校验，
 * 故此处不做 z.ZodType<OutlineNode> 标注（宽松 infer 无法赋给判别联合））
 */
export const outlineNodeSchema: z.ZodTypeAny = z.lazy(() =>
  z.object({
    id: z.string(),
    type: z.enum(["volume", "chapter", "scene"]),
    title: z.string(),
    summary: z.string().optional(),
    data: z.record(z.string(), z.unknown()).optional(), // 节点结构化信息（内部字段原样透传）
    updatedAt: z.string(), // 节点版本戳
    deleted: z.boolean().optional(), // 软删标记（管理视图）
    deletedAt: z.string().optional(),
    children: z.array(outlineNodeSchema).optional(),
    metadata: z
      .object({
        hookCount: z.number().int().optional(),
        charCount: z.number().int().optional(),
        deltaCount: z.number().int().optional(),
        textLength: z.number().int().optional(), // 章节点正文字数（content_text 长度；无文档 = 0；仅章节点返回）
        documentUpdatedAt: z.string().optional(), // 章节点正文最近保存时刻（updated_at；无文档 = 字段缺省）
      })
      .optional(), // 仅 with_metadata=true 时返回
  }),
);

/** 完整大纲树（GET /api/v1/outline） */
export const outlineTreeSchema = z.object({
  id: z.literal("root"),
  type: z.literal("root"),
  schemaVersion: z.number().int(), // outline.json 顶层 schema_version
  children: z.array(outlineNodeSchema),
});

// GET /api/v1/outline（Query）
export const outlineGetQuerySchema = z.object({
 // 显式字符串布尔：z.coerce.boolean 会把 "false" 解析为 true（反向问题），
 // 改为枚举 + transform：显式传 false → false；不传 → undefined（默认关闭 metadata 统计）
  with_metadata: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(), // 跨 outline.json × data.db 联查统计
});

// POST /api/v1/outline（parent_id 必填，无默认值）
export const outlineCreateReqSchema = z
  .object({
    type: z.enum(["volume", "chapter", "scene"]),
    title: z.string().min(1).max(MAX_NODE_TITLE_CHARS),
    parent_id: z.string(), // volume→root；chapter→volume（章只挂卷，2026-09）；scene→必须 chapter
    summary: z.string().max(MAX_NODE_SUMMARY_CHARS).optional(),
    data: z.record(z.string(), z.unknown()).optional(), // 节点结构化信息（宽松 record，按层级 schema 精校验）
  })
  .strict();

export const outlineCreateResSchema = z.object({
  id: z.string(),
  type: z.enum(["volume", "chapter", "scene"]),
  title: z.string(),
  parentId: z.string().nullable(),
  updatedAt: z.string(),
});

// PUT /api/v1/outline/:nodeId
export const outlineUpdateReqSchema = z
  .object({
    title: z.string().min(1).max(MAX_NODE_TITLE_CHARS).optional(),
    summary: z.string().max(MAX_NODE_SUMMARY_CHARS).optional(),
    data: z.record(z.string(), z.unknown()).optional(), // 部分合并（按层级 schema 精校验）
  })
  .strict();

export const outlineUpdateResSchema = z.object({
  updated: z.literal(true),
});

// PUT /api/v1/outline/:nodeId/move（拖拽重排，严格三层约束同创建）
export const outlineMoveReqSchema = z
  .object({
    parent_id: z.string(),
    order: z.number().int().min(0), // 兄弟节点中的位置（0-based）
  })
  .strict();

export const outlineMoveResSchema = z.object({
  moved: z.literal(true),
  previousParentId: z.string(),
  newParentId: z.string(),
});

// PUT /api/v1/entity/event/:id/move（时间轴事件重排；命名风格同 outlineMoveReqSchema）
export const entityMoveReqSchema = z
  .object({
 // 0-based 全局事件线性序：超过当前事件总数 → clamp 到末尾（不返回 4xx）；
 // 负数由本 schema 拒绝（400 VALIDATION_ERROR）——db 层 moveEvent 对负数 clamp 至 0
 // 仅为内部防御语义（HTTP 路径不可达）
    order: z.number().int().min(0),
  })
  .strict();

export const entityMoveResSchema = z.object({
  moved: z.literal(true),
});

// PUT /api/v1/entity/setting/:id/move（设定同级重排 / 改父 + 重排，2026-08；
// 修订「设定无 sort_order 语义」约束——复用 entities.sort_order 列，无 DDL 迁移）
export const settingMoveReqSchema = z
  .object({
 // 目标父设定 id；null = 移为顶层根（无上级）。与当前父相同（含同为根）→ 仅重排
    parent_id: z.string().nullable(),
 // 0-based 同级组内序（改父后 = 新父子级组内位置 / 未改父 = 当前同级组内位置）；
 // 越界 clamp（负数 400 schema 拒绝；超组内数 → 组尾）；缺省 = 追加组尾
    order: z.number().int().min(0).optional(),
  })
  .strict();

// POST /api/v1/entity/event/:id/move_to（跨组挂载复合写，G2 事件拖到另一时间点
// 区块 = 改挂载 + 重排一次提交；服务端事务内原子完成——「G2 跨组拖拽」的复合端点实现）
export const eventMoveToReqSchema = z
  .object({
 // 目标时间点 id；null = 移出挂载区（仅重排，归入时间轴「未挂载」兜底区）。
 // 事件已挂载同一时间点 → 幂等跳过重建挂载（只重排）
    timepoint_id: z.string().nullable(),
 // 0-based 全局事件线性序（同 entityMoveReqSchema：越界 clamp、负数 400）
    order: z.number().int().min(0),
  })
  .strict();

// DELETE /api/v1/outline/:nodeId（软删 + 递归级联）
export const outlineDeleteResSchema = z.object({
  deleted: z.literal(true),
  cascaded: z.object({
    children: z.number().int(), // 递归软删的子节点数
    relations: z.number().int(),
    deltas: z.number().int(),
  }),
});

// ============ trash 端点（「回收站」） ============

// GET /api/v1/trash（deletedAt 为 camelCase——响应体约定）
export const trashListResSchema = z.object({
  entities: z.array(
    z.object({ id: z.string(), type: z.string(), name: z.string(), deletedAt: z.string() }),
  ),
  nodes: z.array(
    z.object({ id: z.string(), type: z.string(), title: z.string(), deletedAt: z.string() }),
  ),
});

// POST /api/v1/trash/entity/:type/:id/restore（级联还原）
export const trashRestoreEntityResSchema = z.object({
  restored: z.literal(true),
  restoredRelations: z.number().int(),
  restoredDeltas: z.number().int(),
});

// POST /api/v1/trash/outline/:nodeId/restore（祖先链校验：软删祖先返回 409 OUTLINE_ANCESTOR_DELETED）
export const trashRestoreNodeResSchema = z.object({
  restored: z.literal(true),
  restoredChildren: z.number().int(),
  restoredRelations: z.number().int(),
  restoredDeltas: z.number().int(),
});

// DELETE /api/v1/trash/entity/:type/:id 与 /trash/outline/:nodeId（物理清除）
export const trashPurgeResSchema = z.object({
  purged: z.literal(true),
});

// POST /api/v1/trash/clear（一次性清空回收站；两侧计数 = 实际清除量，空回收站 = 0/0，幂等）
export const trashClearResSchema = z.object({
  purgedEntities: z.number().int(),
  purgedNodes: z.number().int(),
});

/** POST /api/v1/trash/clear 响应 */
export type TrashClearRes = z.infer<typeof trashClearResSchema>;

// ============ manuscript 端点（「章正文」） ============
//
// 载荷 = 块编辑器原生文档（块数组）的 **JSON 字符串**：真相存 data.db 的 document_records
// （owner_kind='chapter'，owner_id = 章节点 id）；`content_text` 投影只由服务端派生（端点不接受客户端投影）。
// 契约见 docs/api/110-api-manuscript.md；层级仅 chapter（卷/场景 → 400）。

// GET /api/v1/manuscript/:chapterNodeId（从未写过 → content ""/updatedAt null/charCount 0）
export const manuscriptGetResSchema = z.object({
  chapterNodeId: z.string(),
  content: z.string(), // 块数组 JSON 字符串；"" = 从未写过（客户端按空文档处理）
  updatedAt: z.string().nullable(), // 版本戳（ISO 8601）；从未写过 = null
  charCount: z.number().int(), // 正文字数（content_text 长度）
});

// PUT /api/v1/manuscript/:chapterNodeId（整篇覆盖保存）
export const manuscriptPutReqSchema = z
  .object({
    content: z.string(), // 块数组 JSON 字符串（服务端浅校验：JSON.parse 后必须是块数组，否则 400）
    base_updated_at: z.string().optional(), // 保存前读到的版本戳；提供时不一致 → 409 DOCUMENT_STALE；省略 = 不做冲突检查（覆盖保存/导入路径显式使用）
    force_snapshot: z.boolean().optional(), // true = 为「被覆盖的旧内容」强制压一份章快照（绕过节流，去重照旧）；省略 = 默认节流
  })
  .strict();

export const manuscriptPutResSchema = z.object({
  updated: z.literal(true),
  updatedAt: z.string(), // 本次写入后的新版本戳
  charCount: z.number().int(), // 重算后的字数
});
/** GET /api/v1/manuscript/:chapterNodeId/text（阅读页：`content_text` 投影，只读） */
export const manuscriptTextResSchema = z.object({
  chapterNodeId: z.string(),
  text: z.string(), // content_text 原样投影；从未写过 = ""；段落以 \n 分隔
  charCount: z.number().int().nonnegative(), // = text.length（与 GET /manuscript/:id 同口径）
});
export type ManuscriptTextRes = z.infer<typeof manuscriptTextResSchema>;

export type ManuscriptGetRes = z.infer<typeof manuscriptGetResSchema>;
export type ManuscriptPutReq = z.infer<typeof manuscriptPutReqSchema>;
export type ManuscriptPutRes = z.infer<typeof manuscriptPutResSchema>;

// POST /api/v1/manuscript/:chapterNodeId/restore（恢复到某份历史快照；响应与 PUT 同形）
export const manuscriptRestoreReqSchema = z
  .object({
    snapshot_id: z.number().int().positive(), // 目标快照的 `seq`（列表端点返回的自增序号）
  })
  .strict();
export type ManuscriptRestoreReq = z.infer<typeof manuscriptRestoreReqSchema>;

// ============ writing-stats 端点（「码字统计（按天）」，docs/api/130-api-writing-stats.md） ============
//
// 小说工作区专属**只读**端点：数据来源 = `PUT /manuscript/:chapterNodeId` 的正文字数正增量，
// 表与不变式见 docs/db/10-db-novel.md「writing_stats_daily」。无查询参数、无分页、无写 / 删 / 重算端点；
// `today` 与 `days[].date` 都是**服务端本地日** YYYY-MM-DD（客户端只展示，不自行生成日键）。

// GET /api/v1/writing-stats（当前小说的全部按天统计行）
export const writingStatsResSchema = z.object({
  today: z.string(), // 服务端本地日 YYYY-MM-DD（页面「今日」与日键口径的权威值）
  totalChars: z.number().int(), // 全部行 chars 之和
  totalDays: z.number().int(), // 行数 = 有码字记录的天数
  days: z.array(
    z.object({
      date: z.string(), // YYYY-MM-DD（服务端本地日）
      chars: z.number().int(), // 当日累计新增正文字数；恒 > 0
    }),
  ), // 按 date 升序；不含 0 字日期
});
export type WritingStatsRes = z.infer<typeof writingStatsResSchema>;

// ============ analysis 端点（「小说分析（纯本地文本统计）」，docs/api/150-api-analysis.md） ============
//
// 小说工作区专属**只读**端点：一次请求返回全书快照（词频清单 + 主题词两组），无分页、无写入口。
// 形态是**只读 POST**：唯一入参是可选统计配置（数组入参不进 URL），无副作用、可重放。
// 口径见 docs/design/80-text-analysis.md；类型名带 `Text` 前缀，与 packages/tools 的 AI 分析工具
//（analyze_* / find_*）区分。

/** 主题词条目：只给可解释量（次数 / 覆盖章数），不暴露分值 */
export const textAnalysisKeywordSchema = z.object({
  word: z.string(),
  count: z.number().int().positive(),
  chapters: z.number().int().positive(), // 覆盖章数：1 ≤ chapters ≤ summary.chapters
});
export type TextAnalysisKeyword = z.infer<typeof textAnalysisKeywordSchema>;

/** 关键词门槛（三个都可省；省 = `ANALYSIS_DEFAULTS.keywords`） */
const textAnalysisKeywordsReqSchema = z
  .object({
    min_doc_freq: z.number().int().min(ANALYSIS_LIMITS.minDocFreq.min).max(ANALYSIS_LIMITS.minDocFreq.max).optional(),
    min_doc_ratio: z.number().min(ANALYSIS_LIMITS.minDocRatio.min).max(ANALYSIS_LIMITS.minDocRatio.max).optional(),
    min_count: z.number().int().min(ANALYSIS_LIMITS.minCount.min).max(ANALYSIS_LIMITS.minCount.max).optional(),
  })
  .strict();

/** 自定义词表：元素 trim 后 1–`maxChars` 字，最多 `maxItems` 条 */
const textAnalysisWordListSchema = z
  .array(z.string().trim().min(1).max(ANALYSIS_LIMITS.wordList.maxChars))
  .max(ANALYSIS_LIMITS.wordList.maxItems);

// POST /api/v1/analysis/text 的请求体（全部可选；空 body = 全缺省）
// 键名 snake_case（api-public.md 命名约定）；`.strict()` 拒绝多余键与旧 camelCase 键名。
export const textAnalysisReqSchema = z
  .object({
    keywords: textAnalysisKeywordsReqSchema.optional(),
    // 专有词豁免：开 = 清洗豁免 + 门槛豁免；关 = 两组榜单同一把尺（词典命中与 kind 不变）
    entity_exempt: z.boolean().optional(),
    // 自定义停用词（命中即丢） / 保留词（命中即留；与停用词同词冲突时保留词赢）
    stopwords: textAnalysisWordListSchema.optional(),
    keep_words: textAnalysisWordListSchema.optional(),
  })
  .strict();
export type TextAnalysisReq = z.infer<typeof textAnalysisReqSchema>;

// POST /api/v1/analysis/text（当前小说的全书文本统计快照）
export const textAnalysisResSchema = z.object({
  summary: z.object({
    chapters: z.number().int().nonnegative(), // 参与统计的章数（有正文的未软删章；空章不计）
    chars: z.number().int().nonnegative(), // 这些章 content_text 的字符数之和
  }),
  words: z.array(
    z.object({
      word: z.string(),
      count: z.number().int().positive(),
      chapters: z.number().int().positive(),
      kind: z.enum(["entity", "plain"]), // 命中本书实体词典 / 普通词
    }),
  ), // 次数降序、同分码元序；上限 ANALYSIS_TABLE_WORDS
  keywords: z.object({
    entities: z.array(textAnalysisKeywordSchema), // 专有词主题榜（豁免门槛）
    plain: z.array(textAnalysisKeywordSchema), // 普通词主题榜（受门槛约束）
  }),
});
export type TextAnalysisRes = z.infer<typeof textAnalysisResSchema>;

// ============ chat 端点（「AI 对话」，持久化） ============

// POST /api/v1/chat（POST + SSE；消息落项目目录 sessions/<session_id>.jsonl）
/**
 * 段落批注审稿的请求上下文（`context.annotation_review`）：只带章 id。
 * **不接受任何客户端文本**（意见由模型自己写，正文由模型用 `get_chapter_text` 现读）。
 */
export const annotationReviewContextSchema = z
  .object({
    chapter_id: z.string().min(1),
  })
  .strict();

export type AnnotationReviewContext = z.infer<typeof annotationReviewContextSchema>;

/**
 * 行内补全的请求上下文（`context.completion`）——它是唯一接受客户端自由文本的上下文入参。
 *
 * - `chapter_id`：服务端据此**现读**章摘要 / 结构字段 / 上章结尾 / 本章出场实体名录；
 * - `before_cursor`：光標前正文。**空串合法**（章首 / 刚清空）；上限 = `INLINE_SUGGESTION_BEFORE_CHARS`，
 *   客户端截断留尾，服务端越界即 400（只校验不夹逼）。
 */
export const completionContextSchema = z
  .object({
    chapter_id: z.string().min(1),
    before_cursor: z.string().max(INLINE_SUGGESTION_BEFORE_CHARS),
  })
  .strict();

export const chatSendReqSchema = z
  .object({
    message: z.string(),
    session_id: z.string().optional(), // 不传则创建新会话
    /**
     * 编辑重发 / 重新生成（`docs/api/80-api-chat.md`、`docs/design/30-agent-loop.md` §5）：
     * 把活动分支回退到**最后一条 user 消息之前**再重跑——`edit` 用 message 替换它，`regenerate` 用它的原文重跑。
     * 旧分支留档不删；仅对已有会话有效，且与 `context` 互斥（不重新注入聚焦段）。
     */
    branch: z.enum(["edit", "regenerate"]).optional(),
    /**
     * 从旧分支继续（`docs/api/80-api-chat.md`、`docs/design/30-agent-loop.md` §6）：
     * 服务端在开流前 `navigateTree(branch_from)` 再 `prompt(message)`；目标必须是本会话树里的条目，
     * 不得指向首条 system 条目；末端有悬空工具调用时拒绝。与 branch 互斥，与一次性会话上下文互斥。
     */
    branch_from: z.string().min(1).optional(),
    context: z
      .object({
        focus_entity_type: entityTypeSchema.optional(),
        focus_entity_id: z.string().optional(),
        focus_node_id: z.string().optional(),
 /** true = 注入「推演边界集合」段（服务端现读 project.json 的 deduction_nodes 展开；无标记/全失效 → 静默省略） */
        focus_deduction: z.boolean().optional(),
        /** true = 注入「开篇筹备」固定说明段（推演页零大纲空态的讨论入口；不读项目数据） */
        deduction_prep: z.boolean().optional(),
        /**
         * 练习样本 id（`ps-*`）= 触发一次仿写点评：服务端**现读**样本，注入「样本 id + 作家名 +
         * 作品名 + 片段说明」的事实段（**范文与用户稿绝不进 prompt**，走只读工具分页拉取）；
         * 样本不存在 → 静默省略该段。口径见 docs/design/60-practice.md §8。
         */
        practice_sample_id: z.string().optional(),
        /**
         * 自由练习篇 id（`pf-*`）= 触发一次自由练习点评 / 让 AI 出题：服务端**现读**该篇注入事实段
         * （篇 id + 作家名 + 题目 + 写作要求）。口径与注入展开见 docs/design/60-practice.md §8。
         */
        practice_free_piece_id: z.string().optional(),
        /**
         * 剧情推演生成（`docs/api/140-api-deduction.md`）：有值 = 本轮是推演生成，服务端按 id 现读展开
         * 注入段（起点 / 邻近骨架 / 标记边界 / 上游链），写入由 `submit_deduction_round` 工具完成。
         */
        deduction: deductionContextSchema.optional(),
        /**
         * 章正文行内补全（`docs/api/80-api-chat.md`）：有值 = 本轮是一次性补全会话（恒开新会话，
         * 客户端传的 `session_id` 被忽略；工具面恒空；会话落 `sessions/completion/`）。
         * 口径与止损见 docs/design/90-inline-completion.md §2 / §4。
         */
        completion: completionContextSchema.optional(),
        /**
         * 段落批注审稿（`docs/design/95-annotations.md` §3.2）：有值 = 本轮是「审这一章」——
         * 服务端现读该章注入事实段，并**只在这一轮**注册 `submit_annotations`（追问轮不注册）。
         * 仍是普通聊天会话（进聊天列表、可追问）。章不存在 / 已软删 / 不是章 → 400 / 404。
         */
        annotation_review: annotationReviewContextSchema.optional(),
      })
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    // 审稿轮与两类一次性会话（推演 / 补全）互斥：它们的工具面与内核提示词各自不同，
    // 同时给只会产出一份谁也说不清的装配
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

// GET /api/v1/chat/sessions（按最后活动时间倒序，仅当前项目会话）
export const chatSessionSummarySchema = z.object({
  id: z.string(),
  // 会话显示名（pi `session_info` 条目；普通 chat 会话 pi 不写 ⇒ 缺省）
  name: z.string().optional(),
  lastMessage: z.string(), // 截断摘要
  messageCount: z.number().int(), // 可见消息数（同 GET /chat/sessions/:id/messages 的投影口径；不是 pi SessionInfo.messageCount）
  createdAt: z.string(),
  updatedAt: z.string(), // 最后活动时间
});

export const chatSessionsResSchema = z.object({
  sessions: z.array(chatSessionSummarySchema),
});

// ============ 会话用量（docs/api/80-api-chat.md §会话用量字段；docs/design/20-context.md §2.1） ============

/** 占用条字段（pi `getContextUsage()`；`tokens` / `percent` 为 `null` = 压缩后到下一次模型响应之间占用未知） */
export const chatContextUsageSchema = z.object({
  tokens: z.number().nonnegative().nullable(),
  percent: z.number().nonnegative().nullable(),
  contextWindow: z.number().int().positive(), // 正整数时必给
  /**
   * `true` = 服务端按 pi 的估算器算出来的**估算值**（仅历史会话：`GET /chat/sessions/:id/messages`）。
   * 实时帧不带该键 = provider 上报的实测值。**两者不得混用展示**（UI 给估算值加 `~` 前缀）。
   */
  estimated: z.literal(true).optional(),
});
export type ChatContextUsage = z.infer<typeof chatContextUsageSchema>;

/**
 * 会话累计用量（`turn_end` / `agent_end` 帧与历史消息响应共用同一形状）。
 * 口径 = pi `AgentSession.getSessionStats()`；服务端唯一实现点 = agent 包 `sessionUsage()`。
 */
export const chatUsageSchema = z.object({
  input: z.number().nonnegative(),
  output: z.number().nonnegative(),
  cacheRead: z.number().nonnegative(),
  cacheWrite: z.number().nonnegative(),
  total: z.number().nonnegative(), // input + output + cacheRead + cacheWrite
  cost: z.number().nonnegative(), // 美元；模型无价格配置时恒 0
  cacheHitRate: z.number().min(0).max(1).optional(), // 命中率 = cacheRead / (input + cacheRead + cacheWrite)；分母为 0 时省略该键
  subscription: z.boolean(), // 末条 assistant 消息的 provider 用订阅凭据 ⇒ cost 仅估算
});
export type ChatUsage = z.infer<typeof chatUsageSchema>;

/** 解码速度（仅 assistant 的 `message_end` 帧；历史接口不带——时序不落盘） */
export const chatSpeedSchema = z.object({
  outputTokens: z.number().positive(), // 该条 assistant 消息的 `usage.output`
  ms: z.number().nonnegative(), // 首个增量 → message_end（不含首字延迟）
  tps: z.number().positive(),
});
export type ChatSpeed = z.infer<typeof chatSpeedSchema>;

// GET /api/v1/chat/sessions/:id/messages（按时间升序；tool 消息经 toolCallId 关联 assistant 消息的 toolCalls[].id）

/** 思维链投影（列表/历史只给预览 + 定位参数；全文走按需端点，见 docs/api/80-api-chat.md） */
export const chatThinkingPreviewSchema = z.object({
  preview: z.string(), // 前 240 字符预览
  deferred: z.literal(true), // 全文需按需拉取
  blockIndex: z.number().int(), // 取全文时的块下标
  length: z.number().int(), // 原文字符数
});

/** 消息条目命名类型（schema 派生，服务端与 client 共用——client 不再重复声明） */
export type ChatSessionMessage = z.infer<typeof chatMessagesResSchema>["messages"][number];
/** 思维链预览命名类型（schema 派生） */
export type ChatThinkingPreview = z.infer<typeof chatThinkingPreviewSchema>;
/** 会话列表项命名类型（schema 派生） */
export type ChatSessionSummary = z.infer<typeof chatSessionSummarySchema>;

/** 某条旁支的分支点：提问版本 + 该版本的最后一个可见回答预览（2026-12） */
export const chatBranchAlternativeSchema = z.object({
  leafId: z.string(), // 该旁支末端条目 id（预览 / 继续的目标）
  questionPreview: z.string(), // 该旁支 user 提问首行（截断）
  answerPreview: z.string(), // 该旁支最后一个可见回答预览（截断；未回答 → 空串）
  // 能否从该旁支继续（判据与 assertBranchContinuable 同源）：toolResult 末端 / 悬空 toolCall → false；
  // 预览仍允许，只是「从这条分支继续」禁用
  continuable: z.boolean(),
  createdAt: z.string(), // 该旁支 user 消息的 ISO 时间
});
export type ChatBranchAlternative = z.infer<typeof chatBranchAlternativeSchema>;

export const chatBranchPointSchema = z.object({
  messageId: z.string(), // 活动路径上的 user 消息条目 id
  alternatives: z.array(chatBranchAlternativeSchema).min(1), // 其它提问版本（不含当前）
});
export type ChatBranchPoint = z.infer<typeof chatBranchPointSchema>;

/** GET /messages 与 GET /branches 共用的分支元数据（字段单源） */
export const chatBranchMetaSchema = z.object({
  leafId: z.string().nullable(), // 本次投影的叶子（缺省 = 活动 leaf）
  activeLeafId: z.string().nullable(), // 会话文件当前的活动 leaf
  branchPoints: z.array(chatBranchPointSchema), // 只列本次投影路径上的分支点；无旁支 = []
});

export const chatMessagesResSchema = z.object({
  sessionId: z.string(),
  messages: z.array(
    z.object({
      id: z.string(),
      role: z.enum(["user", "assistant", "tool"]),
      content: z.string().nullable().optional(),
      thinking: z.array(chatThinkingPreviewSchema).optional(), // assistant 消息的思维链预览
      toolCalls: z.array(z.unknown()).optional(), // assistant 消息的工具调用数组
      toolCallId: z.string().nullable().optional(), // tool 消息关联的调用 id
      isError: z.boolean().optional(), // tool 消息是否失败
      createdAt: z.string(),
    }),
  ),
  usage: chatUsageSchema, // 会话累计用量（与帧侧同一实现；形状见「会话用量」）
  // 历史会话只回窗口（`tokens` / `percent` 为 `null` = 占用未知，**不重建**）；无模型 / 无窗口 → 省略该键
  contextUsage: chatContextUsageSchema.optional(),
}).extend(chatBranchMetaSchema.shape);

/** GET /api/v1/chat/sessions/:id/branches（只读分支元数据；不返回消息 / usage） */
export const chatBranchesResSchema = chatBranchMetaSchema;

// GET /api/v1/chat/sessions/:id/messages/:messageId/thinking
// 按需读取某条 assistant 消息的思维链全文（列表接口只回预览）
export const chatThinkingResSchema = z.object({
  thinking: z.string(),
});

// DELETE /api/v1/chat/sessions/:id（物理删会话文件；400 VALIDATION_ERROR / 404 SESSION_NOT_FOUND / 409 SESSION_BUSY）
export const chatSessionDeleteResSchema = z.object({
  deleted: z.literal(true),
});

// ============ proposal 端点（「提案确认」） ============

// POST /api/v1/proposal/:proposalId/confirm（409 PROPOSAL_STALE / 404 PROPOSAL_NOT_FOUND / 409 PROPOSAL_PROJECT_MISMATCH）
export const proposalConfirmResSchema = z.object({
  confirmed: z.literal(true),
  result: z.unknown(), // 执行结果（如新创建的 entity id）
});

// POST /api/v1/proposal/:proposalId/reject
export const proposalRejectResSchema = z.object({
  rejected: z.literal(true),
});

// ============ settings 端点（「系统设置」） ============

/** 思考强度（参考 pi 的 ThinkingLevel 档位——off / minimal / low / medium / high / xhigh / max；off = 不加 reasoning 参数） */
export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

/** 模型目录条目（GET /settings/llm 返回，供前端模型下拉与上下文占用分母） */
export const modelInfoSchema = z.object({
  id: z.string(),
  provider: z.string(),
  displayName: z.string(),
  contextWindow: z.number(),
  maxTokens: z.number(),
  reasoning: z.boolean(),
});
export type LlmModelInfo = z.infer<typeof modelInfoSchema>;

/** 单 provider 条目（GET /settings/llm providers[]——pi provider 目录 + 认证状态） */
export const settingsProviderSchema = z.object({
  id: z.string(), // pi provider id（deepseek / opencode-go / …）
  displayName: z.string(), // pi provider 名称（如 "OpenCode Go"）
  authConfigured: z.boolean(), // 该 provider 是否已有可用凭据（env / auth.json / runtime）
  // pi AuthStatus.source：stored / runtime / environment / fallback / models_json_key / models_json_command
  authSource: z.string().optional(),
  models: z.array(modelInfoSchema), // 该家模型目录（pi 静态目录 + 远端 overlay）
});
export type SettingsProvider = z.infer<typeof settingsProviderSchema>;

// GET /api/v1/settings/llm（pi provider 目录 + 认证状态 + 激活模型；凭据明文永不回传）
// provider/model 为空串 = 未配置任何可用模型（前端展示「未配置」引导）
export const settingsLlmGetResSchema = z.object({
  provider: z.string(), // 激活 provider id（pi settings defaultProvider / 首个可用模型）
  model: z.string(), // 当前模型 id（属于 provider 目录）
  thinkingLevel: z.enum(THINKING_LEVELS), // 思考强度（pi settings，全局）
  providers: z.array(settingsProviderSchema), // 全量 provider（前端下拉分组/禁用依据）
});

// PUT /api/v1/settings/llm（写 pi settings + pi credential store，绝不入项目文件）
// 语义：provider + model 成对（跨 provider 激活）；thinking_level 写 pi settings；
// api_key 单家凭据：key 非空写入 / 空串删除该家存量凭据；server 校验 model ∈ provider 目录
export const settingsLlmPutReqSchema = z
  .object({
    provider: z.string().optional(),
    model: z.string().optional(),
    thinking_level: z.enum(THINKING_LEVELS).optional(),
    api_key: z.object({ provider: z.string(), key: z.string() }).optional(),
  })
  .strict();

export const settingsLlmPutResSchema = z.object({
  saved: z.literal(true),
});

/**
 * `search.json`（`~/.ai-editor/`，搜索 / 网页抓取凭据的唯一来源）：只有 `apiKey` 一个键。
 * strict = 未知键拒绝（配置文件端点的写侧校验）；读侧（server `search-config.ts`）只认 `apiKey`，
 * 不因多余键让整份凭据失效。
 */
export const searchConfigFileSchema = z
  .object({
    apiKey: z.string().optional(),
  })
  .strict();
export type SearchConfigFile = z.infer<typeof searchConfigFileSchema>;

// ============ 设置：本机配置文件（`GET/PUT /api/v1/settings/config-file/:name`） ============

/**
 * 设置页「高级」可编辑的本机配置文件（**编译期枚举**）。服务端用它做 name → 绝对路径的白名单映射，
 * 客户端传不进别的值（与「会话 id 不拼路径」同一条纪律）。
 */
export const CONFIG_FILE_NAMES = ["auth.json", "models.json", "settings.json", "search.json"] as const;
export type ConfigFileName = (typeof CONFIG_FILE_NAMES)[number];

/** `GET /settings/pi/dir` 与 `PUT` 的响应（同形）：生效目录 + 缺省目录 */
export const settingsPiDirResSchema = z.object({
  dir: z.string(), // 生效目录（pi.json 的 agentDir 或缺省）
  defaultDir: z.string(), // 缺省目录（前端「恢复默认」直接 PUT 它）
});

/** `PUT /settings/pi/dir` 请求体 */
export const settingsPiDirPutReqSchema = z
  .object({
    dir: z.string(), // 绝对路径（非绝对 / 空串 → 服务端 400）
  })
  .strict();

/**
 * 内核提示词的内置原文（键 = shared `PROMPT_KEYS`；键集一致性由单测锁住）。
 * 客户端拿不到 `packages/agent`，内置文本只能由服务端下发（`docs/api/10-api-project.md`）。
 * 份数不写在这里：它只能是 `PROMPT_KEYS` 的长度，写死一个数就是第二事实源。
 */
export const promptsBuiltinSchema = z.object({
  novel: z.string(),
  practice: z.string(),
  deduction: z.string(),
  completion: z.string(),
});

/** `GET /api/v1/project/prompts` 响应：内置原文 + 本书覆盖 + 文件状态（需当前项目） */
export const projectPromptsResSchema = z.object({
  enabled: z.boolean(), // 书的 enabled；文件缺失 / 整份忽略（invalid）→ true
  fileStatus: z.enum(["ok", "missing", "invalid"]), // invalid = 坏 JSON / 结构不符 / version≠1（已整份忽略）
  error: z.string().optional(), // fileStatus = "invalid" 时的可读原因（可直接展示）
  maxChars: z.number().int().positive(), // = shared `MAX_PROMPT_OVERRIDE_CHARS`（计数与校验同值）
  keys: z.array(z.enum(PROMPT_KEYS)), // = shared `PROMPT_KEYS_BY_KIND[kind]`（本书适用键，顺序即界面顺序）
  builtin: promptsBuiltinSchema,
  prompts: z.object({
    novel: z.string().optional(), // 仅覆盖项；缺键 = 用内置
    practice: z.string().optional(),
    deduction: z.string().optional(),
    completion: z.string().optional(),
  }),
  // 旧本机覆盖（已退役）里**本书适用**的键：只读、不生效，供客户端一次性填入草稿；无可用内容时省略
  legacy: z
    .object({
      prompts: z
        .object({
          novel: z.string().optional(),
          practice: z.string().optional(),
          deduction: z.string().optional(),
          completion: z.string().optional(),
        })
        .strict(),
    })
    .optional(),
});

/** `PUT /api/v1/project/prompts` 请求体：**整份写入**（没有的键 = 恢复默认） */
export const projectPromptsPutReqSchema = z
  .object({
    enabled: z.boolean(),
    prompts: z
      .object({
        novel: z.string().max(MAX_PROMPT_OVERRIDE_CHARS).optional(),
        practice: z.string().max(MAX_PROMPT_OVERRIDE_CHARS).optional(),
        deduction: z.string().max(MAX_PROMPT_OVERRIDE_CHARS).optional(),
        completion: z.string().max(MAX_PROMPT_OVERRIDE_CHARS).optional(),
      })
      .strict(),
  })
  .strict();

/** `GET /settings/config-file/:name` 响应（文件不存在 → exists=false + 空文本） */
export const configFileGetResSchema = z.object({
  name: z.enum(CONFIG_FILE_NAMES),
  exists: z.boolean(),
  content: z.string(), // 原文（含明文凭据；只在本机回环端点回传）
});

/** `PUT /settings/config-file/:name` 请求体 / 响应 */
export const configFilePutReqSchema = z
  .object({
    content: z.string(), // 整份文件文本（原子写，保留用户缩进与注释）
  })
  .strict();

export const configFilePutResSchema = z.object({
  saved: z.literal(true),
});

// ============ names 端点（「POST /api/v1/names/resolve」，工具调用人类可读化） ============

// 批量名称解析：把工具参数中的 id 解析为人类可读名称（label = 类型中文，name = 实体名/节点标题）
// 前缀分流（char-/set-/loc-/hook-/ev-/tp-/ref- → 实体；vol-/ch-/sc- → 大纲节点；rel- → null；其余 → null）
export const namesResolveReqSchema = z
  .object({
    ids: z.array(z.string()).max(50), // 上限 50；服务端去重（保持请求顺序）
  })
  .strict();

export const namesResolveResSchema = z.object({
  names: z.record(z.string(), z.object({ label: z.string(), name: z.string() }).nullable()),
});

export type NamesResolveResult = z.infer<typeof namesResolveResSchema>;

// ============ practice 端点（「作家文风练习」，docs/api/120-api-practice.md） ============
//
// 全部端点要求当前工作区 kind = "practice"（反向守卫 requireKind("practice") 的挂载点只在
// server/src/index.ts，且在该组 app.route 之前）**且** project.json 的 `author_id` 能解析到预置作家
// （shared `resolveAuthor`）；kind 不符 → 400 KIND_MISMATCH，作家缺失/未知 → 400 VALIDATION_ERROR
// （文案「练习工作区未关联预置作家」）；无当前工作区 → 409 NO_PROJECT_OPEN。
// 请求字段 snake_case、响应顶层字段 camelCase（**嵌套对象内部字段按公共约定原样透传**，
// 即点评卡内层恒 snake_case，见 `practiceFeedbackSchema`）；**长度上限一律取 shared 常量**
// （constants/practice.ts，schema 里不复述数字）⇒ 超限 400 VALIDATION_ERROR；
// 样本 / 自由练习不存在 → 404 PRACTICE_NOT_FOUND。点评链路（触发 / 落库 / 渲染）不在本模块。
// **作家素材（介绍 / 作品清单 / 风格说明预置文本）没有端点**——客户端与服务端都直读 shared 常量，
// 本模块只有「风格说明的用户覆盖」三个端点。

/**
 * 评论卡（`GET /practice/samples/:id` / `GET /practice/free/:id` 的 `feedback`）。
 * **卡内层字段恒 snake_case**——遵循公共约定的「嵌套对象内部字段原样透传」（docs/api/api-public.md），
 * camelCase 映射只作用于 API 顶层契约字段。
 * 两形态练习同形（同一份 schema、同一个前端卡面组件），差别只在**引用校验源**与页面标签：
 * 仿写 = 范文（`sample_*` 即范文侧特征与引用）、自由练习 = 作家风格说明（`sample_*` 即风格说明侧）。
 * **只描述形状、不做语义校验**：卡内形状校验在**写入侧**（提交点评工具），读取侧只做「非对象 → null」
 * 的防御解析（db 层：非法 JSON / 数组 / 字符串 / `null` → null；**合法 JSON 对象一律透传**，`{}` 亦然）。
 * `dimensions[]` 由 AI 从依据中提炼（非固定清单，上限 = `MAX_FEEDBACK_DIMENSIONS`，写入侧约束）。
 */
export const practiceFeedbackSchema = z.object({
  dimensions: z.array(
    z.object({
      name: z.string(), // 维度名（如「句长节奏」）
      sample_trait: z.string(), // 依据侧（仿写 = 范文；自由练习 = 风格说明）在该维度上的表现
      draft_trait: z.string(), // 用户稿在该维度上的表现
      sample_quotes: z.array(z.string()), // 依据原句（写入侧已校验 = 依据子串）
      draft_quotes: z.array(z.string()), // 用户稿原句（= 稿件子串）
      advice: z.string(), // 可执行建议
    }),
  ),
  summary: z.string().optional(), // 一句话总评
});
export type PracticeFeedbackCard = z.infer<typeof practiceFeedbackSchema>;

/** 自由练习的题目来源：用户自拟 / 让 AI 出题（`ai` + 空题目 = 待出题） */
export const practiceTopicSourceSchema = z.enum(["user", "ai"]);
export type PracticeTopicSource = z.infer<typeof practiceTopicSourceSchema>;

// ---- 范文样本

/** 范文样本列表项（**列表不回范文正文与稿件 / 卡体**） */
export const practiceSampleSummarySchema = z.object({
  id: z.string(),
  workId: z.string().nullable(), // 关联作品 id（预置作品清单内的 slug；null = 「其他」）
  excerptLabel: z.string(), // 片段说明（空串 = 未填）
  charCount: z.number().int(), // 范文快照字符数（列表展示用；不返回正文）
  hasDraft: z.boolean(), // 是否已写稿
  hasFeedback: z.boolean(), // 是否已有点评卡
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PracticeSampleSummary = z.infer<typeof practiceSampleSummarySchema>;

// GET /api/v1/practice/samples（本工作区全部样本，按 updatedAt 倒序）
export const practiceSamplesResSchema = z.object({ samples: z.array(practiceSampleSummarySchema) });
export type PracticeSamplesRes = z.infer<typeof practiceSamplesResSchema>;

// POST /api/v1/practice/samples
// `work_id` 省略 / null = 「其他」；给了必须在预置作品清单内（**成员校验在路由层**，shared 无常量级 schema）
export const practiceSampleCreateReqSchema = z
  .object({
    work_id: z.string().nullable().optional(),
    excerpt_label: z.string().trim().max(MAX_PRACTICE_EXCERPT_LABEL_CHARS).optional(), // 片段说明：可省略（空串 = 未填；写入前 trim）
    text: z.string().trim().min(1).max(MAX_PRACTICE_SAMPLE_CHARS), // 范文快照（落库后不可变）
  })
  .strict();

/**
 * 样本详情（`GET /practice/samples/:id`；**唯一返回范文全文与点评卡的读端点**）——
 * 也是新建样本的响应形状（新建时 `draft` = ""、`feedback` = null）。
 */
export const practiceSampleDetailResSchema = z.object({
  id: z.string(),
  workId: z.string().nullable(),
  excerptLabel: z.string(),
  text: z.string(), // 范文快照全文
  draft: z.string(), // 用户仿写稿（未写 = ""）
  feedback: practiceFeedbackSchema.nullable(), // 未点评 = null（db 层只把「非对象」按 null，合法 JSON 对象一律透传）
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PracticeSampleDetail = z.infer<typeof practiceSampleDetailResSchema>;

// ---- 自由练习

/** 自由练习列表项（**列表不回稿件与卡体**） */
export const practicePieceSummarySchema = z.object({
  id: z.string(),
  topic: z.string(), // 题目（空串 = 待出题）
  brief: z.string(), // 写作要求（空串 = 无）
  topicSource: practiceTopicSourceSchema,
  charCount: z.number().int(), // 稿件字符数
  hasDraft: z.boolean(),
  hasFeedback: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PracticePieceSummary = z.infer<typeof practicePieceSummarySchema>;

// GET /api/v1/practice/free（本工作区全部自由练习篇，按 updatedAt 倒序）
export const practicePiecesResSchema = z.object({ pieces: z.array(practicePieceSummarySchema) });
export type PracticePiecesRes = z.infer<typeof practicePiecesResSchema>;

/**
 * POST /api/v1/practice/free。
 * `topic_source = "user"` ⇒ `topic` 必填（trim 非空）；`= "ai"` ⇒ `topic` 必须省略或为空串
 * （建「待出题」空题行，题目由出题工具写入）——两条分支的一致性由 superRefine 表达，故不是 flat object。
 */
export const practicePieceCreateReqSchema = z
  .object({
    topic_source: practiceTopicSourceSchema,
    topic: z.string().trim().max(MAX_PRACTICE_TOPIC_CHARS).optional(),
    brief: z.string().trim().max(MAX_PRACTICE_BRIEF_CHARS).optional(), // 写作要求：可省略（空串 = 无；写入前 trim）
  })
  .strict()
  .superRefine((value, ctx) => {
    const topic = value.topic ?? "";
    if (value.topic_source === "user" && topic === "") {
      ctx.addIssue({ code: "custom", path: ["topic"], message: "用户自拟题目不能为空" });
      return;
    }
    if (value.topic_source === "ai" && topic !== "") {
      ctx.addIssue({ code: "custom", path: ["topic"], message: "让 AI 出题时题目必须留空" });
    }
  });

/** 自由练习详情（`GET /practice/free/:id`；**唯一返回稿件全文与点评卡的读端点**）——也是新建的响应形状 */
export const practicePieceDetailResSchema = z.object({
  id: z.string(),
  topic: z.string(), // 空串 = 待出题
  brief: z.string(),
  topicSource: practiceTopicSourceSchema,
  draft: z.string(),
  feedback: practiceFeedbackSchema.nullable(), // 形状同仿写（`sample_*` = 风格说明侧特征与引用）
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PracticePieceDetail = z.infer<typeof practicePieceDetailResSchema>;

// ---- 两类练习共用的写稿 / 删除契约（仿写与自由练习完全同口径，见 docs/api/120-api-practice.md）

/** PUT /api/v1/practice/samples/:id 与 PUT /api/v1/practice/free/:id（**用户写稿唯一入口**；strict 单字段） */
export const practiceDraftPutReqSchema = z
  .object({
    draft: z.string().max(MAX_PRACTICE_DRAFT_CHARS), // 允许空串 = 清空稿件
  })
  .strict();

/** 版本戳（客户端据此判断保存结果；并发口径 = 后写覆盖，不带版本戳） */
export const practiceDraftPutResSchema = z.object({ updatedAt: z.string() });
export type PracticeDraftPutRes = z.infer<typeof practiceDraftPutResSchema>;

/** DELETE 两类练习（物理删） */
export const practiceDeleteResSchema = z.object({ deleted: z.literal(true) });
export type PracticeDeleted = z.infer<typeof practiceDeleteResSchema>;

// ---- 作家风格说明素材包（用户覆盖；预置文本在 shared 常量，无端点）

/** GET /api/v1/practice/style-pack：`content` = 用户覆盖 `??` 预置（恒非空） */
export const practiceStylePackResSchema = z.object({
  authorId: z.string(), // 当前工作区的预置作家 id
  content: z.string(),
  customized: z.boolean(), // 是否有用户覆盖
  updatedAt: z.string().nullable(), // 用户覆盖的写入时刻；无覆盖 = null
});
export type PracticeStylePack = z.infer<typeof practiceStylePackResSchema>;

// PUT /api/v1/practice/style-pack（清空请用 DELETE——空覆盖等于恢复预置）
export const practiceStylePackPutReqSchema = z
  .object({
    content: z.string().trim().min(1).max(MAX_PRACTICE_STYLE_PACK_CHARS),
  })
  .strict();

// ============ 云端存档（卡 2：账号配置段） ============
//
// PUT /api/v1/cloud/config：写入云端账号配置与设备名、自动推送开关
// - url / username：**空串 = 清空该项**（url+username+password 三项齐空 → 回到「未配置」）
// - **凭据三件套要么齐、要么全无**：url 与 username 皆为空 ⇒ **password 一并丢弃**（避免磁盘留下已失效的密码）
// - password：**缺省或空串 = 不修改**（响应从不回传，设置页表单留空即保留原值）
// - **URL 内嵌 userinfo（`https://用户名:密码@host/dav`）直接 400 拒绝**（不静默剥离——那会让用户以为已生效）
// - device：空串 = 回到缺省（简化 hostname）；语法规则执行点在 shared sanitizeDeviceName（非空时）
// - autoPush：缺省 = 不修改（本机级开关，缺省 false）
// - url 非空时的归一化（http(s) 绝对地址、去尾斜杠）在路由层校验（→ 400 VALIDATION_ERROR）
export const cloudConfigPutReqSchema = z
  .object({
    url: z.string().optional(),
    username: z.string().optional(),
    password: z.string().optional(),
    device: z.string().optional(),
    autoPush: z.boolean().optional(),
  })
  .strict();
export type CloudConfigPutReq = z.infer<typeof cloudConfigPutReqSchema>;

// POST /api/v1/cloud/push：推送一份本地备份（卡 4）
// - file_name 缺省 = 最新一份；须通过 parseBackupFileName 白名单（服务端校验 → 400）
// - force 缺省 false：云端 head ≠ 本机 lastPushedFileName 时 409 CLOUD_CONFLICT；
//   true = 先把云端那份下载存进本地 .backups/（两边都留档）再覆盖云端
export const cloudPushReqSchema = z
  .object({
    file_name: z.string().optional(),
    force: z.boolean().optional(),
  })
  .strict();
export type CloudPushReq = z.infer<typeof cloudPushReqSchema>;

// POST /api/v1/cloud/pull：从云端拉取一份备份应用到当前项目（卡 5）
// - file_name 缺省 = 云端 head；须通过 parseBackupFileName 白名单（服务端校验 → 400）
// - 语义 = 三文件 + 项目规则覆盖（`sessions/` 是纯本地目录，不写不删），见 docs/api/100-api-cloud.md
export const cloudPullReqSchema = z
  .object({
    file_name: z.string().optional(),
  })
  .strict();
export type CloudPullReq = z.infer<typeof cloudPullReqSchema>;

/** 云端一份备份的投影（`GET /cloud/remote-books` 的条目内复用；遍历口径见 server `toCloudBackups`） */
export const cloudBackupEntrySchema: z.ZodType<CloudBackupEntry> = z.object({
  fileName: z.string(),
  createdAt: z.string(),
  kind: z.enum(["auto", "manual"]),
  name: z.string().optional(),
  device: z.string(),
  stats: z.object({ characters: z.number(), settings: z.number(), chapters: z.number() }).optional(),
  size: z.number(),
});

// GET /api/v1/cloud/remote-books：列云端工作根下的书目录（不要求项目已打开；工作根不存在 → 空数组）
// 字段语义：dirName / 解析出的 name 与 projectId（解析不出 → null）/ localExists（本机书架同 id）/ backups
// （时间倒序，[0] = head；字段与 shared CloudBackupEntry 同形）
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

// POST /api/v1/cloud/import-book：把云端某本书的一份备份导入为本机新书（不自动打开）
// 请求体字段 snake_case（同 pull/push）；dir_name 须为单段目录名（不含路径分隔符/`..`，
// 服务端校验 → 400）；file_name 缺省 = head，须通过备份命名白名单（服务端校验 → 400）。
export const cloudImportBookReqSchema = z
  .object({
    dir_name: z.string(),
    file_name: z.string().optional(),
  })
  .strict();
export type CloudImportBookReq = z.infer<typeof cloudImportBookReqSchema>;

export const cloudImportBookResSchema: z.ZodType<CloudImportBookResult> = z.object({
  imported: z.literal(true),
  id: z.string(),
  path: z.string(),
  name: z.string(),
  fileName: z.string(),
  size: z.number(),
});

// ============ chat SSE 事件 ============
//
// 事件集（服务端→客户端的 pi 事件投影）以 docs/api/80-api-chat.md 为契约。本文件**不再镜像**
// 一份可能漂移的帧 schema：旧的 text/tool_call/tool_result/proposal/done/error 事件集已随内核更换退场，
// 客户端在自有 SSE 解析层（fetch + ReadableStream，非 EventSource）按文档帧表消费。

// ============ 上下文报告（调试页「会话上下文」；只读，docs/api/160-api-context.md） ============

/** GET /api/v1/context/sessions（两组；条目形状与 `GET /chat/sessions` 同一个 schema） */
export const contextSessionsResSchema = z.object({
  chat: z.array(chatSessionSummarySchema),
  deduction: z.array(chatSessionSummarySchema),
  completion: z.array(chatSessionSummarySchema),
});
export type ContextSessionsRes = z.infer<typeof contextSessionsResSchema>;

/** 系统提示的具名段（`name` = pi 的段名；未知段原样回显） */
export const contextSystemSectionSchema = z.object({
  name: z.string(),
  label: z.string(),
  chars: z.number().int().nonnegative(),
  preview: z.string(),
});

/** 工具家族汇总（只列实际出现的家族） */
export const contextToolFamilyEntrySchema = z.object({
  family: z.enum(TOOL_FAMILIES),
  label: z.string(),
  count: z.number().int().nonnegative(),
  chars: z.number().int().nonnegative(),
});

/** 单个工具的声明 */
export const contextToolEntrySchema = z.object({
  name: z.string(),
  family: z.enum(TOOL_FAMILIES),
  chars: z.number().int().nonnegative(),
  descriptionChars: z.number().int().nonnegative(),
  paramsChars: z.number().int().nonnegative(),
  preview: z.string(),
});

/** 一轮（首条 user 消息起；`entryId` 供按需全文定位） */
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

/** GET /api/v1/context/sessions/:type/:id */
export const contextReportResSchema = z.object({
  session: z.object({
    id: z.string(),
    type: z.enum(CONTEXT_SESSION_TYPES),
    name: z.string().optional(),
    model: z.string().nullable(),
    thinkingLevel: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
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

/** GET /api/v1/context/sessions/:type/:id/text（查询参数 snake_case） */
export const contextTextQuerySchema = z.object({
  kind: z.enum(CONTEXT_TEXT_KINDS),
  name: z.string().optional(),
  key: z.string().optional(),
});
export type ContextTextQuery = z.infer<typeof contextTextQuerySchema>;

/** 按需全文（`truncated` = 原文超过 `CONTEXT_REPORT_TEXT_MAX_CHARS`） */
export const contextTextResSchema = z.object({
  kind: z.enum(CONTEXT_TEXT_KINDS),
  text: z.string(),
  chars: z.number().int().nonnegative(),
  truncated: z.boolean(),
});
export type ContextTextRes = z.infer<typeof contextTextResSchema>;

// ============ 检索（命令面板，docs/api/170-api-search.md）============

/** GET /api/v1/search（查询参数 snake_case）：`q` trim 后 1–`SEARCH_QUERY_MAX_CHARS`，`limit` = 每组上限 */
export const searchQuerySchema = z.object({
  q: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(1).max(SEARCH_QUERY_MAX_CHARS)),
  limit: z.coerce.number().int().min(1).max(SEARCH_LIMIT_MAX).default(SEARCH_LIMIT_DEFAULT),
});
export type SearchQuery = z.infer<typeof searchQuerySchema>;

/** 正文命中章（`chapterId` 沿用 tools 的 `runSearchManuscript` 字段名） */
export const searchChapterHitSchema = z.object({
  chapterId: z.string(),
  title: z.string(),
  chapterNumber: z.number().int(),
  snippet: z.string(),
});
export type SearchChapterHit = z.infer<typeof searchChapterHitSchema>;

/** 实体名称命中（七类实体共用；只回类型 / id / 名称——不搜 data / 标签 / 正文） */
export const searchEntityHitSchema = z.object({
  type: entityTypeSchema,
  id: z.string(),
  name: z.string(),
});
export type SearchEntityHit = z.infer<typeof searchEntityHitSchema>;

/** 一组命中：`total` = 命中总数，`truncated = total > items.length` */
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

/** GET /api/v1/search 响应 */
export const searchResSchema = z.object({
  q: z.string(),
  chapters: searchChaptersGroupSchema,
  entities: searchEntitiesGroupSchema,
});
export type SearchRes = z.infer<typeof searchResSchema>;

// ============ 作品体检（确定性规则诊断，2026-12） ============
// 语义见 docs/design/85-diagnostics.md；端点契约见 docs/api/180-api-diagnostics.md。
// 所有数组条目都带 severity（客户端不按数组身份再映射一次）；实体引用带 id + 展示名 + 类型。

export const diagnosticsSeveritySchema = z.enum(["error", "warning"]);
export type DiagnosticsSeverity = z.infer<typeof diagnosticsSeveritySchema>;

export const diagnosticsRelationRuleSchema = z.enum([
  "symmetric_missing",
  "mutually_exclusive",
  "mutual_kill",
]);
export type DiagnosticsRelationRule = z.infer<typeof diagnosticsRelationRuleSchema>;

const diagnosticsEntityRefSchema = z.object({
  id: z.string(),
  type: entityTypeSchema,
  name: z.string(),
});

// ============ 段落批注（190-api-annotations.md） ============

/** 批注状态：三态单源 = shared `ANNOTATION_STATUSES`（db 守卫 / REST / 客户端共用） */
export const annotationStatusSchema = z.enum(ANNOTATION_STATUSES);

/** 批注意见类型：单源 = shared `ANNOTATION_KINDS`（4 类 + `general`；旧行 / 兜底为 general） */
export const annotationKindSchema = z.enum(ANNOTATION_KINDS);

/** 一条批注（响应形态，camelCase） */
export const annotationItemSchema = z.object({
  id: z.string(),
  chapterId: z.string(),
  quote: z.string(), // 锚点原句（客户端据此现算位置，不存偏移）
  body: z.string(),
  author: z.literal("ai"), // v1 只有 AI 写；作者写批注未排期
  status: annotationStatusSchema,
  kind: annotationKindSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});

/** GET /annotation?chapter_id= 的响应（按章全量，不分页） */
export const annotationListResSchema = z.object({
  items: z.array(annotationItemSchema),
  counts: z.object({
    open: z.number().int().nonnegative(),
    resolved: z.number().int().nonnegative(),
    dismissed: z.number().int().nonnegative(),
  }),
});

/** PATCH /annotation/:id 的请求体（只允许切状态） */
export const annotationPatchReqSchema = z
  .object({
    status: annotationStatusSchema,
  })
  .strict();

/** PATCH /annotation/:id 的响应（只回变化的部分 + 时间戳） */
export const annotationPatchResSchema = z.object({
  id: z.string(),
  status: annotationStatusSchema,
  updatedAt: z.string(),
});

/** DELETE /annotation/:id 的响应 */
export const annotationDeleteResSchema = z.object({ deleted: z.literal(true) });

/** GET /annotation 的查询参数（`chapter_id` 必填——全库批次会把「跨章收件箱」提前拖进来） */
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
  generatedAt: z.string(), // ISO 8601；本次计算时刻
  scanned: z.object({
    entities: z.number().int().nonnegative(), // 实际扫描的未软删实体数（截断后）
    relations: z.number().int().nonnegative(),
    chapters: z.number().int().nonnegative(), // 未软删章数
    hooks: z.number().int().nonnegative(), // 全部未软删伏笔（≠ hookHealth.activeCount）
  }),
  truncated: z.boolean(), // true = 实体扫描达到 DIAGNOSTICS_MAX_ENTITIES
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
        severity: diagnosticsSeveritySchema,
        field: z.string(),
        description: z.string(),
      }),
    ),
    relationConflicts: z.array(
      z.object({
        rule: diagnosticsRelationRuleSchema,
        severity: diagnosticsSeveritySchema,
        entityA: diagnosticsEntityRefSchema,
        entityB: diagnosticsEntityRefSchema,
        field: z.literal("relations"),
        description: z.string(),
      }),
    ),
    orphans: z.object({
      unusedCharacters: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          lastActiveChapter: z.number().int().nullable(),
          severity: diagnosticsSeveritySchema,
          description: z.string(),
        }),
      ),
      unresolvedDeltas: z.array(
        z.object({
          id: z.string(),
          nodeId: z.string(),
          targetType: z.string(),
          targetId: z.string(),
          reason: z.string(),
          severity: diagnosticsSeveritySchema,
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
          severity: diagnosticsSeveritySchema,
          // 端点已物理删除：不给 name / description，也不渲染引用 chip
        }),
      ),
      inconsistentSoftDeletes: z.array(
        z.object({
          kind: z.enum(["relation", "delta"]),
          recordId: z.string(),
          nodeId: z.string().nullable(),
          endpointId: z.string().nullable(),
          severity: diagnosticsSeveritySchema,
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
          id: z.string(),
          name: z.string(),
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
