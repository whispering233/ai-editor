import { type AnnotationKind, type AnnotationStatus, type BackupEntry, type ChatSessionMessage, type CloudConfigPutResult, type CloudImportBookResult, type CloudPullResult, type CloudPushResult, type CloudRemoteBooksResult, type CloudStatus, type CloudTestResult, type CharacterMentionsRes, type ChatBranchPoint, type ChatContextUsage, type ChatSessionSummary, type ChatUsage, type ComputeStateResult, type DeductionAnchor, type DeductionDraftCreateRes, type DeductionDraftDetailRes, type DeductionDraftPatchReq, type DeductionDraftPatchRes, type DeductionDraftsRes, type DeductionPromoteRes, type DeductionSelectRes, type DeductionSessionCreateRes, type DeductionSessionDetailRes, type DeductionSessionPatchRes, type DeductionSessionsRes, type DeltaChange, type DeltaRecord, type DiagnosticsHealthRes, type EntityDirectoryItem, type EntitySummary, type ErrorCode, type NovelTxtLayout, type OutlineTree, type PracticeDraftPutRes, type PracticePieceDetail, type PracticePiecesRes, type PracticeSampleDetail, type PracticeSamplesRes, type PracticeStylePack, type PracticeTopicSource, type ProjectAgents, type ProjectConfig, type ProjectDeleteRes, type ProjectImportRes, type ProjectLanguage, type ProjectListRes, type SearchRes, type TextAnalysisReq, type TextAnalysisRes, type TrashClearRes, type WorkspaceKind, type WritingStatsRes, type ContextReport, type ContextSessionsRes, type ContextSessionType, type ContextTextKind, type ContextTextRes, type EntityType, type HookStatus, type PromptKey, API_BASE_PATH } from "@whispering233/ai-editor-shared";
import { beginRead, endRead } from "./inflight";
import type { ConfigFileName } from "@whispering233/ai-editor-shared/schemas";
import type { FocusContext } from "./focus";

const API_BASE = API_BASE_PATH;

export const CLIENT_NETWORK_ERROR = "CLIENT_NETWORK_ERROR" as const;

export type ServerBranchErrorCode = "CLOUD_NOT_CONFIGURED" | "CLOUD_CONFLICT" | "CLOUD_BACKUP_TOO_LARGE";

export type ClientErrorCode = typeof CLIENT_NETWORK_ERROR | ServerBranchErrorCode;

export class ApiError extends Error {
  readonly code: ErrorCode | ClientErrorCode;
  constructor(code: ErrorCode | ClientErrorCode, message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}

export type ApiQuery = Record<string, string | number | boolean | undefined | null>;

export interface ApiFetchOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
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

function isRawBody(body: unknown): body is FormData | undefined {
  return body === undefined || body instanceof FormData;
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  if ((options.method ?? "GET") !== "GET") return apiFetchInner<T>(path, options);
  beginRead();
  try {
    return await apiFetchInner<T>(path, options);
  } finally {
    endRead();
  }
}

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
    throw new ApiError(CLIENT_NETWORK_ERROR, err instanceof Error ? err.message : "网络请求失败");
  }

  const json: unknown = await res.json().catch(() => null);
  if (isSuccessEnvelope(json)) return json.data as T;
  if (isErrorEnvelope(json)) throw new ApiError(json.error.code, json.error.message);
  throw new ApiError(CLIENT_NETWORK_ERROR, `非预期响应（HTTP ${res.status}）`);
}

export const getProjectConfig = (): Promise<ProjectConfig> => apiFetch<ProjectConfig>("/project/config");

export interface UpdateProjectConfigBody {
  name?: string;
  language?: ProjectLanguage;
  current_position?: string | null;
  backup_frequency_minutes?: number | null;
  deduction_nodes?: string[];
  premise?: string;
  story_concept?: string;
  logline?: string;
}

export interface UpdateProjectConfigRes {
  updated: true;
}

export const updateProjectConfig = (patch: UpdateProjectConfigBody): Promise<UpdateProjectConfigRes> => apiFetch<UpdateProjectConfigRes>("/project/config", { method: "PUT", body: patch });

export type ProjectAgentsRes = ProjectAgents;

export const getProjectAgents = (): Promise<ProjectAgentsRes> => apiFetch<ProjectAgentsRes>("/project/agents");

export interface SaveProjectAgentsRes {
  saved: true;
  updatedAt: string;
}

export const saveProjectAgents = (content: string): Promise<SaveProjectAgentsRes> => apiFetch<SaveProjectAgentsRes>("/project/agents", { method: "PUT", body: { content } });

export const getOutline = (options: { withMetadata?: boolean } = {}): Promise<OutlineTree> => apiFetch<OutlineTree>("/outline", {
    query: options.withMetadata === true ? { with_metadata: "true" } : {},
  });

