// API 客户端基础封装（T7.2）
// 响应类型沿用 @whispering233/ai-editor-shared 的导出类型（z.infer 的结果，仅类型、编译期消失）；
// 本文件不 import zod 运行时（校验执行边界：zod 校验仅在服务端执行，避免 50KB 级依赖进浏览器包）
import type {
  AnnotationKind,
  AnnotationStatus,
  BackupEntry,
  ChatSessionMessage,
  CloudConfigPutResult,
  CloudImportBookResult,
  CloudPullResult,
  CloudPushResult,
  CloudRemoteBooksResult,
  CloudStatus,
  CloudTestResult,
  CharacterMentionsRes,
  ChatBranchPoint,
  ChatContextUsage,
  ChatSessionSummary,
  ChatUsage,
  ComputeStateResult,
  DeductionAnchor,
  DeductionDraftCreateRes,
  DeductionDraftDetailRes,
  DeductionDraftPatchReq,
  DeductionDraftPatchRes,
  DeductionDraftsRes,
  DeductionPromoteRes,
  DeductionSelectRes,
  DeductionSessionCreateRes,
  DeductionSessionDetailRes,
  DeductionSessionPatchRes,
  DeductionSessionsRes,
  DeltaChange,
  DeltaRecord,
  DiagnosticsHealthRes,
  EntityDirectoryItem,
  EntitySummary,
  ErrorCode,
  NovelTxtLayout,
  OutlineTree,
  PracticeDraftPutRes,
  PracticePieceDetail,
  PracticePiecesRes,
  PracticeSampleDetail,
  PracticeSamplesRes,
  PracticeStylePack,
  PracticeTopicSource,
  ProjectAgents,
  ProjectConfig,
  ProjectDeleteRes,
  ProjectImportRes,
  ProjectLanguage,
  ProjectListRes,
  SearchRes,
  TextAnalysisReq,
  TextAnalysisRes,
  TrashClearRes,
  WorkspaceKind,
  WritingStatsRes,
} from "@whispering233/ai-editor-shared";
import type {
  ContextReport,
  ContextSessionsRes,
  ContextSessionType,
  ContextTextKind,
  ContextTextRes,
  EntityType,
  HookStatus,
  PromptKey,
} from "@whispering233/ai-editor-shared";
import { beginRead, endRead } from "./inflight";
import type { ConfigFileName } from "@whispering233/ai-editor-shared/schemas";
import type { FocusContext } from "./focus";
import { API_BASE_PATH } from "@whispering233/ai-editor-shared";

const API_BASE = API_BASE_PATH;

/** 客户端侧错误码补充（不在服务端 ErrorCode 枚举内）：网络层 / 响应解析失败 */
export const CLIENT_NETWORK_ERROR = "CLIENT_NETWORK_ERROR" as const;

/**
 * 服务端扩展码中**客户端需要分支**的部分（`packages/server/src/middleware/error.ts` 的
 * `SERVER_ERROR_CODES`）。shared 的 `ErrorCode` 枚举不含服务端扩展码——「错误码分散」是已登记
 * 技术债（见 `docs/api/error-code.md`）；客户端要按码分支时在此声明，避免各处 `as` 强转。
 */
export type ServerBranchErrorCode = "CLOUD_NOT_CONFIGURED" | "CLOUD_CONFLICT" | "CLOUD_BACKUP_TOO_LARGE";

export type ClientErrorCode = typeof CLIENT_NETWORK_ERROR | ServerBranchErrorCode;

/** API 错误：服务端 {success:false,error} 包裹或客户端网络层失败 */
export class ApiError extends Error {
  readonly code: ErrorCode | ClientErrorCode;
  constructor(code: ErrorCode | ClientErrorCode, message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}

/** 查询参数（snake_case，命名约定）；undefined / null 自动跳过 */
export type ApiQuery = Record<string, string | number | boolean | undefined | null>;

export interface ApiFetchOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
 /** 请求体：自动 JSON 序列化（请求字段 snake_case） */
  body?: unknown;
  query?: ApiQuery;
  headers?: HeadersInit;
  signal?: AbortSignal;
}

function buildQueryString(query: ApiQuery): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    params.set(key, String(value));
  }
  const s = params.toString();
  return s ? `?${s}` : "";
}

function buildUrl(path: string, query?: ApiQuery): string {
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE}${p}${buildQueryString(query ?? {})}`;
}

function isSuccessEnvelope(v: unknown): v is { success: true; data: unknown } {
  return typeof v === "object" && v !== null && (v as { success?: unknown }).success === true;
}

function isErrorEnvelope(
  v: unknown,
): v is { success: false; error: { code: ErrorCode; message: string } } {
  if (typeof v !== "object" || v === null) return false;
  const e = (v as { error?: unknown }).error;
  return (
    (v as { success?: unknown }).success === false &&
    typeof e === "object" &&
    e !== null &&
    typeof (e as { code?: unknown }).code === "string" &&
    typeof (e as { message?: unknown }).message === "string"
  );
}

/**
 * 非 JSON 请求体：FormData（multipart 上传，浏览器自动带 boundary）、undefined（GET / DELETE 无体）。
 * FormData 不得由本函数设 Content-Type（boundary 由浏览器生成）。
 */
function isRawBody(body: unknown): body is FormData | undefined {
  return body === undefined || body instanceof FormData;
}

/**
 * 通用 fetch 封装：拼 /api/v1 前缀、JSON 序列化、解析统一响应包裹
 * 成功返回 data；失败抛 ApiError（code 为服务端 ErrorCode；网络层/解析失败为 CLIENT_NETWORK_ERROR）
 * body 为 FormData / Blob 时原样上传（见 isRawBody）；其余 body（JSON）语义不变
 *
 * **GET 计入在途读计数**（`lib/inflight.ts`）：刷新按钮的 loading 与「点了没反应」就靠它，
 * 且只数读——写操作有自己的 `saving` / `busy`（混进来会让刷新按钮在保存时也转圈）。
 */
export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  if ((options.method ?? "GET") !== "GET") return apiFetchInner<T>(path, options);
  beginRead();
  try {
    return await apiFetchInner<T>(path, options);
  } finally {
    endRead();
  }
}

/** 真正的请求实现（在途读计数包装见 `apiFetch`） */
async function apiFetchInner<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const { method = "GET", body, query, headers, signal } = options;

  let res: Response;
  try {
    res = await fetch(buildUrl(path, query), {
      method,
      headers: isRawBody(body) ? headers : { "Content-Type": "application/json", ...headers },
      body: isRawBody(body) ? body : JSON.stringify(body),
      signal,
    });
  } catch (err) {
 // 网络层失败（断网 / 代理不可达 / 被 abort）
    throw new ApiError(CLIENT_NETWORK_ERROR, err instanceof Error ? err.message : "网络请求失败");
  }

  const json: unknown = await res.json().catch(() => null);
  if (isSuccessEnvelope(json)) return json.data as T;
  if (isErrorEnvelope(json)) throw new ApiError(json.error.code, json.error.message);
  throw new ApiError(CLIENT_NETWORK_ERROR, `非预期响应（HTTP ${res.status}）`);
}

// ============ 端点函数（按 shared types/api.ts 的 schema 封装，返回值类型同步同源） ============

/** GET /api/v1/project/config（shared types/api.ts projectConfigSchema） */
export function getProjectConfig(): Promise<ProjectConfig> {
  return apiFetch<ProjectConfig>("/project/config");
}

/** PUT /api/v1/project/config 请求体（projectConfigUpdateReqSchema，snake_case；
 * `prompt` 已移除（strict 拒绝）——项目规则改由 PUT /project/agents 写入） */
export interface UpdateProjectConfigBody {
  name?: string;
  language?: ProjectLanguage;
  current_position?: string | null; // 须指向存在的非软删 **chapter** 节点（服务端校验；非章 → 400）
 /** 自动备份频率（修订）：null = 关闭；仅枚举 1/5/10/15/30/60（BACKUP_FREQUENCIES），其他 → 400 */
  backup_frequency_minutes?: number | null;
 /** 推演边界标记（**全量替换**）：须为可见的 **chapter** 节点 id（非章/不可见 → 400）；
  *  [] = 清空全部标记；省略 = 不动。服务端去重 + 按可见章先序归一（见 docs/api/10-api-project.md） */
  deduction_nodes?: string[];
  /** 项目级故事前提（**全量替换**；空串 = 清空）：上限 = shared `MAX_PROJECT_PREMISE_CHARS`，越界 400 */
  premise?: string;
  /** 故事构思（**全量替换**；空串 = 清空）：上限 = shared `MAX_PROJECT_STORY_CONCEPT_CHARS`，越界 400；不进系统提示 */
  story_concept?: string;
  /** 一句话主线（**全量替换**；空串 = 清空）：上限 = shared `MAX_PROJECT_LOGLINE_CHARS`，越界 400；与 premise 同权（值变化 → 在途 409） */
  logline?: string;
}

export interface UpdateProjectConfigRes {
  updated: true;
}

/** PUT /api/v1/project/config */
export function updateProjectConfig(
  patch: UpdateProjectConfigBody,
): Promise<UpdateProjectConfigRes> {
  return apiFetch<UpdateProjectConfigRes>("/project/config", { method: "PUT", body: patch });
}

// ============ 项目规则文件 （唯一事实源，取代 project.json `prompt`） ============

/** GET /api/v1/project/agents 响应（shared projectAgentsGetResSchema） */
export type ProjectAgentsRes = ProjectAgents;

/**
 * 读取项目规则文件：
 * - 无当前项目 → 409 NO_PROJECT_OPEN
 * - 文件不存在不报错：返回 exists:false + 空串（前端展示空编辑区）
 * - updatedAt = 文件 mtime（ISO 8601）——外部修改检测依据
 */
export function getProjectAgents(): Promise<ProjectAgentsRes> {
  return apiFetch<ProjectAgentsRes>("/project/agents");
}

/** PUT /api/v1/project/agents 响应（shared projectAgentsPutResSchema） */
export interface SaveProjectAgentsRes {
  saved: true;
 /** 写入后的文件 mtime（ISO 8601）——前端更新本地比对基线（外部修改检测用） */
  updatedAt: string;
}

/**
 * 写入项目规则文件 （设置页直接编辑文件内容）：
 * - 整体替换（非追加）；空串 = 清空规则（保留空文件不删除）
 * - 文件不存在自动创建；写入走原子写（同款）
 * - 无当前项目 → 409 NO_PROJECT_OPEN
 */
export function saveProjectAgents(content: string): Promise<SaveProjectAgentsRes> {
  return apiFetch<SaveProjectAgentsRes>("/project/agents", { method: "PUT", body: { content } });
}

/** GET /api/v1/outline（shared types/api.ts outlineTreeSchema）
 * withMetadata：联查统计（节点 hookCount/charCount/deltaCount + **章的 textLength**）——
 * **按页开启**（卡 12.5）：只有展示字数的页面（大纲页 / 章详情页）传 true，其余页面留默认
 * （少一次跨表联查）；口径见 docs/api/60-api-outline.md、docs/api/110-api-manuscript.md */
export function getOutline(options: { withMetadata?: boolean } = {}): Promise<OutlineTree> {
  return apiFetch<OutlineTree>("/outline", {
    query: options.withMetadata === true ? { with_metadata: "true" } : {},
  });
}

// ============ 大纲操作（S2.3；契约 = docs/api/60-api-outline.md「大纲操作」，严格三层） ============

/** 大纲节点类型（严格三层：volume → chapter → scene） */
export type OutlineNodeType = "volume" | "chapter" | "scene";

/** POST /api/v1/outline 请求体（parent_id 必填：volume→root、chapter→volume、scene→chapter） */
export interface CreateOutlineBody {
  type: OutlineNodeType;
  title: string; // 1-200 字符
  parent_id: string;
  summary?: string;
}

/** POST /api/v1/outline 响应（201） */
export interface CreateOutlineRes {
  id: string;
  type: string;
  title: string;
  parentId: string | null;
  updatedAt: string;
}

/** 创建大纲节点（错误：400 VALIDATION_ERROR——parent_id 缺失/层级非法） */
export function createOutlineNode(body: CreateOutlineBody): Promise<CreateOutlineRes> {
  return apiFetch<CreateOutlineRes>("/outline", { method: "POST", body });
}

/** PUT /api/v1/outline/:nodeId 请求体（标题/摘要/结构化 data 可部分更新；data 浅合并——未传字段保留） */
export interface UpdateOutlineBody {
  title?: string;
  summary?: string;
 /** 节点结构化信息：按节点层级的 OUTLINE_NODE_DATA_SCHEMAS 校验（服务端），失败 400 VALIDATION_ERROR */
  data?: Record<string, unknown>;
}

/** 更新大纲节点标题/摘要 */
export function updateOutlineNode(
  nodeId: string,
  patch: UpdateOutlineBody,
): Promise<{ updated: true }> {
  return apiFetch<{ updated: true }>(`/outline/${nodeId}`, { method: "PUT", body: patch });
}

/** PUT /api/v1/outline/:nodeId/move 请求体（order：兄弟位置 0-based；层级约束同创建） */
export interface MoveOutlineBody {
  parent_id: string;
  order: number;
}

/** PUT /api/v1/outline/:nodeId/move 响应 */
export interface MoveOutlineRes {
  moved: true;
  previousParentId: string;
  newParentId: string;
}

/** 移动大纲节点（节点在树间重新排序；错误：404 OUTLINE_NODE_NOT_FOUND / 400 VALIDATION_ERROR） */
export function moveOutlineNode(nodeId: string, body: MoveOutlineBody): Promise<MoveOutlineRes> {
  return apiFetch<MoveOutlineRes>(`/outline/${nodeId}/move`, { method: "PUT", body });
}

/** DELETE /api/v1/outline/:nodeId 响应（软删；cascaded = 级联移除的子节点/关系/Delta 计数） */
export interface DeleteOutlineRes {
  deleted: true;
  cascaded: {
    children: number;
    relations: number;
    deltas: number;
  };
}

/** 软删大纲节点（标记 deleted，本体保留可还原；级联子节点/关系/Delta） */
export function deleteOutlineNode(nodeId: string): Promise<DeleteOutlineRes> {
  return apiFetch<DeleteOutlineRes>(`/outline/${nodeId}`, { method: "DELETE" });
}

// ============ 章正文（卡 12.5；契约 docs/api/110-api-manuscript.md） ============

/** GET /api/v1/manuscript/:chapterNodeId 响应（共享类型见 shared manuscriptGetResSchema） */
export interface ManuscriptRes {
  chapterNodeId: string;
 /** 块数组 JSON 字符串；从未写过 = ""（客户端按空文档处理） */
  content: string;
 /** 版本戳（ISO 8601）；从未写过 = null——保存时作为 base_updated_at 回传做冲突判定 */
  updatedAt: string | null;
 /** 正文字数（= 服务端派生投影的 JS 字符串长度；从未写过 = 0） */
  charCount: number;
}

/** 读取章正文（404 OUTLINE_NODE_NOT_FOUND = 章不存在/已软删；400 VALIDATION_ERROR = 非章节点） */
export function getManuscript(chapterNodeId: string): Promise<ManuscriptRes> {
  return apiFetch<ManuscriptRes>(`/manuscript/${chapterNodeId}`);
}

/**
 * 阅读页读取章**纯文本**（`GET /manuscript/:id/text`；`content_text` 投影）。
 * 与块正文同一前置：404 / 400 语义相同；空章 = 200 + 空串。`signal` 供切章中止。
 */
export interface ManuscriptTextRes {
  chapterNodeId: string;
  text: string;
  charCount: number;
}

export function getManuscriptText(
  chapterNodeId: string,
  signal?: AbortSignal,
): Promise<ManuscriptTextRes> {
  return apiFetch<ManuscriptTextRes>(`/manuscript/${chapterNodeId}/text`, { signal });
}

/** 「本章待回收」条目（`GET /api/v1/hook/expected`：只需 rail 一行展示的字段） */
export interface ExpectedHookItem {
  id: string;
  name: string;
  status: HookStatus;
}

/** GET /api/v1/hook/expected?node_id= 响应（无分页；空命中 = `items: []`） */
export interface ExpectedHooksRes {
  items: ExpectedHookItem[];
}

/** 取某大纲节点上「待回收」的伏笔（未软删、`data.expected_resolve_node_id` 字面相等、状态未回收） */
export function getExpectedHooks(nodeId: string): Promise<ExpectedHooksRes> {
  return apiFetch<ExpectedHooksRes>("/hook/expected", { query: { node_id: nodeId } });
}

/** 「已写未回收」条目（`GET /api/v1/hook/written-unresolved`：预计回收章**已写过正文**却仍未回收） */
export interface WrittenUnresolvedHookItem {
  id: string;
  name: string;
  status: HookStatus;
  expectedResolveNodeId: string;
  /** 预计回收章的章号（服务端 `deriveChapterOrder` 口径） */
  expectedResolveChapterNumber: number;
  expectedResolveChapterTitle: string;
}

/** GET /api/v1/hook/written-unresolved 响应（无分页；空命中 = `hooks: []`） */
export interface WrittenUnresolvedHooksRes {
  items: WrittenUnresolvedHookItem[];
}

/** 全书「已写未回收」伏笔（不按章过滤；两处消费：写作页 rail 的计数 + 伏笔页的行标记 / 筛选） */
export function getWrittenUnresolvedHooks(): Promise<WrittenUnresolvedHooksRes> {
  return apiFetch<WrittenUnresolvedHooksRes>("/hook/written-unresolved");
}

// ============ 码字统计（docs/api/130-api-writing-stats.md） ============

/** GET /api/v1/writing-stats（当前小说全部按天统计行；空库 → totalChars 0 / totalDays 0 / days []） */
export function getWritingStats(): Promise<WritingStatsRes> {
  return apiFetch<WritingStatsRes>("/writing-stats");
}

// ============ 作品体检（docs/api/180-api-diagnostics.md） ============

/** GET /api/v1/diagnostics/health（只读、无入参；空书也是 200 + 空数组）。 */
export function getDiagnosticsHealth(): Promise<DiagnosticsHealthRes> {
  return apiFetch<DiagnosticsHealthRes>("/diagnostics/health");
}

// ============ 小说分析（docs/api/150-api-analysis.md） ============

/**
 * POST /api/v1/analysis/text（全书文本统计快照；只读、每次现算）。
 * 用 POST 的唯一原因：入参里有自定义词表（数组）；语义仍是查询，不计入在途读计数（只在 GET 计）。
 */
export function getTextAnalysis(body?: TextAnalysisReq): Promise<TextAnalysisRes> {
  return apiFetch<TextAnalysisRes>("/analysis/text", { method: "POST", body });
}

/** PUT /api/v1/manuscript/:chapterNodeId 响应 */
export interface SaveManuscriptRes {
  updated: true;
 /** 本次写入后的新版本戳——客户端保存成功后以此更新本地基准 */
  updatedAt: string;
  charCount: number;
}

/**
 * 保存章正文（整篇覆盖）：
 * - `baseUpdatedAt` = 保存前读到的版本戳；**省略 = 不做冲突检查**（「覆盖保存」路径）——
 *   服务端仅在携带 base_updated_at 时比对，不一致 → 409 DOCUMENT_STALE
 * - 请求体字段为服务端 snake_case（本函数负责映射，同 moveSetting 写法）
 */
export function saveManuscript(
  chapterNodeId: string,
  body: { content: string; baseUpdatedAt?: string; forceSnapshot?: boolean },
): Promise<SaveManuscriptRes> {
  return apiFetch<SaveManuscriptRes>(`/manuscript/${chapterNodeId}`, {
    method: "PUT",
    body: {
      content: body.content,
      ...(body.baseUpdatedAt !== undefined ? { base_updated_at: body.baseUpdatedAt } : {}),
      // 一次性：只为「整章覆盖」类动作（全部替换）留退路，见 docs/api/110-api-manuscript.md
      ...(body.forceSnapshot === true ? { force_snapshot: true } : {}),
    },
  });
}

// ============ 章级历史（快照 + 恢复；docs/api/110-api-manuscript.md「章级历史」） ============

/** 历史快照摘要（列表项；不含正文） */
export interface ChapterSnapshotSummary {
  seq: number;
 /** 该快照写入时刻（ISO 8601） */
  createdAt: string;
 /** 该快照的正文字数（与当前 charCount 之差 = 列表行的「多/少 N 字」） */
  charCount: number;
}

/** GET /api/v1/manuscript/:chapterNodeId/snapshots 响应（服务端已按 seq 降序 = 新→旧，客户端不重排） */
export interface ChapterSnapshotsRes {
  snapshots: ChapterSnapshotSummary[];
}

/** 列出该章历史快照（404 = 章不存在/已软删；400 = 节点不是章） */
export function listChapterSnapshots(chapterNodeId: string): Promise<ChapterSnapshotsRes> {
  return apiFetch<ChapterSnapshotsRes>(`/manuscript/${chapterNodeId}/snapshots`);
}

/** 单份快照（只读预览）：`content` = 块数组 JSON 字符串，与 GET 正文同形，可直喂块编辑器 */
export interface ChapterSnapshotDetail extends ChapterSnapshotSummary {
  content: string;
}

/** 取单份历史快照（404 SNAPSHOT_NOT_FOUND = 该章没有这个 seq） */
export function getChapterSnapshot(
  chapterNodeId: string,
  seq: number,
): Promise<ChapterSnapshotDetail> {
  return apiFetch<ChapterSnapshotDetail>(`/manuscript/${chapterNodeId}/snapshots/${seq}`);
}

/**
 * 恢复到某份历史快照（响应与 PUT 同形）：
 * - 服务端**先强制**把当前正文压一份快照（绕过节流）⇒ 恢复完还能退回恢复前那一版
 * - 不带版本戳（服务端主动动作，不做 `base_updated_at` 冲突判定）；幂等：当前内容已是目标 → 不写库
 * - 404 SNAPSHOT_NOT_FOUND = 快照不属于该章（可能已被裁剪）
 */
export function restoreChapterSnapshot(
  chapterNodeId: string,
  snapshotId: number,
): Promise<SaveManuscriptRes> {
  return apiFetch<SaveManuscriptRes>(`/manuscript/${chapterNodeId}/restore`, {
    method: "POST",
    body: { snapshot_id: snapshotId },
  });
}

// ============ 段落批注（契约 = docs/api/190-api-annotations.md） ============

/** 一条批注（响应形态；`quote` 是锚点原句，位置由客户端现算） */
export interface AnnotationItem {
  id: string;
  chapterId: string;
  quote: string;
  body: string;
  author: "ai";
  status: AnnotationStatus;
  /** 意见类型（4 类 + general；旧数据 / 兜底 = general） */
  kind: AnnotationKind;
  createdAt: string;
  updatedAt: string;
}

/** GET /api/v1/annotation?chapter_id= 响应（按章全量 + 三态计数） */
export interface AnnotationListRes {
  items: AnnotationItem[];
  counts: Record<AnnotationStatus, number>;
}

/** 列出该章批注（404 = 章不存在；400 = 不是章；章软删 = 空列表） */
export function listAnnotations(chapterId: string): Promise<AnnotationListRes> {
  return apiFetch<AnnotationListRes>(`/annotation?chapter_id=${encodeURIComponent(chapterId)}`);
}

/** 切换批注状态（三态可互切；404 ANNOTATION_NOT_FOUND = 不存在或章已不可见） */
export function patchAnnotation(id: string, status: AnnotationStatus): Promise<{
  id: string;
  status: AnnotationStatus;
  updatedAt: string;
}> {
  return apiFetch(`/annotation/${id}`, { method: "PATCH", body: { status } });
}

// ============ 回收站（S2.3 大纲侧 + S4.4 实体侧补齐；契约 = docs/api/70-api-trash.md「回收站」） ============

/** GET /api/v1/trash 响应（实体侧条目；type 为四类实体之一） */
export interface TrashEntity {
  id: string;
  type: EntityType;
  name: string;
  deletedAt: string;
}

/** 软删大纲节点（回收站列表条目） */
export interface TrashOutlineNode {
  id: string;
  type: OutlineNodeType;
  title: string;
  deletedAt: string;
}

export interface TrashListRes {
  entities: TrashEntity[];
  nodes: TrashOutlineNode[];
}

/** 列出回收站软删对象 */
export function getTrashList(): Promise<TrashListRes> {
  return apiFetch<TrashListRes>("/trash");
}

/** POST /api/v1/trash/entity/:type/:id/restore 响应（级联还原关系/Delta） */
export interface RestoreTrashEntityRes {
  restored: true;
  restoredRelations: number;
  restoredDeltas: number;
}

/** 还原软删实体（错误：404 ENTITY_NOT_FOUND——目标已被 purge 的残留请求） */
export function restoreTrashEntity(type: EntityType, id: string): Promise<RestoreTrashEntityRes> {
  return apiFetch<RestoreTrashEntityRes>(`/trash/entity/${type}/${id}/restore`, { method: "POST" });
}

/** 彻底删除实体（仅回收站清理用；物理清除不可恢复；错误：404 ENTITY_NOT_FOUND / 400 VALIDATION_ERROR 未软删） */
export function purgeTrashEntity(type: EntityType, id: string): Promise<PurgeOutlineRes> {
  return apiFetch<PurgeOutlineRes>(`/trash/entity/${type}/${id}`, { method: "DELETE" });
}

/** POST /api/v1/trash/outline/:nodeId/restore 响应（级联还原子节点/关系/Delta） */
export interface RestoreOutlineRes {
  restored: true;
  restoredChildren: number;
  restoredRelations: number;
  restoredDeltas: number;
}

/** 还原软删大纲节点（错误：404 OUTLINE_NODE_NOT_FOUND / 409 OUTLINE_ANCESTOR_DELETED——需先还原祖先） */
export function restoreOutlineNode(nodeId: string): Promise<RestoreOutlineRes> {
  return apiFetch<RestoreOutlineRes>(`/trash/outline/${nodeId}/restore`, { method: "POST" });
}

/** DELETE /api/v1/trash/outline/:nodeId 响应（purge：递归物理清除整棵子树，不可恢复） */
export interface PurgeOutlineRes {
  purged: true;
}

/** 彻底删除大纲节点（仅回收站清理用；物理清除不可恢复） */
export function purgeOutlineNode(nodeId: string): Promise<PurgeOutlineRes> {
  return apiFetch<PurgeOutlineRes>(`/trash/outline/${nodeId}`, { method: "DELETE" });
}

/** 清空回收站（两侧一次性物理清除；响应 = 实际清除量，空回收站 = 0/0，幂等；不可恢复） */
export function clearTrash(): Promise<TrashClearRes> {
  return apiFetch<TrashClearRes>("/trash/clear", { method: "POST" });
}

// ============ 实体 CRUD（S3.5；契约 = docs/api/30-api-entity.md「实体 CRUD」，软删过滤） ============

/** GET /api/v1/entity/:type 查询参数（snake_case；q 模糊匹配 name，limit 缺省/上限 = `DEFAULT_ENTITY_LIST_LIMIT` / `MAX_ENTITY_LIST_LIMIT`；
 * tag = 标签包含筛选，setting 走 data.rules、event 走 data.tags；
 * parent_id = 上级设定筛选（仅 setting）：递归子树（含所有后代、不含自身）；
 * url = 来源筛选（仅 reference）：两侧都归一后比较，空串 = 不过滤（来源判重，见 docs/api/30-api-entity.md） */
export interface ListEntitiesQuery {
  q?: string;
  offset?: number;
  limit?: number;
  sort?: "name" | "created_at" | "updated_at" | "priority";
  order?: "asc" | "desc";
  tag?: string;
  parent_id?: string;
  url?: string;
}

/** GET /api/v1/entity/:type 响应（列表摘要，不含完整 data） */
export interface EntityListRes {
  items: EntitySummary[];
  total: number;
  offset: number;
  limit: number;
}

/** 列出实体（软删对象默认过滤——，回收站是唯一访问入口） */
export function listEntities(
  type: EntityType,
  query: ListEntitiesQuery = {},
): Promise<EntityListRes> {
 // ListEntitiesQuery（interface）无索引签名，赋给 ApiQuery（Record）需断言——字段均为 ApiQuery 值子集
  return apiFetch<EntityListRes>(`/entity/${type}`, { query: query as ApiQuery });
}

/** GET /api/v1/entity/directory（全量名录：写作页内联实体高亮；无分页） */
export interface EntityDirectoryRes {
  items: EntityDirectoryItem[];
}

export function getEntityDirectory(): Promise<EntityDirectoryRes> {
  return apiFetch<EntityDirectoryRes>("/entity/directory");
}

/** GET /api/v1/entity/:type/:id 响应（详情：完整 data + 紧邻 1 跳关系 + Delta 计数；404 ENTITY_NOT_FOUND） */
export interface EntityDetailRes {
  id: string;
  type: EntityType;
  name: string;
  data: Record<string, unknown>;
 /** 双向紧邻关系（形状同 RelationSummaryItem，见关系段定义——联表填充端点名称） */
  relations: RelationSummaryItem[];
  deltaCount: number;
  createdAt: string;
  updatedAt: string;
}

/** 获取实体详情（S3.6 详情页同样使用） */
export function getEntityDetail(type: EntityType, id: string): Promise<EntityDetailRes> {
  return apiFetch<EntityDetailRes>(`/entity/${type}/${id}`);
}

/** GET /api/v1/entity/character/:id/mentions 查询（分页只作用于章列表；扫描成本不随分页降低） */
export interface CharacterMentionsQuery {
  offset?: number;
  limit?: number;
}

/** 人物正文提及（仅人物；第一版按需扫描，不建索引） */
export function listCharacterMentions(
  id: string,
  query: CharacterMentionsQuery = {},
): Promise<CharacterMentionsRes> {
  return apiFetch<CharacterMentionsRes>(`/entity/character/${id}/mentions`, {
    query: query as ApiQuery,
  });
}

/** POST /api/v1/entity/:type 请求体（name 必填 1-100；data 按 type 的字段 schema） */
export interface CreateEntityBody {
  name: string;
  data?: Record<string, unknown>;
}

/** POST /api/v1/entity/:type 响应（201；400 VALIDATION_ERROR） */
export interface CreateEntityRes {
  id: string;
  type: EntityType;
  name: string;
  data: Record<string, unknown>;
  createdAt: string;
}

/** 创建实体 */
export function createEntity(type: EntityType, body: CreateEntityBody): Promise<CreateEntityRes> {
  return apiFetch<CreateEntityRes>(`/entity/${type}`, { method: "POST", body });
}

/** PUT /api/v1/entity/:type/:id 请求体（partial update：仅合并传入的 data 字段） */
export interface UpdateEntityBody {
  name?: string;
  data?: Record<string, unknown>;
}

/** 更新实体（404 ENTITY_NOT_FOUND） */
export function updateEntity(
  type: EntityType,
  id: string,
  patch: UpdateEntityBody,
): Promise<{ id: string; updated: true }> {
  return apiFetch<{ id: string; updated: true }>(`/entity/${type}/${id}`, {
    method: "PUT",
    body: patch,
  });
}

/** PUT /api/v1/entity/setting/:id/move（设定同级重排 / 改父 + 重排复合写） */
export interface MoveSettingBody {
 /** 目标父设定 id；null = 移为顶层根（无上级）。与当前父相同（含同为根）→ 仅重排 */
  parentId: string | null;
 /** 0-based 同级组内序（改父后 = 新父子级组内位置 / 未改父 = 当前同级组内位置）；越界 clamp；缺省 = 组尾 */
  order?: number;
}

/** 移动设定（404 ENTITY_NOT_FOUND；自指/成环/目标父缺失 → 400 VALIDATION_ERROR） */
export function moveSetting(id: string, body: MoveSettingBody): Promise<{ moved: true }> {
  return apiFetch<{ moved: true }>(`/entity/setting/${id}/move`, {
    method: "PUT",
    body: { parent_id: body.parentId, ...(body.order !== undefined ? { order: body.order } : {}) },
  });
}

/** DELETE /api/v1/entity/:type/:id 响应（软删 + 级联计数） */
export interface DeleteEntityRes {
  deleted: true;
  cascaded: {
    relations: number;
    deltas: number;
  };
}

/** 软删实体（标记 deleted_at，本体保留可还原；级联移除关系与 Delta） */
export function deleteEntity(type: EntityType, id: string): Promise<DeleteEntityRes> {
  return apiFetch<DeleteEntityRes>(`/entity/${type}/${id}`, { method: "DELETE" });
}

/** PUT /api/v1/entity/event/:id/move 请求体（order：0-based 全局事件线性序；负数由 schema 拒绝） */
export interface MoveEventBody {
  order: number;
}

/** PUT /api/v1/entity/event/:id/move 响应（仅 event 支持，其余实体无 sort_order 语义） */
export interface MoveEventRes {
  moved: true;
}

/** 移动时间轴事件（拖拽排序；error：404 ENTITY_NOT_FOUND / 400 VALIDATION_ERROR） */
export function moveEntityEvent(id: string, body: MoveEventBody): Promise<MoveEventRes> {
  return apiFetch<MoveEventRes>(`/entity/event/${id}/move`, { method: "PUT", body });
}

/** PUT /api/v1/entity/timepoint/:id/move（G2：时间点拖拽重排，双独立线性序——只动组间序，组内事件不动） */
export function moveEntityTimepoint(id: string, body: MoveEventBody): Promise<MoveEventRes> {
  return apiFetch<MoveEventRes>(`/entity/timepoint/${id}/move`, { method: "PUT", body });
}

/** POST /api/v1/entity/event/:id/move_to 请求体（复合端点：改挂载 + 重排一次事务提交，G2） */
export interface MoveEventToBody {
 /** 目标时间点 id（null = 移出到「未挂载」兜底区，仅重排不建挂载） */
  timepoint_id: string | null;
 /** 目标位置（0-based 全局事件线性序，语义同 event move：越界 clamp、负数 400） */
  order: number;
}

/** 事件跨组拖拽/挂载变更（G2：替代「删旧 occurs_at + 建新 + move」两步分调，事务原子；
 * error：404 ENTITY_NOT_FOUND / 400 VALIDATION_ERROR（timepoint 不存在或已软删）） */
export function moveEntityEventTo(id: string, body: MoveEventToBody): Promise<MoveEventRes> {
  return apiFetch<MoveEventRes>(`/entity/event/${id}/move_to`, { method: "POST", body });
}

// ============ 关系（S3.6；契约 = docs/api/40-api-relation.md「关系」，物理删） ============

/** GET /api/v1/relation 列表项（联表填充的端点名称；depth=1 紧邻展示用） */
export interface RelationSummaryItem {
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

/** GET /api/v1/relation 查询（depth 必填 1|2|3；其余可选过滤） */
export interface ListRelationsQuery {
  source_type?: string;
  source_id?: string;
  target_type?: string;
  target_id?: string;
  relation_type?: string;
  depth: 1 | 2 | 3;
}

/** GET /api/v1/relation 响应（MVP 用 depth=1：直接关系；paths 是 depth>=2 附加） */
export interface ListRelationsRes {
  relations: RelationSummaryItem[];
  paths?: Array<{
    nodes: Array<{ type: string; id: string; name: string }>;
    edges: Array<{ from: string; to: string; relationType: string }>;
  }>;
}

/** 查询关系（端点过滤可选；详情页用 source 或 target = 当前实体查 1 跳）。
 * 显式构造 query 字面量：ListRelationsQuery 接口无 index signature，直接透传不满足 ApiQuery（Record） */
export function listRelations(query: ListRelationsQuery): Promise<ListRelationsRes> {
  return apiFetch<ListRelationsRes>("/relation", {
    query: {
      source_type: query.source_type,
      source_id: query.source_id,
      target_type: query.target_type,
      target_id: query.target_id,
      relation_type: query.relation_type,
      depth: query.depth,
    },
  });
}

/** POST /api/v1/relation 请求体（snake_case；metadata 可选） */
export interface CreateRelationBody {
  source_type: string;
  source_id: string;
  target_type: string;
  target_id: string;
  relation_type: string;
  metadata?: Record<string, unknown>;
}

/** POST /api/v1/relation 响应（201；409 RELATION_EXISTS——已存在） */
export interface CreateRelationRes {
  id: string;
  relation: {
    sourceType: string;
    sourceId: string;
    targetType: string;
    targetId: string;
    relationType: string;
  };
}

/** 建立关系（409 RELATION_EXISTS → 提示「这条关系已经存在」） */
export function createRelation(body: CreateRelationBody): Promise<CreateRelationRes> {
  return apiFetch<CreateRelationRes>("/relation", { method: "POST", body });
}

/** DELETE /api/v1/relation/:id 响应（物理删除，不进入回收站；404 RELATION_NOT_FOUND） */
export function deleteRelation(id: string): Promise<{ deleted: true }> {
  return apiFetch<{ deleted: true }>(`/relation/${id}`, { method: "DELETE" });
}

/** PUT /api/v1/relation/:id 响应（200；404 RELATION_NOT_FOUND——不存在/已软删） */
export interface UpdateRelationMetaRes {
  updated: true;
}

/** 更新关系元数据（整体替换；关系标签线上编辑用——「PUT /relation/:id」） */
export function updateRelationMeta(
  id: string,
  metadata: Record<string, unknown>,
): Promise<UpdateRelationMetaRes> {
  return apiFetch<UpdateRelationMetaRes>(`/relation/${id}`, { method: "PUT", body: { metadata } });
}

// ============ Delta（S5.4；契约 = docs/api/50-api-delta.md「Delta 变更追踪」 + shared delta*Schema） ============

/** GET /api/v1/delta/node/:nodeId 响应（按节点查该节点触发的全部 Delta） */
export interface DeltaByNodeRes {
  nodeId: string;
  deltas: DeltaRecord[];
}

/** 获取大纲节点触发的变更记录。
 * 未定义该端点 404：节点缺失/软删 → 200 空数组（server 三态过滤）；
 * 调用方无需处理 OUTLINE_NODE_NOT_FOUND（node-delta-list.tsx 错误分支仅为防御） */
export function getDeltasByNode(nodeId: string): Promise<DeltaByNodeRes> {
  return apiFetch<DeltaByNodeRes>(`/delta/node/${nodeId}`);
}

/** POST /api/v1/delta/compute 请求体（snake_case；服务端按章序前缀累积：at_node → 进度章映射） */
export interface ComputeDeltaBody {
  target_type: string;
  target_id: string;
  at_node_id: string;
}

/**
 * 计算实体到达指定大纲节点时的累积状态（op=update from 不匹配 → 跳过 +
 * conflicts 标注，非 409；404 OUTLINE_NODE_NOT_FOUND——at_node 已 purge）
 */
export function computeDeltaState(body: ComputeDeltaBody): Promise<ComputeStateResult> {
  return apiFetch<ComputeStateResult>("/delta/compute", { method: "POST", body });
}

/** POST /api/v1/delta 请求体（snake_case；deltaCreateReqSchema：changes min 1、无 order 入参——服务端生成；
 * per-op 必填语义：set→to、update→from+to、add→value、remove→value，缺失 400 VALIDATION_ERROR） */
export interface CreateDeltaBody {
  node_id: string; // 触发变更的大纲节点 ID
  target_type: string;
  target_id: string;
  changes: DeltaChange[];
  description: string;
}

/** POST /api/v1/delta 响应（201；404 OUTLINE_NODE_NOT_FOUND——node_id 不存在/软删） */
export interface CreateDeltaRes {
  id: string;
  applied: DeltaRecord;
}

/** 追加属性变更记录（S12.3 变更记录创建入口用） */
export function createDelta(body: CreateDeltaBody): Promise<CreateDeltaRes> {
  return apiFetch<CreateDeltaRes>("/delta", { method: "POST", body });
}

// ============ 书架（S1.5；GET /api/v1/project/list，服务端扫描 books/ 子目录） ============

/** GET /api/v1/project/list 响应：**直接复用 shared 的 schema 根类型**
 *（字段增减只改 schema，不在客户端镜像一份） */
export type ProjectList = ProjectListRes;

/** 列出书架书籍（扫描 创作根/books/ 下含 project.json 的子目录） */
export function listProjects(): Promise<ProjectList> {
  return apiFetch<ProjectList>("/project/list");
}

// ============ 项目开/建/关（S1.4；「项目管理」+ S1.2 server 路由） ============

/** POST /api/v1/project/create 请求体（snake_case；config 可选；
 * `prompt` 已移除（strict 拒绝）——项目规则改由 PUT /project/agents 写入） */
export interface CreateProjectBody {
  path: string;
  config?: {
    name?: string;
    language?: ProjectLanguage;
    /** 工作区类型（缺省 novel）：落 project.json，决定目录约定之外的工具集/提示词/导航 */
    kind?: WorkspaceKind;
    /** **仅 kind = "practice"**：预置作家 id（shared AUTHOR_CATALOG 的键）——懒创建练习工作区时传；
     *  novel 传入 / 值不在预置清单 → 400 VALIDATION_ERROR */
    author_id?: string;
  };
}

/** POST /api/v1/project/create 响应 */
export interface CreateProjectRes {
  id: string;
  path: string;
  created: true;
}

/** 创建项目（错误：400 INVALID_PROJECT_PATH / 409 PROJECT_ALREADY_EXISTS） */
export function createProject(
  path: string,
  config?: CreateProjectBody["config"],
): Promise<CreateProjectRes> {
  return apiFetch<CreateProjectRes>("/project/create", {
    method: "POST",
    body: { path, ...(config !== undefined ? { config } : {}) },
  });
}

/** POST /api/v1/project/open 响应（S1.2：openResSchema 核心字段 + rebuilt/fromVersion 附加字段） */
export interface OpenProjectRes {
  id: string;
  name: string;
  language: ProjectLanguage;
  config: ProjectConfig;
 /** schema 版本不匹配时删库重建提示（「向客户端提示已重建」） */
  rebuilt?: boolean;
 /** 前向迁移提示（旧版本经 runMigrations 自动升级时 true，与 rebuilt 互斥） */
  migrated?: boolean;
 /** 重建/迁移前的 schema 版本号（备份文件命名 v{n}） */
  fromVersion?: number;
}

/** 打开项目（错误：400 INVALID_PROJECT_PATH——目录不存在/不含 project.json/链接跳转） */
export function openProject(path: string): Promise<OpenProjectRes> {
  return apiFetch<OpenProjectRes>("/project/open", { method: "POST", body: { path } });
}

/** POST /api/v1/project/close 响应（无当前项目时幂等 saved:true） */
export interface CloseProjectRes {
  saved: true;
}

/** 关闭当前项目（释放数据库连接） */
export function closeProject(): Promise<CloseProjectRes> {
  return apiFetch<CloseProjectRes>("/project/close", { method: "POST" });
}

/**
 * POST /api/v1/project/delete —— 删除书架中的一本书（本地目录 + 可选云端目录）。
 * 返回类型直接用 shared `projectDeleteResSchema` 的推导类型（响应形状不在此手抄）。
 * 失败码（docs/api/10-api-project.md）：400 `INVALID_PROJECT_PATH`、
 * 400 `CLOUD_BACKUP_TOO_LARGE` / 502 `CLOUD_*` / 409 `CLOUD_CONFLICT`（删除前的云端推送失败，
 * 未 `force` 时**什么都没删**）、500 `INTERNAL_ERROR`。
 */
export function deleteProject(body: {
  path: string;
  /** true = 云端前置推送失败时仍然删除本机（缺省 false = 中止） */
  force?: boolean;
  /** true = 同时删除云端书目录（缺省 false = 云端备份原样保留） */
  delete_remote?: boolean;
}): Promise<ProjectDeleteRes> {
  return apiFetch<ProjectDeleteRes>("/project/delete", {
    method: "POST",
    body: {
      path: body.path,
      ...(body.force !== undefined ? { force: body.force } : {}),
      ...(body.delete_remote !== undefined ? { delete_remote: body.delete_remote } : {}),
    },
  });
}

// ============ 导出/导入（「项目管理」段末尾 + shared types/api.ts
// PROJECT_EXPORT_FILE_NAMES 注释——zip 内三文件 project.json/outline.json/data.db + 可选项目文件 AGENTS.md / prompts.json（存在才含）） ============

/**
 * 解析 Content-Disposition 的文件名（RFC 5987，服务端格式
 * `attachment; filename="book.zip"; filename*=UTF-8''<书名>.zip`）：
 * - `filename*`（percent 编码，中文书名）优先，decodeURIComponent 解码
 * - 回退 ASCII `filename="..."`；解码失败（非法 percent 序列）/无 header → `fallback`
 * 纯函数（可单测）：文件名缺失回退 `fallback`（默认 `project.zip`；TXT 导出传 `book.txt`）
 */
export function parseContentDispositionFilename(
  header: string | null,
  fallback = "project.zip",
): string {
  if (header !== null) {
    const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
    if (star) {
      try {
        return decodeURIComponent(star[1]);
      } catch {
 // 非法 percent 序列 → 继续回退 ASCII filename
      }
    }
    const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header);
    if (plain) return plain[1];
  }
  return fallback;
}

/** 下载端点共用响应形态（备份 zip / 小说文档 zip / TXT / EPUB / DOCX；二进制或纯文本例外：
 * 不走 apiFetch 的 JSON 解析） */
export interface ExportDownloadRes {
  blob: Blob;
 /** 下载文件名（Content-Disposition 解析；缺失回退调用方给的 fallback） */
  filename: string;
}

/** 成功响应的 Content-Type 白名单（白名单式判定，**零误伤**：其余 2xx 一律不当下载产物） */
const ARCHIVE_CONTENT_TYPE = /zip|octet-stream/i;
const PLAIN_TEXT_CONTENT_TYPE = /^text\/plain\b/i;
/** DOCX 独立白名单（不复用 ARCHIVE_CONTENT_TYPE：zip 分支不能把 docx 当备份包） */
const DOCX_CONTENT_TYPE = /^application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document\b/i;

/**
 * 下载类端点的响应分流主体（`exportProjectZip` / `exportNovelZip` / `exportNovelTxt` /
 * `exportNovelEpubZip` / `exportNovelDocx` 共用）。
 * **不走 apiFetch**——成功响应是二进制 zip 或纯文本（通用约定「成功 {success,data}
 * JSON 包裹」的显式例外），错误响应仍是 JSON 包裹（409 NO_PROJECT_OPEN / 400 VALIDATION_ERROR 等）。
 * 响应分流（ora-1 守卫收紧）：
 * - **白名单式判定成功响应**：仅 2xx 且 Content-Type 命中 `accept` 才当下载产物
 * （服务端恒发 application/zip / text/plain / epub+zip / docx，octet-stream 为中间层改写兼容）——
 * 其余 2xx（如中间层 200 text/html）抛 CLIENT_NETWORK_ERROR，不把 HTML 当产物下载
 * - JSON（或非 2xx）：复用统一错误包裹解析抛 ApiError（错误码透传）
 */
async function fetchDownload(
  path: string,
  options: { accept: RegExp; filenameFallback: string },
): Promise<ExportDownloadRes> {
  let res: Response;
  try {
    res = await fetch(buildUrl(path));
  } catch (err) {
    throw new ApiError(CLIENT_NETWORK_ERROR, err instanceof Error ? err.message : "网络请求失败");
  }
  const contentType = res.headers.get("content-type") ?? "";
  if (res.ok && options.accept.test(contentType)) {
    const blob = await res.blob();
    return {
      blob,
      filename: parseContentDispositionFilename(
        res.headers.get("content-disposition"),
        options.filenameFallback,
      ),
    };
  }
  if (contentType.includes("application/json")) {
    const json: unknown = await res.json().catch(() => null);
    if (isErrorEnvelope(json)) throw new ApiError(json.error.code, json.error.message);
  }
 // 非预期响应（2xx 非白名单类型 / 非 JSON 错误响应）：不当作下载产物
  throw new ApiError(CLIENT_NETWORK_ERROR, `非预期响应（HTTP ${res.status}）`);
}

/** 导出当前项目为 zip 备份包（「GET /project/export」：三文件 project.json/outline.json/data.db + 可选项目文件 AGENTS.md / prompts.json，存在才含） */
export function exportProjectZip(): Promise<ExportDownloadRes> {
  return fetchDownload("/project/export", {
    accept: ARCHIVE_CONTENT_TYPE,
    filenameFallback: "project.zip",
  });
}

/**
 * 导出当前项目正文为 markdown 小说文档 zip（「GET /project/export-novel」：卷/章目录树 +
 * 章正文投影，`{书名}-小说文档.zip`）。响应契约与 `/project/export` 同口径（二进制 + JSON 错误）。
 */
export interface NovelExportRange {
  fromChapterId?: string;
  toChapterId?: string;
}

/** 章区间 → query 串（四条正文出口共用；都省略 = 全书，返回空串）。导出供单测直测拼装 */
export function novelRangeQuery(range: NovelExportRange | undefined): string {
  if (range === undefined) return "";
  const parts: string[] = [];
  if (range.fromChapterId !== undefined) parts.push(`from_chapter_id=${encodeURIComponent(range.fromChapterId)}`);
  if (range.toChapterId !== undefined) parts.push(`to_chapter_id=${encodeURIComponent(range.toChapterId)}`);
  return parts.length === 0 ? "" : `?${parts.join("&")}`;
}

export function exportNovelZip(range?: NovelExportRange): Promise<ExportDownloadRes> {
  return fetchDownload(`/project/export-novel${novelRangeQuery(range)}`, {
    accept: ARCHIVE_CONTENT_TYPE,
    filenameFallback: "project.zip",
  });
}

/**
 * 导出当前项目正文为整本单文件 TXT（「GET /project/export-novel-txt」：UTF-8 无 BOM + CRLF，
 * `{书名}.txt` / `{书名}-网文.txt`）。响应 = `text/plain; charset=utf-8`，错误仍是 JSON 包裹。
 */
export function exportNovelTxt(layout: NovelTxtLayout, range?: NovelExportRange): Promise<ExportDownloadRes> {
  const extra = novelRangeQuery(range);
  const query = extra === "" ? `?layout=${encodeURIComponent(layout)}` : `${extra}&layout=${encodeURIComponent(layout)}`;
  return fetchDownload(`/project/export-novel-txt${query}`, {
    accept: PLAIN_TEXT_CONTENT_TYPE,
    filenameFallback: "book.txt",
  });
}

/**
 * 导出当前项目正文为 EPUB 3 电子书（「GET /project/export-novel-epub」：卷/章目录 + 章正文，
 * `{书名}.epub`）。响应 = `application/epub+zip`（`ARCHIVE_CONTENT_TYPE` 已匹配），错误仍是 JSON 包裹。
 */
export function exportNovelEpubZip(range?: NovelExportRange): Promise<ExportDownloadRes> {
  return fetchDownload(`/project/export-novel-epub${novelRangeQuery(range)}`, {
    accept: ARCHIVE_CONTENT_TYPE,
    filenameFallback: "book.epub",
  });
}

/**
 * 导出当前项目正文为 Word（「GET /project/export-novel-docx」：投稿稿排版，`{书名}.docx`）。
 * 响应 MIME = `application/vnd.openxmlformats-officedocument.wordprocessingml.document`；
 * **独立的 MIME 白名单**（不复用 zip / octet-stream，避免把备份包误认成 docx 或反过来）。
 */
export function exportNovelDocx(range?: NovelExportRange): Promise<ExportDownloadRes> {
  return fetchDownload(`/project/export-novel-docx${novelRangeQuery(range)}`, {
    accept: DOCX_CONTENT_TYPE,
    filenameFallback: "book.docx",
  });
}

/** POST /api/v1/project/import 响应（类型同 shared projectImportResSchema，含 mode 分流字段） */
export type ImportProjectRes = ProjectImportRes;

/**
 * 导入备份 zip 为新书（/ 「POST /project/import」）。
 * multipart/form-data：`file` = zip 二进制 + `name` = 新书目录名（禁路径分隔符，服务端校验；
 * 目标目录由服务端决定 创作根/books/<name>/，客户端不可指定路径防越权）。
 * 走 apiFetch（body 为 FormData 时保持原样 + 浏览器自动带 boundary）；
 * 错误码：400 VALIDATION_ERROR（坏包/缺文件/书名非法/超限）、409 SCHEMA_VERSION_MISMATCH
 * （版本不兼容，文案区分更高/旧版本程序）、409 PROJECT_ALREADY_EXISTS（同名书已存在）——
 * ApiError.code 透传；成功不自动打开（与 create 一致），前端刷新书架
 */
export async function importProjectZip(file: File, name: string): Promise<ImportProjectRes> {
  const form = new FormData();
  form.append("file", file, "backup.zip");
  form.append("name", name);
  return apiFetch<ImportProjectRes>("/project/import", { method: "POST", body: form });
}

// ============ 备份管理（B2.4 + B2.6；契约 = docs/api/20-api-backup.md「备份、恢复、重命名」） ============

// 备份条目响应形状单源 = shared `types/backup.ts` 的 `BackupEntry`（本文件不再手抄一份，只做再导出）
export type { BackupEntry };

/** GET /api/v1/project/backups 响应（按时间倒序；.backups/ 不存在返回空数组不报错） */
export interface BackupsListRes {
  backups: BackupEntry[];
}

/** 列出当前项目自动备份（无项目打开 → 409 NO_PROJECT_OPEN） */
export function getProjectBackups(): Promise<BackupsListRes> {
  return apiFetch<BackupsListRes>("/project/backups");
}

/** POST /api/v1/project/backup 响应（立即备份；文件写入失败 → 500 INTERNAL_ERROR） */
export interface CreateBackupRes {
  backup: BackupEntry;
}

/**
 * 立即备份当前项目（手动触发，设置页「立即备份」按钮）。
 * @param name 自定义备份名称（可选）：trim 后 1-30 字符，服务端校验；
 * 缺省 → 纯时间戳文件名
 */
export function createProjectBackup(name?: string): Promise<CreateBackupRes> {
  return apiFetch<CreateBackupRes>("/project/backup", {
    method: "POST",
    ...(name !== undefined ? { body: { name } } : {}),
  });
}

/** POST /api/v1/project/backup/restore 响应（覆盖恢复） */
export interface RestoreBackupRes {
  restored: true;
 /** 覆盖前自动生成的当前状态快照（后悔药，已计入保留策略） */
  snapshot: {
    fileName: string;
    createdAt: string;
  };
}

/**
 * 从备份列表恢复当前项目（覆盖恢复）：
 * - 覆盖前服务端自动快照当前状态 → 原子替换三文件 + 可选项目文件（包内没有对应文件则删本机文件）
 *   （`sessions/` 是纯本地目录，不写不删）
 * - 错误：404 VALIDATION_ERROR（备份不存在）、409 SCHEMA_VERSION_MISMATCH（备份来自更高版本，
 * 前端阻断提示——message 已按相对版本分流，透传展示）
 */
export function restoreProjectBackup(fileName: string): Promise<RestoreBackupRes> {
  return apiFetch<RestoreBackupRes>("/project/backup/restore", {
    method: "POST",
    body: { fileName },
  });
}

/** POST /api/v1/project/backup/rename 响应（重命名备份，只改名称段，时间戳与 kind 保持） */
export interface RenameBackupRes {
  backup: BackupEntry;
}

/**
 * 重命名备份（设置页列表行内编辑）：name 非空（trim 后）→ 提交 { name }；
 * 空 → 提交 { name: "" }（清除名称段）；错误：404（备份不存在）、400（名称非法，message 透传）
 */
export function renameProjectBackup(fileName: string, name?: string): Promise<RenameBackupRes> {
  const trimmed = name?.trim() ?? ""; // undefined/空白 → 空串（清除名称段）
  return apiFetch<RenameBackupRes>("/project/backup/rename", {
    method: "POST",
    body: { fileName, name: trimmed },
  });
}

/** POST /api/v1/project/rename 响应（重命名当前书籍） */
export interface RenameProjectRes {
  renamed: true;
  path: string; // 新书目录绝对路径（创作根/books/<新名>/）
  name: string; // 新书名
}

/**
 * 重命名当前书籍（原子移动目录 + 更新 project.json name；.backups/ 随目录携带）。
 * 错误：409 PROJECT_ALREADY_EXISTS（目标目录已存在且非自身）、400 VALIDATION_ERROR（创作根自身）、
 * 409 NO_PROJECT_OPEN（未打开项目）
 */
export function renameProject(name: string): Promise<RenameProjectRes> {
  return apiFetch<RenameProjectRes>("/project/rename", { method: "POST", body: { name } });
}

// ============ 设置（S1.4，多 provider；「系统设置」） ============

/** 模型目录条目（GET /settings/llm；来自 pi 的 provider 模型目录） */
export interface LlmModelInfo {
  id: string;
  provider: string;
  displayName: string;
  contextWindow: number;
  maxTokens: number;
  reasoning: boolean;
}

/** 单 provider 条目（GET /settings/llm providers[]——pi provider 目录 + 认证状态） */
export interface SettingsProviderInfo {
  id: string;
  displayName: string;
  authConfigured: boolean;
  authSource?: string;
  models: LlmModelInfo[];
}

/** 思考强度档位（与 shared THINKING_LEVELS 一致；参考 pi ThinkingLevel） */
export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

/** GET /api/v1/settings/llm 响应（凭据明文永不回传；provider/model 空串 = 未配置任何可用模型） */
export interface SettingsLlmConfig {
  provider: string;
  model: string;
  thinkingLevel: ThinkingLevel;
  providers: SettingsProviderInfo[];
}

/** 读取 LLM 配置（pi provider 目录 + 认证状态 + 激活模型） */
export function getSettingsLlm(): Promise<SettingsLlmConfig> {
  return apiFetch<SettingsLlmConfig>("/settings/llm");
}

/** PUT /api/v1/settings/llm 请求体（provider+model 成对激活；api_key.key 空串 = 清除该家凭据） */
export interface UpdateSettingsLlmBody {
  provider?: string;
  model?: string;
  thinking_level?: ThinkingLevel;
  api_key?: { provider: string; key: string };
}

/** PUT /api/v1/settings/llm 响应 */
export interface UpdateSettingsLlmRes {
  saved: true;
}

/** 更新 LLM 配置（写 pi settings / credential store，绝不入项目文件） */
export function updateSettingsLlm(patch: UpdateSettingsLlmBody): Promise<UpdateSettingsLlmRes> {
  return apiFetch<UpdateSettingsLlmRes>("/settings/llm", { method: "PUT", body: patch });
}

// ============ 名称解析（「POST /api/v1/names/resolve」） ============

/** 名称解析结果（label = 类型中文，name = 实体名/节点标题；未命中 = null） */
export interface ResolvedName {
  label: string;
  name: string;
}

export type ResolvedNames = Record<string, ResolvedName | null>;

/** POST /api/v1/names/resolve 响应（names 键集 = 请求 ids 去重后全集，未命中 = null） */
export interface ResolveNamesRes {
  names: ResolvedNames;
}

/** 批量名称解析：把工具参数中的 id 解析为人类可读名称（上限 50，服务端去重） */
export function resolveNames(ids: string[]): Promise<ResolveNamesRes> {
  return apiFetch<ResolveNamesRes>("/names/resolve", { method: "POST", body: { ids } });
}

// ============ 会话（U3；契约 = docs/api/80-api-chat.md「会话列表」，按项目隔离） ============

/** GET /api/v1/chat/sessions 响应（{sessions: ChatSessionSummary[]}，按最后活动倒序、仅当前项目） */
export interface ChatSessionListRes {
  sessions: ChatSessionSummary[];
}

/** 列出当前项目会话（无项目打开时 409 NO_PROJECT_OPEN） */
export function listSessions(): Promise<ChatSessionSummary[]> {
  return apiFetch<ChatSessionListRes>("/chat/sessions").then((res) => res.sessions);
}

/**
 * GET /api/v1/chat/sessions/:id/messages 消息条目（chatMessagesResSchema.messages 元素，
 * ——响应不含 sessionId；shared 未导出该元素类型，本地组合）
 * `thinking` = 思维链预览（全文走 `getSessionThinking` 按需拉取，见 docs/api/80-api-chat.md）；
 * `isError` = tool 消息是否失败
 */
export type { ChatSessionMessage };

/** 会话分支元数据（GET /messages 与 GET /branches 共形；见 docs/api/80-api-chat.md） */
export interface ChatBranchesRes {
  /** 本次投影的叶子（缺省 = 活动分支） */
  leafId: string | null;
  /** 会话文件当前活动叶子（预览时用于判断是否已回到活动分支） */
  activeLeafId: string | null;
  /** 本次投影路径上的分支点（旧 → 新；无旁支 = []） */
  branchPoints: ChatBranchPoint[];
}

/** GET /api/v1/chat/sessions/:id/messages 响应（U5 恢复聊天记录用）
 * `usage` / `contextUsage` 镜像 shared（`chatMessagesResSchema`）：账目与会话累计口径同源；
 * `contextUsage` 是**估算值**（`estimated: true`；服务端用 pi 的估算器现算，见 docs/api/80-api-chat.md），
 * `?leaf=` 预览旧分支时 `contextUsage` 省略（占用是活动上下文指标） */
export interface ChatSessionMessagesRes extends ChatBranchesRes {
  sessionId: string;
  messages: ChatSessionMessage[];
  usage: ChatUsage;
  contextUsage?: ChatContextUsage;
}

/** 获取会话消息历史（缺省 = 活动分支；`leaf` = 只读预览该分支） */
export function getSessionMessages(sessionId: string, leaf?: string): Promise<ChatSessionMessagesRes> {
  const query = leaf === undefined ? "" : `?leaf=${encodeURIComponent(leaf)}`;
  return apiFetch<ChatSessionMessagesRes>(`/chat/sessions/${encodeURIComponent(sessionId)}/messages${query}`);
}

/** 获取会话分支元数据（只读；`leaf` 可选，缺省 = 活动分支） */
export function getSessionBranches(sessionId: string, leaf?: string): Promise<ChatBranchesRes> {
  const query = leaf === undefined ? "" : `?leaf=${encodeURIComponent(leaf)}`;
  return apiFetch<ChatBranchesRes>(`/chat/sessions/${encodeURIComponent(sessionId)}/branches${query}`);
}

/** GET /api/v1/chat/sessions/:id/messages/:messageId/thinking 响应 */
export interface GetSessionThinkingRes {
  thinking: string;
}

/**
 * 按需读取某条 assistant 消息的思维链全文（历史接口只回 240 字预览，避免整包下发大 JSON）。
 * 错误：400 VALIDATION_ERROR（blockIndex 缺失/非法）/ 404 THINKING_NOT_FOUND（越界或非 thinking 块）
 * / 404 SESSION_NOT_FOUND（会话或消息条目不存在）
 */
export function getSessionThinking(
  sessionId: string,
  messageId: string,
  blockIndex: number,
): Promise<GetSessionThinkingRes> {
  return apiFetch<GetSessionThinkingRes>(
    `/chat/sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(messageId)}/thinking?blockIndex=${blockIndex}`,
  );
}

/** DELETE /api/v1/chat/sessions/:id 响应（物理删除，不可恢复） */
export interface DeleteChatSessionRes {
  deleted: true;
}

/**
 * 物理删除会话（无回收站；调用方负责二次确认）。
 * 错误：400 VALIDATION_ERROR（id 形态非法）/ 404 SESSION_NOT_FOUND / 409 SESSION_BUSY（该会话有在途流）
 * —— id 经 encodeURIComponent（含分隔符的异常 id 不被路由层拆段，直达处理器得到明确的 400）
 */
export function deleteChatSession(sessionId: string): Promise<DeleteChatSessionRes> {
  return apiFetch<DeleteChatSessionRes>(`/chat/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
  });
}