export type OutlineNodeType = "volume" | "chapter" | "scene";

export interface CreateOutlineBody {
  type: OutlineNodeType;
  title: string;
  parent_id: string;
  summary?: string;
}

export interface CreateOutlineRes {
  id: string;
  type: string;
  title: string;
  parentId: string | null;
  updatedAt: string;
}

export const createOutlineNode = (body: CreateOutlineBody): Promise<CreateOutlineRes> => apiFetch<CreateOutlineRes>("/outline", { method: "POST", body });

export interface UpdateOutlineBody {
  title?: string;
  summary?: string;
  data?: Record<string, unknown>;
}

export const updateOutlineNode = (nodeId: string, patch: UpdateOutlineBody): Promise<{ updated: true }> => apiFetch<{ updated: true }>(`/outline/${nodeId}`, { method: "PUT", body: patch });

export interface MoveOutlineBody {
  parent_id: string;
  order: number;
}

export interface MoveOutlineRes {
  moved: true;
  previousParentId: string;
  newParentId: string;
}

export const moveOutlineNode = (nodeId: string, body: MoveOutlineBody): Promise<MoveOutlineRes> => apiFetch<MoveOutlineRes>(`/outline/${nodeId}/move`, { method: "PUT", body });

export interface DeleteOutlineRes {
  deleted: true;
  cascaded: {
    children: number;
    relations: number;
    deltas: number;
  };
}

export const deleteOutlineNode = (nodeId: string): Promise<DeleteOutlineRes> => apiFetch<DeleteOutlineRes>(`/outline/${nodeId}`, { method: "DELETE" });

export interface ManuscriptRes {
  chapterNodeId: string;
  content: string;
  updatedAt: string | null;
  charCount: number;
}

export const getManuscript = (chapterNodeId: string): Promise<ManuscriptRes> => apiFetch<ManuscriptRes>(`/manuscript/${chapterNodeId}`);

export interface ManuscriptTextRes {
  chapterNodeId: string;
  text: string;
  charCount: number;
}

export const getManuscriptText = (chapterNodeId: string, signal?: AbortSignal): Promise<ManuscriptTextRes> => apiFetch<ManuscriptTextRes>(`/manuscript/${chapterNodeId}/text`, { signal });

export interface ExpectedHookItem {
  id: string;
  name: string;
  status: HookStatus;
}

export interface ExpectedHooksRes {
  items: ExpectedHookItem[];
}

export const getExpectedHooks = (nodeId: string): Promise<ExpectedHooksRes> => apiFetch<ExpectedHooksRes>("/hook/expected", { query: { node_id: nodeId } });

export interface WrittenUnresolvedHookItem {
  id: string;
  name: string;
  status: HookStatus;
  expectedResolveNodeId: string;
  expectedResolveChapterNumber: number;
  expectedResolveChapterTitle: string;
}

export interface WrittenUnresolvedHooksRes {
  items: WrittenUnresolvedHookItem[];
}

export const getWrittenUnresolvedHooks = (): Promise<WrittenUnresolvedHooksRes> => apiFetch<WrittenUnresolvedHooksRes>("/hook/written-unresolved");

export const getWritingStats = (): Promise<WritingStatsRes> => apiFetch<WritingStatsRes>("/writing-stats");

export const getDiagnosticsHealth = (): Promise<DiagnosticsHealthRes> => apiFetch<DiagnosticsHealthRes>("/diagnostics/health");

export const getTextAnalysis = (body?: TextAnalysisReq): Promise<TextAnalysisRes> => apiFetch<TextAnalysisRes>("/analysis/text", { method: "POST", body });

export interface SaveManuscriptRes {
  updated: true;
  updatedAt: string;
  charCount: number;
}

export const saveManuscript = (chapterNodeId: string, body: { content: string; baseUpdatedAt?: string; forceSnapshot?: boolean }): Promise<SaveManuscriptRes> => apiFetch<SaveManuscriptRes>(`/manuscript/${chapterNodeId}`, {
    method: "PUT",
    body: {
      content: body.content,
      ...(body.baseUpdatedAt !== undefined ? { base_updated_at: body.baseUpdatedAt } : {}),
      ...(body.forceSnapshot === true ? { force_snapshot: true } : {}),
    },
  });

export interface ChapterSnapshotSummary {
  seq: number;
  createdAt: string;
  charCount: number;
}

export interface ChapterSnapshotsRes {
  snapshots: ChapterSnapshotSummary[];
}

export const listChapterSnapshots = (chapterNodeId: string): Promise<ChapterSnapshotsRes> => apiFetch<ChapterSnapshotsRes>(`/manuscript/${chapterNodeId}/snapshots`);

export interface ChapterSnapshotDetail extends ChapterSnapshotSummary {
  content: string;
}