// ============ 发送消息（U5；chatSendReqSchema，契约 = docs/api/80-api-chat.md「发送消息」） ============

/**
 * POST /api/v1/chat 请求体（snake_case；message 必填，session_id 不传则创建新会话）。
 * 注意：实际发送由 use-sse 的 fetchSSE 承担（chat store 内联调用 fetchSSE("/api/v1/chat", …)，
 * 返回 SSE 事件流，不走 apiFetch 的 JSON 包裹）——本文件只保留请求体类型，不再提供发送函数。
 * 形状与 shared `chatSendReqSchema`（服务端校验的事实来源）对齐；`context` 直接复用 `FocusContext`。
 */
export interface SendChatMessageBody {
  message: string;
  session_id?: string;
  /** 聚焦 / 练习上下文（跨页「问 AI」注入与练习点评 / 出题触发；形状见 lib/focus.ts） */
  context?: FocusContext;
  /** 编辑重发 / 重新生成（会话分支；契约 = docs/api/80-api-chat.md「POST /api/v1/chat」） */
  branch?: "edit" | "regenerate";
  /** 从旧分支继续（会话分支；与 branch / 一次性 context 互斥） */
  branch_from?: string;
}

// ============ 提案确认/拒绝（S8.2；契约 = docs/api/80-api-chat.md「提案确认」 + shared proposalConfirmResSchema/proposalRejectResSchema） ============