export const getChapterSnapshot = (chapterNodeId: string, seq: number): Promise<ChapterSnapshotDetail> => apiFetch<ChapterSnapshotDetail>(`/manuscript/${chapterNodeId}/snapshots/${seq}`);

export const restoreChapterSnapshot = (chapterNodeId: string, snapshotId: number): Promise<SaveManuscriptRes> => apiFetch<SaveManuscriptRes>(`/manuscript/${chapterNodeId}/restore`, {
    method: "POST",
    body: { snapshot_id: snapshotId },
  });

export interface AnnotationItem {
  id: string;
  chapterId: string;
  quote: string;
  body: string;
  author: "ai";
  status: AnnotationStatus;
  kind: AnnotationKind;
  createdAt: string;
  updatedAt: string;
}

export interface AnnotationListRes {
  items: AnnotationItem[];
  counts: Record<AnnotationStatus, number>;
}

export const listAnnotations = (chapterId: string): Promise<AnnotationListRes> => apiFetch<AnnotationListRes>(`/annotation?chapter_id=${encodeURIComponent(chapterId)}`);

export const patchAnnotation = (id: string, status: AnnotationStatus): Promise<{
  id: string;
  status: AnnotationStatus;
  updatedAt: string;
}> => apiFetch(`/annotation/${id}`, { method: "PATCH", body: { status } });

export interface TrashEntity {
  id: string;
  type: EntityType;
  name: string;
  deletedAt: string;
}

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

export const getTrashList = (): Promise<TrashListRes> => apiFetch<TrashListRes>("/trash");

export interface RestoreTrashEntityRes {
  restored: true;
  restoredRelations: number;
  restoredDeltas: number;
}

export const restoreTrashEntity = (type: EntityType, id: string): Promise<RestoreTrashEntityRes> => apiFetch<RestoreTrashEntityRes>(`/trash/entity/${type}/${id}/restore`, { method: "POST" });

export const purgeTrashEntity = (type: EntityType, id: string): Promise<PurgeOutlineRes> => apiFetch<PurgeOutlineRes>(`/trash/entity/${type}/${id}`, { method: "DELETE" });

export interface RestoreOutlineRes {
  restored: true;
  restoredChildren: number;
  restoredRelations: number;
  restoredDeltas: number;
}

export const restoreOutlineNode = (nodeId: string): Promise<RestoreOutlineRes> => apiFetch<RestoreOutlineRes>(`/trash/outline/${nodeId}/restore`, { method: "POST" });

export interface PurgeOutlineRes {
  purged: true;
}

export const purgeOutlineNode = (nodeId: string): Promise<PurgeOutlineRes> => apiFetch<PurgeOutlineRes>(`/trash/outline/${nodeId}`, { method: "DELETE" });

export const clearTrash = (): Promise<TrashClearRes> => apiFetch<TrashClearRes>("/trash/clear", { method: "POST" });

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

export interface EntityListRes {
  items: EntitySummary[];
  total: number;
  offset: number;
  limit: number;
}

export const listEntities = (type: EntityType, query: ListEntitiesQuery = {}): Promise<EntityListRes> => apiFetch<EntityListRes>(`/entity/${type}`, { query: query as ApiQuery });

export interface EntityDirectoryRes {
  items: EntityDirectoryItem[];
}

export const getEntityDirectory = (): Promise<EntityDirectoryRes> => apiFetch<EntityDirectoryRes>("/entity/directory");

export interface EntityDetailRes {
  id: string;
  type: EntityType;
  name: string;
  data: Record<string, unknown>;
  relations: RelationSummaryItem[];
  deltaCount: number;
  createdAt: string;
  updatedAt: string;
}

export const getEntityDetail = (type: EntityType, id: string): Promise<EntityDetailRes> => apiFetch<EntityDetailRes>(`/entity/${type}/${id}`);

export interface CharacterMentionsQuery {
  offset?: number;
  limit?: number;
}

export const listCharacterMentions = (id: string, query: CharacterMentionsQuery = {}): Promise<CharacterMentionsRes> => apiFetch<CharacterMentionsRes>(`/entity/character/${id}/mentions`, {
    query: query as ApiQuery,
  });

export interface CreateEntityBody {
  name: string;
  data?: Record<string, unknown>;
}

export interface CreateEntityRes {
  id: string;
  type: EntityType;
  name: string;
  data: Record<string, unknown>;
  createdAt: string;
}

export const createEntity = (type: EntityType, body: CreateEntityBody): Promise<CreateEntityRes> => apiFetch<CreateEntityRes>(`/entity/${type}`, { method: "POST", body });

export interface UpdateEntityBody {
  name?: string;
  data?: Record<string, unknown>;
}