/** POST /api/v1/proposal/:proposalId/confirm 响应（字段同 shared proposalConfirmResSchema） */
export interface ConfirmProposalRes {
  confirmed: true;
 /** 执行结果（如新创建的 entity id） */
  result: unknown;
}

/**
 * 确认提案（一次性消费，确认动作即终态，服务端处理完立即移除）。
 * 错误码语义（ApiError.code 透传）：
 * - 409 PROPOSAL_STALE——确认时快照重校验失败（引用实体/节点已变化或删除）→ 前端提示重新生成提案
 * - 404 PROPOSAL_NOT_FOUND——proposal_id 不存在（已过期清除 / SSE 断开作废）
 * - 409 PROPOSAL_PROJECT_MISMATCH——提案所属项目 ≠ 当前项目（防御性，切换项目时提案已清空）
 */
export function confirmProposal(proposalId: string): Promise<ConfirmProposalRes> {
  return apiFetch<ConfirmProposalRes>(`/proposal/${proposalId}/confirm`, { method: "POST" });
}

/** POST /api/v1/proposal/:proposalId/reject 响应（字段同 shared proposalRejectResSchema） */
export interface RejectProposalRes {
  rejected: true;
}

/** 拒绝提案（错误码语义同 confirm；拒绝同样是不可逆消费动作，跨项目拒绝不消费他项目提案） */
export function rejectProposal(proposalId: string): Promise<RejectProposalRes> {
  return apiFetch<RejectProposalRes>(`/proposal/${proposalId}/reject`, { method: "POST" });
}

// ============ 云端存档（卡 3：账号配置段；推送/拉取端点在卡 4/5） ============
//
// 契约 = docs/api/100-api-cloud.md（卡 2 只实现配置段：status/config/test）。
// 注意：status 当前只有 6 字段（configured/url/username/device/autoPush/projectId）——
// remote/local/state/errorCode 属卡 4/5，类型（shared CloudStatus）即收窄版。

/**
 * GET /api/v1/cloud/status —— 云端与本机同步状态。
 * 已配置且打开了项目时会发起一次云端 PROPFIND；云端检查失败不影响响应成功
 *（`remote: null` + `errorCode`），本地功能不受影响。
 */
export function getCloudStatus(): Promise<CloudStatus> {
  return apiFetch<CloudStatus>("/cloud/status");
}

/**
 * PUT /api/v1/cloud/config —— 写入云端账号配置/设备名/自动推送开关。
 * 语义（服务端）：url/username 空串 = 清空该项；password 缺省或空串 = 不修改
 *（但 url 与 username 皆空 ⇒ password 一并丢弃）；device 空串 = 回缺省 hostname。
 */
export function putCloudConfig(patch: {
  url?: string;
  username?: string;
  password?: string;
  device?: string;
  autoPush?: boolean;
}): Promise<CloudConfigPutResult> {
  return apiFetch<CloudConfigPutResult>("/cloud/config", { method: "PUT", body: patch });
}