export const updateEntity = (type: EntityType, id: string, patch: UpdateEntityBody): Promise<{ id: string; updated: true }> => apiFetch<{ id: string; updated: true }>(`/entity/${type}/${id}`, {
    method: "PUT",
    body: patch,
  });

export interface MoveSettingBody {
  parentId: string | null;
  order?: number;
}

export const moveSetting = (id: string, body: MoveSettingBody): Promise<{ moved: true }> => apiFetch<{ moved: true }>(`/entity/setting/${id}/move`, {
    method: "PUT",
    body: { parent_id: body.parentId, ...(body.order !== undefined ? { order: body.order } : {}) },
  });

export interface DeleteEntityRes {
  deleted: true;
  cascaded: {
    relations: number;
    deltas: number;
  };
}

export const deleteEntity = (type: EntityType, id: string): Promise<DeleteEntityRes> => apiFetch<DeleteEntityRes>(`/entity/${type}/${id}`, { method: "DELETE" });

export interface MoveEventBody {
  order: number;
}

export interface MoveEventRes {
  moved: true;
}

export const moveEntityEvent = (id: string, body: MoveEventBody): Promise<MoveEventRes> => apiFetch<MoveEventRes>(`/entity/event/${id}/move`, { method: "PUT", body });

export const moveEntityTimepoint = (id: string, body: MoveEventBody): Promise<MoveEventRes> => apiFetch<MoveEventRes>(`/entity/timepoint/${id}/move`, { method: "PUT", body });

export interface MoveEventToBody {
  timepoint_id: string | null;
  order: number;
}

export const moveEntityEventTo = (id: string, body: MoveEventToBody): Promise<MoveEventRes> => apiFetch<MoveEventRes>(`/entity/event/${id}/move_to`, { method: "POST", body });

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

export interface ListRelationsQuery {
  source_type?: string;
  source_id?: string;
  target_type?: string;
  target_id?: string;
  relation_type?: string;
  depth: 1 | 2 | 3;
}

export interface ListRelationsRes {
  relations: RelationSummaryItem[];
  paths?: Array<{
    nodes: Array<{ type: string; id: string; name: string }>;
    edges: Array<{ from: string; to: string; relationType: string }>;
  }>;
}

export const listRelations = (query: ListRelationsQuery): Promise<ListRelationsRes> => apiFetch<ListRelationsRes>("/relation", {
    query: {
      source_type: query.source_type,
      source_id: query.source_id,
      target_type: query.target_type,
      target_id: query.target_id,
      relation_type: query.relation_type,
      depth: query.depth,
    },
  });

export interface CreateRelationBody {
  source_type: string;
  source_id: string;
  target_type: string;
  target_id: string;
  relation_type: string;
  metadata?: Record<string, unknown>;
}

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

export const createRelation = (body: CreateRelationBody): Promise<CreateRelationRes> => apiFetch<CreateRelationRes>("/relation", { method: "POST", body });

export const deleteRelation = (id: string): Promise<{ deleted: true }> => apiFetch<{ deleted: true }>(`/relation/${id}`, { method: "DELETE" });

export interface UpdateRelationMetaRes {
  updated: true;
}

export const updateRelationMeta = (id: string, metadata: Record<string, unknown>): Promise<UpdateRelationMetaRes> => apiFetch<UpdateRelationMetaRes>(`/relation/${id}`, { method: "PUT", body: { metadata } });

export interface DeltaByNodeRes {
  nodeId: string;
  deltas: DeltaRecord[];
}

export const getDeltasByNode = (nodeId: string): Promise<DeltaByNodeRes> => apiFetch<DeltaByNodeRes>(`/delta/node/${nodeId}`);

export interface ComputeDeltaBody {
  target_type: string;
  target_id: string;
  at_node_id: string;
}

export const computeDeltaState = (body: ComputeDeltaBody): Promise<ComputeStateResult> => apiFetch<ComputeStateResult>("/delta/compute", { method: "POST", body });

export interface CreateDeltaBody {
  node_id: string;
  target_type: string;
  target_id: string;
  changes: DeltaChange[];
  description: string;
}

export interface CreateDeltaRes {
  id: string;
  applied: DeltaRecord;
}

export const createDelta = (body: CreateDeltaBody): Promise<CreateDeltaRes> => apiFetch<CreateDeltaRes>("/delta", { method: "POST", body });

export type ProjectList = ProjectListRes;

export const listProjects = (): Promise<ProjectList> => apiFetch<ProjectList>("/project/list");

export interface CreateProjectBody {
  path: string;
  config?: {
    name?: string;
    language?: ProjectLanguage;
    kind?: WorkspaceKind;
    author_id?: string;
  };
}

export interface CreateProjectRes {
  id: string;
  path: string;
  created: true;
}

export const createProject = (path: string, config?: CreateProjectBody["config"]): Promise<CreateProjectRes> => apiFetch<CreateProjectRes>("/project/create", {
    method: "POST",
    body: { path, ...(config !== undefined ? { config } : {}) },
  });

export interface OpenProjectRes {
  id: string;
  name: string;
  language: ProjectLanguage;
  config: ProjectConfig;
  rebuilt?: boolean;
  migrated?: boolean;
  fromVersion?: number;
}

export const openProject = (path: string): Promise<OpenProjectRes> => apiFetch<OpenProjectRes>("/project/open", { method: "POST", body: { path } });

export interface CloseProjectRes {
  saved: true;
}

export const closeProject = (): Promise<CloseProjectRes> => apiFetch<CloseProjectRes>("/project/close", { method: "POST" });

export const deleteProject = (body: {
  path: string;
  force?: boolean;
  delete_remote?: boolean;
}): Promise<ProjectDeleteRes> => apiFetch<ProjectDeleteRes>("/project/delete", {
    method: "POST",
    body: {
      path: body.path,
      ...(body.force !== undefined ? { force: body.force } : {}),
      ...(body.delete_remote !== undefined ? { delete_remote: body.delete_remote } : {}),
    },
  });

export function parseContentDispositionFilename(
  header: string | null,
  fallback = "project.zip",
): string {
  if (header !== null) {
    const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
    if (star) {
      let decoded: string | undefined;
      try {
        decoded = decodeURIComponent(star[1]);
      } catch {
        decoded = undefined;
      }
      if (decoded !== undefined) return decoded;
    }
    const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header);
    if (plain) return plain[1];
  }
  return fallback;
}

export interface ExportDownloadRes {
  blob: Blob;
  filename: string;
}

const ARCHIVE_CONTENT_TYPE = /zip|octet-stream/i;
const PLAIN_TEXT_CONTENT_TYPE = /^text\/plain\b/i;
const DOCX_CONTENT_TYPE = /^application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document\b/i;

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
  throw new ApiError(CLIENT_NETWORK_ERROR, `非预期响应（HTTP ${res.status}）`);
}

export const exportProjectZip = (): Promise<ExportDownloadRes> => fetchDownload("/project/export", {
    accept: ARCHIVE_CONTENT_TYPE,
    filenameFallback: "project.zip",
  });

export interface NovelExportRange {
  fromChapterId?: string;
  toChapterId?: string;
}

export function novelRangeQuery(range: NovelExportRange | undefined): string {
  if (range === undefined) return "";
  const parts: string[] = [];
  if (range.fromChapterId !== undefined) parts.push(`from_chapter_id=${encodeURIComponent(range.fromChapterId)}`);
  if (range.toChapterId !== undefined) parts.push(`to_chapter_id=${encodeURIComponent(range.toChapterId)}`);
  return parts.length === 0 ? "" : `?${parts.join("&")}`;
}

export const exportNovelZip = (range?: NovelExportRange): Promise<ExportDownloadRes> => fetchDownload(`/project/export-novel${novelRangeQuery(range)}`, {
    accept: ARCHIVE_CONTENT_TYPE,
    filenameFallback: "project.zip",
  });

export function exportNovelTxt(layout: NovelTxtLayout, range?: NovelExportRange): Promise<ExportDownloadRes> {
  const extra = novelRangeQuery(range);
  const query = extra === "" ? `?layout=${encodeURIComponent(layout)}` : `${extra}&layout=${encodeURIComponent(layout)}`;
  return fetchDownload(`/project/export-novel-txt${query}`, {
    accept: PLAIN_TEXT_CONTENT_TYPE,
    filenameFallback: "book.txt",
  });
}

export const exportNovelEpubZip = (range?: NovelExportRange): Promise<ExportDownloadRes> => fetchDownload(`/project/export-novel-epub${novelRangeQuery(range)}`, {
    accept: ARCHIVE_CONTENT_TYPE,
    filenameFallback: "book.epub",
  });

export const exportNovelDocx = (range?: NovelExportRange): Promise<ExportDownloadRes> => fetchDownload(`/project/export-novel-docx${novelRangeQuery(range)}`, {
    accept: DOCX_CONTENT_TYPE,
    filenameFallback: "book.docx",
  });

export type ImportProjectRes = ProjectImportRes;

export async function importProjectZip(file: File, name: string): Promise<ImportProjectRes> {
  const form = new FormData();
  form.append("file", file, "backup.zip");
  form.append("name", name);
  return apiFetch<ImportProjectRes>("/project/import", { method: "POST", body: form });
}

export type { BackupEntry };

export interface BackupsListRes {
  backups: BackupEntry[];
}

export const getProjectBackups = (): Promise<BackupsListRes> => apiFetch<BackupsListRes>("/project/backups");