/**
 * POST /api/v1/cloud/test —— 连通性 + 读/写权限探测（设置页「测试连接」）。
 * 失败：409 CLOUD_NOT_CONFIGURED / 502 CLOUD_AUTH_FAILED | CLOUD_UNREACHABLE | CLOUD_QUOTA_EXCEEDED
 *（文案为中文可读，直接展示即可）。
 */
export function testCloudConnection(): Promise<CloudTestResult> {
  return apiFetch<CloudTestResult>("/cloud/test", { method: "POST" });
}

/**
 * POST /api/v1/cloud/pull —— 从云端拉取一份备份应用到当前项目（缺省 = 云端 head；卡 5）。
 * 语义：三文件 + 可选项目文件覆盖（包内没有对应文件则删本机文件；`sessions/` 是纯本地目录，不写不删）；
 * 覆盖前自动快照本机当前状态。
 * 失败：409 CLOUD_NOT_CONFIGURED / NO_PROJECT_OPEN / SCHEMA_VERSION_MISMATCH、404 CLOUD_FILE_NOT_FOUND、
 *      400 VALIDATION_ERROR（坏包/文件名非法）、502 三码。
 */
export function pullCloudBackup(options: { fileName?: string } = {}): Promise<CloudPullResult> {
  return apiFetch<CloudPullResult>("/cloud/pull", {
    method: "POST",
    body: { ...(options.fileName !== undefined ? { file_name: options.fileName } : {}) },
  });
}

/**
 * POST /api/v1/cloud/push —— 推送一份本地备份到云端（卡 4）。
 * 缺省推最新一份；`force = true` 时不因冲突中止（先把云端那份下载存进本地 `.backups/` 再覆盖云端）。
 * 失败：409 CLOUD_NOT_CONFIGURED / CLOUD_CONFLICT / NO_PROJECT_OPEN、
 *      400 CLOUD_BACKUP_TOO_LARGE、404（本地备份不存在）、502 三码（文案中文可读，直接展示）。
 */
export function pushCloudBackup(options: { fileName?: string; force?: boolean } = {}): Promise<CloudPushResult> {
  return apiFetch<CloudPushResult>("/cloud/push", {
    method: "POST",
    body: {
      ...(options.fileName !== undefined ? { file_name: options.fileName } : {}),
      ...(options.force !== undefined ? { force: options.force } : {}),
    },
  });
}

/**
 * GET /api/v1/cloud/remote-books —— 列云端工作根下的全部书目录（新机器「从云端恢复」的清单源）。
 * **不要求项目已打开**（与 /status 同款），只要求云盘已配置；工作根不存在 → `books: []`。
 * 失败：409 CLOUD_NOT_CONFIGURED、502 CLOUD_AUTH_FAILED / CLOUD_UNREACHABLE / CLOUD_QUOTA_EXCEEDED。
 */
export function getCloudRemoteBooks(): Promise<CloudRemoteBooksResult> {
  return apiFetch<CloudRemoteBooksResult>("/cloud/remote-books");
}

/**
 * POST /api/v1/cloud/import-book —— 把云端某本书的一份备份导入为本机新书（**不自动打开**）。
 * `dirName` 为 remote-books 列的云端目录名；`fileName` 缺省 = 该目录 head（导入最近一份）。
 * 调用侧 camelCase、请求体映射 snake_case（`dir_name` / `file_name`，同 pull/push 口径）。
 * 失败：409 CLOUD_NOT_CONFIGURED / PROJECT_ALREADY_EXISTS / SCHEMA_VERSION_MISMATCH、
 *      404 CLOUD_FILE_NOT_FOUND（目录或那份不存在）、400 VALIDATION_ERROR（坏包/名字非法）、502 三码。
 */
export function importCloudBook(options: {
  dirName: string;
  fileName?: string;
}): Promise<CloudImportBookResult> {
  return apiFetch<CloudImportBookResult>("/cloud/import-book", {
    method: "POST",
    body: {
      dir_name: options.dirName,
      ...(options.fileName !== undefined ? { file_name: options.fileName } : {}),
    },
  });
}

// ============ 作家文风练习（docs/api/120-api-practice.md，2026-10 改版） ============
// 请求字段 snake_case / 响应顶层 camelCase；全部端点要求当前工作区 `kind = "practice"` **且**
// `project.json` 的 `author_id` 能解析到预置作家——小说工作区 → 400 `KIND_MISMATCH`，
// 未关联作家 → 400 `VALIDATION_ERROR`，无当前工作区 → 409 `NO_PROJECT_OPEN`。
// 作家素材（介绍 / 作品清单 / 风格说明预置文本）**没有端点**：页面直读 shared 常量
// （`AUTHOR_CATALOG` / `resolveAuthor`）；只有风格说明的用户覆盖走本章三个端点。

/**
 * GET /api/v1/practice/samples —— 本工作区全部范文样本（按 `updatedAt` 倒序）。
 * 列表不回范文正文与点评卡（只有 `charCount` / `hasDraft` / `hasFeedback`）。
 * 失败：409 NO_PROJECT_OPEN、400 KIND_MISMATCH、400 VALIDATION_ERROR（未关联预置作家）。
 */
export function getPracticeSamples(): Promise<PracticeSamplesRes> {
  return apiFetch<PracticeSamplesRes>("/practice/samples");
}

/**
 * POST /api/v1/practice/samples —— 新建范文样本（粘贴或导入文本都走这里；导入只是客户端把文件读进输入框）。
 * `work_id` 省略 / null = 「其他」；给了必须在预置作品清单内（否则 400）。
 * 响应 = 样本详情形状（新建时 `draft` 为空串、`feedback` 为 null）。
 * 失败：400 VALIDATION_ERROR（范文 trim 空 / 超上限、片段说明超上限、未知 work_id）、
 *      409 NO_PROJECT_OPEN、400 KIND_MISMATCH。
 */
export function createPracticeSample(body: {
  work_id?: string | null;
  excerpt_label?: string;
  text: string;
}): Promise<PracticeSampleDetail> {
  return apiFetch<PracticeSampleDetail>("/practice/samples", { method: "POST", body });
}

/**
 * GET /api/v1/practice/samples/:id —— 样本详情（**唯一**返回范文全文与点评卡的读端点）。
 * `feedback` **原样透传**（读取侧只防「非对象」：非法 JSON / 数组 / 字符串 / null → null，合法 JSON 对象
 * 一律照原样返回，`{}` 亦然）⇒ 调用方**不得**对它做 schema 校验（可渲染视图见 `lib/practice.ts`）。
 * 失败：404 PRACTICE_NOT_FOUND、409 NO_PROJECT_OPEN、400 KIND_MISMATCH。
 */
export function getPracticeSample(id: string): Promise<PracticeSampleDetail> {
  return apiFetch<PracticeSampleDetail>(`/practice/samples/${id}`);
}

/**
 * PUT /api/v1/practice/samples/:id —— 保存仿写稿（**用户写稿唯一入口**；AI 工具面没有写稿工具）。
 * 整体覆盖 `draft`（空串 = 清空稿件）；返回本次写入后的版本戳 `updatedAt`。
 * 并发口径 = 后写覆盖（不带版本戳——多标签页防覆盖是已登记的延期项）。
 * 失败：400 VALIDATION_ERROR（超 `MAX_PRACTICE_DRAFT_CHARS`）、404 PRACTICE_NOT_FOUND、
 *      409 NO_PROJECT_OPEN、400 KIND_MISMATCH。
 */
export function updatePracticeSampleDraft(id: string, draft: string): Promise<PracticeDraftPutRes> {
  return apiFetch<PracticeDraftPutRes>(`/practice/samples/${id}`, { method: "PUT", body: { draft } });
}

/**
 * GET /api/v1/practice/style-pack —— 作家风格说明的**生效内容** = 用户覆盖 `??` 预置（恒非空）。
 * `customized` = 是否有用户覆盖；`updatedAt` = 覆盖的写入时刻（无覆盖 = null）。
 * 失败：409 NO_PROJECT_OPEN、400 KIND_MISMATCH、400 VALIDATION_ERROR（未关联预置作家）。
 */
export function getPracticeStylePack(): Promise<PracticeStylePack> {
  return apiFetch<PracticeStylePack>("/practice/style-pack");
}

/**
 * PUT /api/v1/practice/style-pack —— 写入用户覆盖（新建或覆盖；trim 非空）。
 * **清空请用 `resetPracticeStylePack`**（空覆盖等于恢复预置，语义上无意义）。
 * 失败：400 VALIDATION_ERROR（trim 空 / 超 `MAX_PRACTICE_STYLE_PACK_CHARS`）、
 *      409 NO_PROJECT_OPEN、400 KIND_MISMATCH。
 */
export function updatePracticeStylePack(content: string): Promise<PracticeStylePack> {
  return apiFetch<PracticeStylePack>("/practice/style-pack", { method: "PUT", body: { content } });
}

/**
 * DELETE /api/v1/practice/style-pack —— 删除用户覆盖 = **恢复预置**（幂等：没有覆盖也 200）。
 * 失败：409 NO_PROJECT_OPEN、400 KIND_MISMATCH、400 VALIDATION_ERROR（未关联预置作家）。
 */
export function resetPracticeStylePack(): Promise<PracticeStylePack> {
  return apiFetch<PracticeStylePack>("/practice/style-pack", { method: "DELETE" });
}

/**
 * GET /api/v1/practice/free —— 本工作区全部自由练习篇（按 `updatedAt` 倒序）。
 * 列表不回稿件与点评卡（只有 `charCount` / `hasDraft` / `hasFeedback`）。
 * 失败：409 NO_PROJECT_OPEN、400 KIND_MISMATCH、400 VALIDATION_ERROR（未关联预置作家）。
 */
export function getPracticePieces(): Promise<PracticePiecesRes> {
  return apiFetch<PracticePiecesRes>("/practice/free");
}

/**
 * POST /api/v1/practice/free —— 新建自由练习篇。`topic_source = "ai"` 时 `topic` 必须省略 / 空串
 * （建「待出题」空题行，题目由 `submit_practice_topic` 工具写入）。
 * 响应 = 详情形状（新建时 `draft` 为空串、`feedback` 为 null）。
 * 失败：400 VALIDATION_ERROR（user 分支题目 trim 空 / 超上限、ai 分支带了题目、写作要求超上限）、
 *      409 NO_PROJECT_OPEN、400 KIND_MISMATCH。
 */
export function createPracticePiece(body: {
  topic_source: PracticeTopicSource;
  topic?: string;
  brief?: string;
}): Promise<PracticePieceDetail> {
  return apiFetch<PracticePieceDetail>("/practice/free", { method: "POST", body });
}

/**
 * GET /api/v1/practice/free/:id —— 自由练习详情（**唯一**返回稿件全文与点评卡的读端点）。
 * `feedback` 透传口径同样本详情（`sample_*` = 风格说明侧特征与引用）。
 * 失败：404 PRACTICE_NOT_FOUND、409 NO_PROJECT_OPEN、400 KIND_MISMATCH。
 */
export function getPracticePiece(id: string): Promise<PracticePieceDetail> {
  return apiFetch<PracticePieceDetail>(`/practice/free/${id}`);
}