export interface CreateBackupRes {
  backup: BackupEntry;
}

export const createProjectBackup = (name?: string): Promise<CreateBackupRes> => apiFetch<CreateBackupRes>("/project/backup", {
    method: "POST",
    ...(name !== undefined ? { body: { name } } : {}),
  });

export interface RestoreBackupRes {
  restored: true;
  snapshot: {
    fileName: string;
    createdAt: string;
  };
}

export const restoreProjectBackup = (fileName: string): Promise<RestoreBackupRes> => apiFetch<RestoreBackupRes>("/project/backup/restore", {
    method: "POST",
    body: { fileName },
  });

export interface RenameBackupRes {
  backup: BackupEntry;
}

export function renameProjectBackup(fileName: string, name?: string): Promise<RenameBackupRes> {
  const trimmed = name?.trim() ?? "";
  return apiFetch<RenameBackupRes>("/project/backup/rename", {
    method: "POST",
    body: { fileName, name: trimmed },
  });
}

export interface RenameProjectRes {
  renamed: true;
  path: string;
  name: string;
}

export const renameProject = (name: string): Promise<RenameProjectRes> => apiFetch<RenameProjectRes>("/project/rename", { method: "POST", body: { name } });

export interface LlmModelInfo {
  id: string;
  provider: string;
  displayName: string;
  contextWindow: number;
  maxTokens: number;
  reasoning: boolean;
}

export interface SettingsProviderInfo {
  id: string;
  displayName: string;
  authConfigured: boolean;
  authSource?: string;
  models: LlmModelInfo[];
}

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export interface SettingsLlmConfig {
  provider: string;
  model: string;
  thinkingLevel: ThinkingLevel;
  providers: SettingsProviderInfo[];
}

export const getSettingsLlm = (): Promise<SettingsLlmConfig> => apiFetch<SettingsLlmConfig>("/settings/llm");

export interface UpdateSettingsLlmBody {
  provider?: string;
  model?: string;
  thinking_level?: ThinkingLevel;
  api_key?: { provider: string; key: string };
}

export interface UpdateSettingsLlmRes {
  saved: true;
}

export const updateSettingsLlm = (patch: UpdateSettingsLlmBody): Promise<UpdateSettingsLlmRes> => apiFetch<UpdateSettingsLlmRes>("/settings/llm", { method: "PUT", body: patch });

export interface ResolvedName {
  label: string;
  name: string;
}

export type ResolvedNames = Record<string, ResolvedName | null>;

export interface ResolveNamesRes {
  names: ResolvedNames;
}

export const resolveNames = (ids: string[]): Promise<ResolveNamesRes> => apiFetch<ResolveNamesRes>("/names/resolve", { method: "POST", body: { ids } });

export interface ChatSessionListRes {
  sessions: ChatSessionSummary[];
}

export const listSessions = (): Promise<ChatSessionSummary[]> => apiFetch<ChatSessionListRes>("/chat/sessions").then((res) => res.sessions);

export type { ChatSessionMessage };

export interface ChatBranchesRes {
  leafId: string | null;
  activeLeafId: string | null;
  branchPoints: ChatBranchPoint[];
}

export interface ChatSessionMessagesRes extends ChatBranchesRes {
  sessionId: string;
  messages: ChatSessionMessage[];
  usage: ChatUsage;
  contextUsage?: ChatContextUsage;
}

export function getSessionMessages(sessionId: string, leaf?: string): Promise<ChatSessionMessagesRes> {
  const query = leaf === undefined ? "" : `?leaf=${encodeURIComponent(leaf)}`;
  return apiFetch<ChatSessionMessagesRes>(`/chat/sessions/${encodeURIComponent(sessionId)}/messages${query}`);
}

export function getSessionBranches(sessionId: string, leaf?: string): Promise<ChatBranchesRes> {
  const query = leaf === undefined ? "" : `?leaf=${encodeURIComponent(leaf)}`;
  return apiFetch<ChatBranchesRes>(`/chat/sessions/${encodeURIComponent(sessionId)}/branches${query}`);
}

export interface GetSessionThinkingRes {
  thinking: string;
}

export const getSessionThinking = (sessionId: string, messageId: string, blockIndex: number): Promise<GetSessionThinkingRes> => apiFetch<GetSessionThinkingRes>(
    `/chat/sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(messageId)}/thinking?blockIndex=${blockIndex}`,
  );

export interface DeleteChatSessionRes {
  deleted: true;
}