/**
 * PUT /api/v1/practice/free/:id —— 保存自由练习稿（与仿写稿同一口径：唯一用户写稿入口、后写覆盖）。
 * 失败：400 VALIDATION_ERROR（超 `MAX_PRACTICE_DRAFT_CHARS`）、404 PRACTICE_NOT_FOUND、
 *      409 NO_PROJECT_OPEN、400 KIND_MISMATCH。
 */
export function updatePracticePieceDraft(id: string, draft: string): Promise<PracticeDraftPutRes> {
  return apiFetch<PracticeDraftPutRes>(`/practice/free/${id}`, { method: "PUT", body: { draft } });
}

/**
 * DELETE /api/v1/practice/samples/:id —— 删除样本（物理删，不回收）。
 * 失败：404 PRACTICE_NOT_FOUND、409 NO_PROJECT_OPEN、400 KIND_MISMATCH。
 */
export function deletePracticeSample(id: string): Promise<{ deleted: true }> {
  return apiFetch<{ deleted: true }>(`/practice/samples/${id}`, { method: "DELETE" });
}

/**
 * DELETE /api/v1/practice/free/:id —— 删除自由练习篇（物理删，不回收）。
 * 失败：404 PRACTICE_NOT_FOUND、409 NO_PROJECT_OPEN、400 KIND_MISMATCH。
 */
export function deletePracticePiece(id: string): Promise<{ deleted: true }> {
  return apiFetch<{ deleted: true }>(`/practice/free/${id}`, { method: "DELETE" });
}

// ============ 本机配置文件（设置 → 高级；docs/api/90-api-settings.md） ============

/** GET/PUT /api/v1/settings/pi/dir：生效目录 + 缺省目录（同形） */
export interface PiConfigDir {
  dir: string;
  defaultDir: string;
}

/** pi 配置目录（缺省 `~/.ai-editor/pi-agent`；改完服务端立即生效） */
export function getPiConfigDir(): Promise<PiConfigDir> {
  return apiFetch<PiConfigDir>("/settings/pi/dir");
}

/** 改 pi 配置目录：绝对路径；有在途对话 → 409 CHAT_BUSY */
export function setPiConfigDir(dir: string): Promise<PiConfigDir> {
  return apiFetch<PiConfigDir>("/settings/pi/dir", { method: "PUT", body: { dir } });
}

/** GET /api/v1/settings/config-file/:name（不存在 → exists=false + 空文本） */
export interface ConfigFileText {
  name: ConfigFileName;
  exists: boolean;
  content: string;
}

/** 读一份本机配置文件（明文：只在本机回环端点回传） */
export function getConfigFile(name: ConfigFileName): Promise<ConfigFileText> {
  return apiFetch<ConfigFileText>(`/settings/config-file/${name}`);
}

// ============ 调试页：内核提示词的覆盖（书级，docs/api/10-api-project.md；契约 20-context.md §1.1） ============

/** 覆盖文件状态：`missing` = 文件不存在（等同全内置）；`invalid` = 已整份忽略并带可读原因 */
export type PromptsFileStatus = "ok" | "missing" | "invalid";

/** GET/PUT /project/prompts 的响应（同形；内置原文只由服务端下发——客户端拿不到 agent 包） */
export interface ProjectPromptsPayload {
  enabled: boolean;
  fileStatus: PromptsFileStatus;
  error?: string;
  maxChars: number;
  /** 本书适用的键（= shared `PROMPT_KEYS_BY_KIND`，顺序即分段控件顺序） */
  keys: PromptKey[];
  builtin: Record<PromptKey, string>;
  prompts: Partial<Record<PromptKey, string>>;
  /** 旧本机覆盖（已退役）里本书适用的键：只读、不生效，供一次性导入草稿；无内容时缺省 */
  legacy?: { prompts: Partial<Record<PromptKey, string>> };
}

/** 读本书提示词的内置原文 + 当前覆盖（需当前项目；没书就没可编辑对象） */
export function getProjectPrompts(): Promise<ProjectPromptsPayload> {
  return apiFetch<ProjectPromptsPayload>("/project/prompts");
}

/** 整份写入本书覆盖（没有的键 = 恢复默认）；服务端写后释放运行时，下一轮对话生效 */
export function saveProjectPrompts(body: {
  enabled: boolean;
  prompts: Partial<Record<PromptKey, string>>;
}): Promise<ProjectPromptsPayload> {
  return apiFetch<ProjectPromptsPayload>("/project/prompts", { method: "PUT", body });
}

/** 整份保存一份本机配置文件（服务端按 pi 读口径校验，失败 400 且不落盘） */
export function saveConfigFile(name: ConfigFileName, content: string): Promise<{ saved: true }> {
  return apiFetch<{ saved: true }>(`/settings/config-file/${name}`, { method: "PUT", body: { content } });
}

// ============ 上下文报告（docs/api/160-api-context.md；调试页只读） ============
// 三个端点都只读、不调 LLM、不落库；报告只给字数与预览，全文按需拉（`getContextText`）。
// 无项目 → 409 NO_PROJECT_OPEN（调用方当空态处理，不是错误），会话未命中 → 404 SESSION_NOT_FOUND。

/** GET /api/v1/context/sessions —— 会话清单（聊天 + 剧情推演两组） */
export function getContextSessions(): Promise<ContextSessionsRes> {
  return apiFetch<ContextSessionsRes>("/context/sessions");
}

/** GET /api/v1/context/sessions/:type/:id —— 会话上下文组成报告 */
export function getContextReport(type: ContextSessionType, id: string): Promise<ContextReport> {
  return apiFetch<ContextReport>(`/context/sessions/${type}/${encodeURIComponent(id)}`);
}

/** GET /api/v1/context/sessions/:type/:id/text —— 按需全文（段 / 工具 / 某轮 / 压缩摘要） */
export function getContextText(
  type: ContextSessionType,
  id: string,
  query: { kind: ContextTextKind; name?: string; key?: string },
): Promise<ContextTextRes> {
  return apiFetch<ContextTextRes>(`/context/sessions/${type}/${encodeURIComponent(id)}/text`, { query });
}

// ============ 剧情推演（docs/api/140-api-deduction.md；仅小说工作区） ============
// 推演没有专用生成端点：生成走 `POST /chat` 的 `context.deduction`（K8 接线）。
// 失败口径统一：409 NO_PROJECT_OPEN、400 KIND_MISMATCH、404 DEDUCTION_SESSION_NOT_FOUND /
// DEDUCTION_DRAFT_NOT_FOUND、400 VALIDATION_ERROR。

/** GET /api/v1/deduction/sessions —— 全部推演（`updatedAt` 降序）；起点已失效的照常列出，破损只在详情里标 */
export function getDeductionSessions(): Promise<DeductionSessionsRes> {
  return apiFetch<DeductionSessionsRes>("/deduction/sessions");
}

/** POST /api/v1/deduction/sessions —— 新建推演（起点创建后不可改；`anchor` 必须显式带 `kind`） */
export function createDeductionSession(body: {
  name: string;
  anchor: DeductionAnchor;
}): Promise<DeductionSessionCreateRes> {
  return apiFetch<DeductionSessionCreateRes>("/deduction/sessions", { method: "POST", body });
}

/** GET /api/v1/deduction/sessions/:id —— **一次返回整棵树**（轮次按 `createdAt` 升序） */
export function getDeductionSession(id: string): Promise<DeductionSessionDetailRes> {
  return apiFetch<DeductionSessionDetailRes>(`/deduction/sessions/${id}`);
}

/** PATCH /api/v1/deduction/sessions/:id —— 改名（空对象 = 幂等）；响应 = 列表项同一形状 */
export function renameDeductionSession(
  id: string,
  name: string,
): Promise<DeductionSessionPatchRes> {
  return apiFetch<DeductionSessionPatchRes>(`/deduction/sessions/${id}`, {
    method: "PATCH",
    body: { name },
  });
}

/** DELETE /api/v1/deduction/sessions/:id —— 物理删（不进回收站，不级联删副大纲） */
export function deleteDeductionSession(id: string): Promise<{ deleted: true }> {
  return apiFetch<{ deleted: true }>(`/deduction/sessions/${id}`, { method: "DELETE" });
}

/** POST /api/v1/deduction/sessions/:id/select —— 选中候选（`round_id` 必须属本推演且为末轮） */
export function selectDeductionCandidate(
  id: string,
  body: { round_id: string; candidate_id: string },
): Promise<DeductionSelectRes> {
  return apiFetch<DeductionSelectRes>(`/deduction/sessions/${id}/select`, {
    method: "POST",
    body,
  });
}

/** GET /api/v1/deduction/drafts —— 全部副大纲（`updatedAt` 降序；列表不回生成章正文，只给章数） */
export function getDeductionDrafts(): Promise<DeductionDraftsRes> {
  return apiFetch<DeductionDraftsRes>("/deduction/drafts");
}

/** POST /api/v1/deduction/drafts —— 把「起点到该候选」的整条路径冻结成一份副大纲（创建即与树脱钩） */
export function createDeductionDraft(body: {
  session_id: string;
  candidate_id: string;
  name: string;
}): Promise<DeductionDraftCreateRes> {
  return apiFetch<DeductionDraftCreateRes>("/deduction/drafts", { method: "POST", body });
}

/** GET /api/v1/deduction/drafts/:id —— 详情 + `inherited`（起点之前的只读上下文；锚点破损不报错，降级为 `broken`） */
export function getDeductionDraft(id: string): Promise<DeductionDraftDetailRes> {
  return apiFetch<DeductionDraftDetailRes>(`/deduction/drafts/${id}`);
}

/**
 * PATCH /api/v1/deduction/drafts/:id —— 改名 / 编辑生成章（部分合并：`chapters` 里缺省的章 = 删除）。
 * 已提升的 draft 服务端拒绝（400 `DEDUCTION_DRAFT_PROMOTED`）。
 */
export function updateDeductionDraft(
  id: string,
  body: DeductionDraftPatchReq,
): Promise<DeductionDraftPatchRes> {
  return apiFetch<DeductionDraftPatchRes>(`/deduction/drafts/${id}`, {
    method: "PATCH",
    body,
  });
}

/** DELETE /api/v1/deduction/drafts/:id —— 物理删（下游 draft 不级联删，它们的锚点转破损） */
export function deleteDeductionDraft(id: string): Promise<{ deleted: true }> {
  return apiFetch<{ deleted: true }>(`/deduction/drafts/${id}`, { method: "DELETE" });
}

/**
 * POST /api/v1/deduction/drafts/:id/promote —— 提升为大纲（空 body；连带落地整条上游链，纯追加）。
 * 已提升再调不是错误：服务端回 `alreadyPromoted: true` + 上次的落地清单（幂等，见 140 文档语义 5）。
 */
export function promoteDeductionDraft(id: string): Promise<DeductionPromoteRes> {
  return apiFetch<DeductionPromoteRes>(`/deduction/drafts/${id}/promote`, {
    method: "POST",
    body: {},
  });
}

/**
 * GET /api/v1/search —— 命令面板的「正文 + 创作要素」两组（结构组走本地 `matchOutlineNodes`，不发请求）。
 * 只读、可重放；`signal` 由调用点按输入变化中止上一次。契约 = `docs/api/170-api-search.md`。
 */
export function searchAll(query: string, limit: number, signal?: AbortSignal): Promise<SearchRes> {
  return apiFetch<SearchRes>("/search", { query: { q: query, limit }, signal });
}