export const deleteChatSession = (sessionId: string): Promise<DeleteChatSessionRes> => apiFetch<DeleteChatSessionRes>(`/chat/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
  });

export interface SendChatMessageBody {
  message: string;
  session_id?: string;
  context?: FocusContext;
  branch?: "edit" | "regenerate";
  branch_from?: string;
}

export interface ConfirmProposalRes {
  confirmed: true;
  result: unknown;
}

export const confirmProposal = (proposalId: string): Promise<ConfirmProposalRes> => apiFetch<ConfirmProposalRes>(`/proposal/${proposalId}/confirm`, { method: "POST" });

export interface RejectProposalRes {
  rejected: true;
}

export const rejectProposal = (proposalId: string): Promise<RejectProposalRes> => apiFetch<RejectProposalRes>(`/proposal/${proposalId}/reject`, { method: "POST" });

export const getCloudStatus = (): Promise<CloudStatus> => apiFetch<CloudStatus>("/cloud/status");

export const putCloudConfig = (patch: {
  url?: string;
  username?: string;
  password?: string;
  device?: string;
  autoPush?: boolean;
}): Promise<CloudConfigPutResult> => apiFetch<CloudConfigPutResult>("/cloud/config", { method: "PUT", body: patch });

export const testCloudConnection = (): Promise<CloudTestResult> => apiFetch<CloudTestResult>("/cloud/test", { method: "POST" });

export const pullCloudBackup = (options: { fileName?: string } = {}): Promise<CloudPullResult> => apiFetch<CloudPullResult>("/cloud/pull", {
    method: "POST",
    body: { ...(options.fileName !== undefined ? { file_name: options.fileName } : {}) },
  });

export const pushCloudBackup = (options: { fileName?: string; force?: boolean } = {}): Promise<CloudPushResult> => apiFetch<CloudPushResult>("/cloud/push", {
    method: "POST",
    body: {
      ...(options.fileName !== undefined ? { file_name: options.fileName } : {}),
      ...(options.force !== undefined ? { force: options.force } : {}),
    },
  });

export const getCloudRemoteBooks = (): Promise<CloudRemoteBooksResult> => apiFetch<CloudRemoteBooksResult>("/cloud/remote-books");

export const importCloudBook = (options: {
  dirName: string;
  fileName?: string;
}): Promise<CloudImportBookResult> => apiFetch<CloudImportBookResult>("/cloud/import-book", {
    method: "POST",
    body: {
      dir_name: options.dirName,
      ...(options.fileName !== undefined ? { file_name: options.fileName } : {}),
    },
  });

export const getPracticeSamples = (): Promise<PracticeSamplesRes> => apiFetch<PracticeSamplesRes>("/practice/samples");

export const createPracticeSample = (body: {
  work_id?: string | null;
  excerpt_label?: string;
  text: string;
}): Promise<PracticeSampleDetail> => apiFetch<PracticeSampleDetail>("/practice/samples", { method: "POST", body });

export const getPracticeSample = (id: string): Promise<PracticeSampleDetail> => apiFetch<PracticeSampleDetail>(`/practice/samples/${id}`);

export const updatePracticeSampleDraft = (id: string, draft: string): Promise<PracticeDraftPutRes> => apiFetch<PracticeDraftPutRes>(`/practice/samples/${id}`, { method: "PUT", body: { draft } });

export const getPracticeStylePack = (): Promise<PracticeStylePack> => apiFetch<PracticeStylePack>("/practice/style-pack");

export const updatePracticeStylePack = (content: string): Promise<PracticeStylePack> => apiFetch<PracticeStylePack>("/practice/style-pack", { method: "PUT", body: { content } });

export const resetPracticeStylePack = (): Promise<PracticeStylePack> => apiFetch<PracticeStylePack>("/practice/style-pack", { method: "DELETE" });

export const getPracticePieces = (): Promise<PracticePiecesRes> => apiFetch<PracticePiecesRes>("/practice/free");

export const createPracticePiece = (body: {
  topic_source: PracticeTopicSource;
  topic?: string;
  brief?: string;
}): Promise<PracticePieceDetail> => apiFetch<PracticePieceDetail>("/practice/free", { method: "POST", body });

export const getPracticePiece = (id: string): Promise<PracticePieceDetail> => apiFetch<PracticePieceDetail>(`/practice/free/${id}`);

export const updatePracticePieceDraft = (id: string, draft: string): Promise<PracticeDraftPutRes> => apiFetch<PracticeDraftPutRes>(`/practice/free/${id}`, { method: "PUT", body: { draft } });

export const deletePracticeSample = (id: string): Promise<{ deleted: true }> => apiFetch<{ deleted: true }>(`/practice/samples/${id}`, { method: "DELETE" });

export const deletePracticePiece = (id: string): Promise<{ deleted: true }> => apiFetch<{ deleted: true }>(`/practice/free/${id}`, { method: "DELETE" });

export interface PiConfigDir {
  dir: string;
  defaultDir: string;
}

export const getPiConfigDir = (): Promise<PiConfigDir> => apiFetch<PiConfigDir>("/settings/pi/dir");

export const setPiConfigDir = (dir: string): Promise<PiConfigDir> => apiFetch<PiConfigDir>("/settings/pi/dir", { method: "PUT", body: { dir } });

export interface ConfigFileText {
  name: ConfigFileName;
  exists: boolean;
  content: string;
}

export const getConfigFile = (name: ConfigFileName): Promise<ConfigFileText> => apiFetch<ConfigFileText>(`/settings/config-file/${name}`);

export type PromptsFileStatus = "ok" | "missing" | "invalid";

export interface ProjectPromptsPayload {
  enabled: boolean;
  fileStatus: PromptsFileStatus;
  error?: string;
  maxChars: number;
  keys: PromptKey[];
  builtin: Record<PromptKey, string>;
  prompts: Partial<Record<PromptKey, string>>;
  legacy?: { prompts: Partial<Record<PromptKey, string>> };
}

export const getProjectPrompts = (): Promise<ProjectPromptsPayload> => apiFetch<ProjectPromptsPayload>("/project/prompts");

export const saveProjectPrompts = (body: {
  enabled: boolean;
  prompts: Partial<Record<PromptKey, string>>;
}): Promise<ProjectPromptsPayload> => apiFetch<ProjectPromptsPayload>("/project/prompts", { method: "PUT", body });

export const saveConfigFile = (name: ConfigFileName, content: string): Promise<{ saved: true }> => apiFetch<{ saved: true }>(`/settings/config-file/${name}`, { method: "PUT", body: { content } });

export const getContextSessions = (): Promise<ContextSessionsRes> => apiFetch<ContextSessionsRes>("/context/sessions");

export const getContextReport = (type: ContextSessionType, id: string): Promise<ContextReport> => apiFetch<ContextReport>(`/context/sessions/${type}/${encodeURIComponent(id)}`);

export const getContextText = (type: ContextSessionType, id: string, query: { kind: ContextTextKind; name?: string; key?: string }): Promise<ContextTextRes> => apiFetch<ContextTextRes>(`/context/sessions/${type}/${encodeURIComponent(id)}/text`, { query });

export const getDeductionSessions = (): Promise<DeductionSessionsRes> => apiFetch<DeductionSessionsRes>("/deduction/sessions");

export const createDeductionSession = (body: {
  name: string;
  anchor: DeductionAnchor;
}): Promise<DeductionSessionCreateRes> => apiFetch<DeductionSessionCreateRes>("/deduction/sessions", { method: "POST", body });

export const getDeductionSession = (id: string): Promise<DeductionSessionDetailRes> => apiFetch<DeductionSessionDetailRes>(`/deduction/sessions/${id}`);

export const renameDeductionSession = (id: string, name: string): Promise<DeductionSessionPatchRes> => apiFetch<DeductionSessionPatchRes>(`/deduction/sessions/${id}`, {
    method: "PATCH",
    body: { name },
  });

export const deleteDeductionSession = (id: string): Promise<{ deleted: true }> => apiFetch<{ deleted: true }>(`/deduction/sessions/${id}`, { method: "DELETE" });

export const selectDeductionCandidate = (id: string, body: { round_id: string; candidate_id: string }): Promise<DeductionSelectRes> => apiFetch<DeductionSelectRes>(`/deduction/sessions/${id}/select`, {
    method: "POST",
    body,
  });

export const getDeductionDrafts = (): Promise<DeductionDraftsRes> => apiFetch<DeductionDraftsRes>("/deduction/drafts");

export const createDeductionDraft = (body: {
  session_id: string;
  candidate_id: string;
  name: string;
}): Promise<DeductionDraftCreateRes> => apiFetch<DeductionDraftCreateRes>("/deduction/drafts", { method: "POST", body });

export const getDeductionDraft = (id: string): Promise<DeductionDraftDetailRes> => apiFetch<DeductionDraftDetailRes>(`/deduction/drafts/${id}`);

export const updateDeductionDraft = (id: string, body: DeductionDraftPatchReq): Promise<DeductionDraftPatchRes> => apiFetch<DeductionDraftPatchRes>(`/deduction/drafts/${id}`, {
    method: "PATCH",
    body,
  });

export const deleteDeductionDraft = (id: string): Promise<{ deleted: true }> => apiFetch<{ deleted: true }>(`/deduction/drafts/${id}`, { method: "DELETE" });

export const promoteDeductionDraft = (id: string): Promise<DeductionPromoteRes> => apiFetch<DeductionPromoteRes>(`/deduction/drafts/${id}/promote`, {
    method: "POST",
    body: {},
  });

export const searchAll = (query: string, limit: number, signal?: AbortSignal): Promise<SearchRes> => apiFetch<SearchRes>("/search", { query: { q: query, limit }, signal });
