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

export function getProjectConfig(): Promise<ProjectConfig> {
  return apiFetch<ProjectConfig>("/project/config");
}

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

export function updateProjectConfig(
  patch: UpdateProjectConfigBody,
): Promise<UpdateProjectConfigRes> {
  return apiFetch<UpdateProjectConfigRes>("/project/config", { method: "PUT", body: patch });
}

export type ProjectAgentsRes = ProjectAgents;

export function getProjectAgents(): Promise<ProjectAgentsRes> {
  return apiFetch<ProjectAgentsRes>("/project/agents");
}

export interface SaveProjectAgentsRes {
  saved: true;
  updatedAt: string;
}

export function saveProjectAgents(content: string): Promise<SaveProjectAgentsRes> {
  return apiFetch<SaveProjectAgentsRes>("/project/agents", { method: "PUT", body: { content } });
}

export function getOutline(options: { withMetadata?: boolean } = {}): Promise<OutlineTree> {
  return apiFetch<OutlineTree>("/outline", {
    query: options.withMetadata === true ? { with_metadata: "true" } : {},
  });
}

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

export function createOutlineNode(body: CreateOutlineBody): Promise<CreateOutlineRes> {
  return apiFetch<CreateOutlineRes>("/outline", { method: "POST", body });
}

export interface UpdateOutlineBody {
  title?: string;
  summary?: string;
  data?: Record<string, unknown>;
}

export function updateOutlineNode(
  nodeId: string,
  patch: UpdateOutlineBody,
): Promise<{ updated: true }> {
  return apiFetch<{ updated: true }>(`/outline/${nodeId}`, { method: "PUT", body: patch });
}

export interface MoveOutlineBody {
  parent_id: string;
  order: number;
}

export interface MoveOutlineRes {
  moved: true;
  previousParentId: string;
  newParentId: string;
}

export function moveOutlineNode(nodeId: string, body: MoveOutlineBody): Promise<MoveOutlineRes> {
  return apiFetch<MoveOutlineRes>(`/outline/${nodeId}/move`, { method: "PUT", body });
}

export interface DeleteOutlineRes {
  deleted: true;
  cascaded: {
    children: number;
    relations: number;
    deltas: number;
  };
}

export function deleteOutlineNode(nodeId: string): Promise<DeleteOutlineRes> {
  return apiFetch<DeleteOutlineRes>(`/outline/${nodeId}`, { method: "DELETE" });
}

export interface ManuscriptRes {
  chapterNodeId: string;
  content: string;
  updatedAt: string | null;
  charCount: number;
}

export function getManuscript(chapterNodeId: string): Promise<ManuscriptRes> {
  return apiFetch<ManuscriptRes>(`/manuscript/${chapterNodeId}`);
}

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

export interface ExpectedHookItem {
  id: string;
  name: string;
  status: HookStatus;
}

export interface ExpectedHooksRes {
  items: ExpectedHookItem[];
}

export function getExpectedHooks(nodeId: string): Promise<ExpectedHooksRes> {
  return apiFetch<ExpectedHooksRes>("/hook/expected", { query: { node_id: nodeId } });
}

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

export function getWrittenUnresolvedHooks(): Promise<WrittenUnresolvedHooksRes> {
  return apiFetch<WrittenUnresolvedHooksRes>("/hook/written-unresolved");
}

export function getWritingStats(): Promise<WritingStatsRes> {
  return apiFetch<WritingStatsRes>("/writing-stats");
}

export function getDiagnosticsHealth(): Promise<DiagnosticsHealthRes> {
  return apiFetch<DiagnosticsHealthRes>("/diagnostics/health");
}

export function getTextAnalysis(body?: TextAnalysisReq): Promise<TextAnalysisRes> {
  return apiFetch<TextAnalysisRes>("/analysis/text", { method: "POST", body });
}

export interface SaveManuscriptRes {
  updated: true;
  updatedAt: string;
  charCount: number;
}

export function saveManuscript(
  chapterNodeId: string,
  body: { content: string; baseUpdatedAt?: string; forceSnapshot?: boolean },
): Promise<SaveManuscriptRes> {
  return apiFetch<SaveManuscriptRes>(`/manuscript/${chapterNodeId}`, {
    method: "PUT",
    body: {
      content: body.content,
      ...(body.baseUpdatedAt !== undefined ? { base_updated_at: body.baseUpdatedAt } : {}),
      ...(body.forceSnapshot === true ? { force_snapshot: true } : {}),
    },
  });
}

export interface ChapterSnapshotSummary {
  seq: number;
  createdAt: string;
  charCount: number;
}

export interface ChapterSnapshotsRes {
  snapshots: ChapterSnapshotSummary[];
}

export function listChapterSnapshots(chapterNodeId: string): Promise<ChapterSnapshotsRes> {
  return apiFetch<ChapterSnapshotsRes>(`/manuscript/${chapterNodeId}/snapshots`);
}

export interface ChapterSnapshotDetail extends ChapterSnapshotSummary {
  content: string;
}

export function getChapterSnapshot(
  chapterNodeId: string,
  seq: number,
): Promise<ChapterSnapshotDetail> {
  return apiFetch<ChapterSnapshotDetail>(`/manuscript/${chapterNodeId}/snapshots/${seq}`);
}

export function restoreChapterSnapshot(
  chapterNodeId: string,
  snapshotId: number,
): Promise<SaveManuscriptRes> {
  return apiFetch<SaveManuscriptRes>(`/manuscript/${chapterNodeId}/restore`, {
    method: "POST",
    body: { snapshot_id: snapshotId },
  });
}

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

export function listAnnotations(chapterId: string): Promise<AnnotationListRes> {
  return apiFetch<AnnotationListRes>(`/annotation?chapter_id=${encodeURIComponent(chapterId)}`);
}

export function patchAnnotation(id: string, status: AnnotationStatus): Promise<{
  id: string;
  status: AnnotationStatus;
  updatedAt: string;
}> {
  return apiFetch(`/annotation/${id}`, { method: "PATCH", body: { status } });
}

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

export function getTrashList(): Promise<TrashListRes> {
  return apiFetch<TrashListRes>("/trash");
}

export interface RestoreTrashEntityRes {
  restored: true;
  restoredRelations: number;
  restoredDeltas: number;
}

export function restoreTrashEntity(type: EntityType, id: string): Promise<RestoreTrashEntityRes> {
  return apiFetch<RestoreTrashEntityRes>(`/trash/entity/${type}/${id}/restore`, { method: "POST" });
}

export function purgeTrashEntity(type: EntityType, id: string): Promise<PurgeOutlineRes> {
  return apiFetch<PurgeOutlineRes>(`/trash/entity/${type}/${id}`, { method: "DELETE" });
}

export interface RestoreOutlineRes {
  restored: true;
  restoredChildren: number;
  restoredRelations: number;
  restoredDeltas: number;
}

export function restoreOutlineNode(nodeId: string): Promise<RestoreOutlineRes> {
  return apiFetch<RestoreOutlineRes>(`/trash/outline/${nodeId}/restore`, { method: "POST" });
}

export interface PurgeOutlineRes {
  purged: true;
}

export function purgeOutlineNode(nodeId: string): Promise<PurgeOutlineRes> {
  return apiFetch<PurgeOutlineRes>(`/trash/outline/${nodeId}`, { method: "DELETE" });
}

export function clearTrash(): Promise<TrashClearRes> {
  return apiFetch<TrashClearRes>("/trash/clear", { method: "POST" });
}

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

export function listEntities(
  type: EntityType,
  query: ListEntitiesQuery = {},
): Promise<EntityListRes> {
  return apiFetch<EntityListRes>(`/entity/${type}`, { query: query as ApiQuery });
}

export interface EntityDirectoryRes {
  items: EntityDirectoryItem[];
}

export function getEntityDirectory(): Promise<EntityDirectoryRes> {
  return apiFetch<EntityDirectoryRes>("/entity/directory");
}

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

export function getEntityDetail(type: EntityType, id: string): Promise<EntityDetailRes> {
  return apiFetch<EntityDetailRes>(`/entity/${type}/${id}`);
}

export interface CharacterMentionsQuery {
  offset?: number;
  limit?: number;
}

export function listCharacterMentions(
  id: string,
  query: CharacterMentionsQuery = {},
): Promise<CharacterMentionsRes> {
  return apiFetch<CharacterMentionsRes>(`/entity/character/${id}/mentions`, {
    query: query as ApiQuery,
  });
}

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

export function createEntity(type: EntityType, body: CreateEntityBody): Promise<CreateEntityRes> {
  return apiFetch<CreateEntityRes>(`/entity/${type}`, { method: "POST", body });
}

export interface UpdateEntityBody {
  name?: string;
  data?: Record<string, unknown>;
}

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

export interface MoveSettingBody {
  parentId: string | null;
  order?: number;
}

export function moveSetting(id: string, body: MoveSettingBody): Promise<{ moved: true }> {
  return apiFetch<{ moved: true }>(`/entity/setting/${id}/move`, {
    method: "PUT",
    body: { parent_id: body.parentId, ...(body.order !== undefined ? { order: body.order } : {}) },
  });
}

export interface DeleteEntityRes {
  deleted: true;
  cascaded: {
    relations: number;
    deltas: number;
  };
}

export function deleteEntity(type: EntityType, id: string): Promise<DeleteEntityRes> {
  return apiFetch<DeleteEntityRes>(`/entity/${type}/${id}`, { method: "DELETE" });
}

export interface MoveEventBody {
  order: number;
}

export interface MoveEventRes {
  moved: true;
}

export function moveEntityEvent(id: string, body: MoveEventBody): Promise<MoveEventRes> {
  return apiFetch<MoveEventRes>(`/entity/event/${id}/move`, { method: "PUT", body });
}

export function moveEntityTimepoint(id: string, body: MoveEventBody): Promise<MoveEventRes> {
  return apiFetch<MoveEventRes>(`/entity/timepoint/${id}/move`, { method: "PUT", body });
}

export interface MoveEventToBody {
  timepoint_id: string | null;
  order: number;
}

export function moveEntityEventTo(id: string, body: MoveEventToBody): Promise<MoveEventRes> {
  return apiFetch<MoveEventRes>(`/entity/event/${id}/move_to`, { method: "POST", body });
}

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

export function createRelation(body: CreateRelationBody): Promise<CreateRelationRes> {
  return apiFetch<CreateRelationRes>("/relation", { method: "POST", body });
}

export function deleteRelation(id: string): Promise<{ deleted: true }> {
  return apiFetch<{ deleted: true }>(`/relation/${id}`, { method: "DELETE" });
}

export interface UpdateRelationMetaRes {
  updated: true;
}

export function updateRelationMeta(
  id: string,
  metadata: Record<string, unknown>,
): Promise<UpdateRelationMetaRes> {
  return apiFetch<UpdateRelationMetaRes>(`/relation/${id}`, { method: "PUT", body: { metadata } });
}

export interface DeltaByNodeRes {
  nodeId: string;
  deltas: DeltaRecord[];
}

export function getDeltasByNode(nodeId: string): Promise<DeltaByNodeRes> {
  return apiFetch<DeltaByNodeRes>(`/delta/node/${nodeId}`);
}

export interface ComputeDeltaBody {
  target_type: string;
  target_id: string;
  at_node_id: string;
}

export function computeDeltaState(body: ComputeDeltaBody): Promise<ComputeStateResult> {
  return apiFetch<ComputeStateResult>("/delta/compute", { method: "POST", body });
}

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

export function createDelta(body: CreateDeltaBody): Promise<CreateDeltaRes> {
  return apiFetch<CreateDeltaRes>("/delta", { method: "POST", body });
}

export type ProjectList = ProjectListRes;

export function listProjects(): Promise<ProjectList> {
  return apiFetch<ProjectList>("/project/list");
}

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

export function createProject(
  path: string,
  config?: CreateProjectBody["config"],
): Promise<CreateProjectRes> {
  return apiFetch<CreateProjectRes>("/project/create", {
    method: "POST",
    body: { path, ...(config !== undefined ? { config } : {}) },
  });
}

export interface OpenProjectRes {
  id: string;
  name: string;
  language: ProjectLanguage;
  config: ProjectConfig;
  rebuilt?: boolean;
  migrated?: boolean;
  fromVersion?: number;
}

export function openProject(path: string): Promise<OpenProjectRes> {
  return apiFetch<OpenProjectRes>("/project/open", { method: "POST", body: { path } });
}

export interface CloseProjectRes {
  saved: true;
}

export function closeProject(): Promise<CloseProjectRes> {
  return apiFetch<CloseProjectRes>("/project/close", { method: "POST" });
}

export function deleteProject(body: {
  path: string;
  force?: boolean;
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
      }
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

export function exportProjectZip(): Promise<ExportDownloadRes> {
  return fetchDownload("/project/export", {
    accept: ARCHIVE_CONTENT_TYPE,
    filenameFallback: "project.zip",
  });
}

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

export function exportNovelZip(range?: NovelExportRange): Promise<ExportDownloadRes> {
  return fetchDownload(`/project/export-novel${novelRangeQuery(range)}`, {
    accept: ARCHIVE_CONTENT_TYPE,
    filenameFallback: "project.zip",
  });
}

export function exportNovelTxt(layout: NovelTxtLayout, range?: NovelExportRange): Promise<ExportDownloadRes> {
  const extra = novelRangeQuery(range);
  const query = extra === "" ? `?layout=${encodeURIComponent(layout)}` : `${extra}&layout=${encodeURIComponent(layout)}`;
  return fetchDownload(`/project/export-novel-txt${query}`, {
    accept: PLAIN_TEXT_CONTENT_TYPE,
    filenameFallback: "book.txt",
  });
}

export function exportNovelEpubZip(range?: NovelExportRange): Promise<ExportDownloadRes> {
  return fetchDownload(`/project/export-novel-epub${novelRangeQuery(range)}`, {
    accept: ARCHIVE_CONTENT_TYPE,
    filenameFallback: "book.epub",
  });
}

export function exportNovelDocx(range?: NovelExportRange): Promise<ExportDownloadRes> {
  return fetchDownload(`/project/export-novel-docx${novelRangeQuery(range)}`, {
    accept: DOCX_CONTENT_TYPE,
    filenameFallback: "book.docx",
  });
}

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

export function getProjectBackups(): Promise<BackupsListRes> {
  return apiFetch<BackupsListRes>("/project/backups");
}

export interface CreateBackupRes {
  backup: BackupEntry;
}

export function createProjectBackup(name?: string): Promise<CreateBackupRes> {
  return apiFetch<CreateBackupRes>("/project/backup", {
    method: "POST",
    ...(name !== undefined ? { body: { name } } : {}),
  });
}

export interface RestoreBackupRes {
  restored: true;
  snapshot: {
    fileName: string;
    createdAt: string;
  };
}

export function restoreProjectBackup(fileName: string): Promise<RestoreBackupRes> {
  return apiFetch<RestoreBackupRes>("/project/backup/restore", {
    method: "POST",
    body: { fileName },
  });
}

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

export function renameProject(name: string): Promise<RenameProjectRes> {
  return apiFetch<RenameProjectRes>("/project/rename", { method: "POST", body: { name } });
}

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

export function getSettingsLlm(): Promise<SettingsLlmConfig> {
  return apiFetch<SettingsLlmConfig>("/settings/llm");
}

export interface UpdateSettingsLlmBody {
  provider?: string;
  model?: string;
  thinking_level?: ThinkingLevel;
  api_key?: { provider: string; key: string };
}

export interface UpdateSettingsLlmRes {
  saved: true;
}

export function updateSettingsLlm(patch: UpdateSettingsLlmBody): Promise<UpdateSettingsLlmRes> {
  return apiFetch<UpdateSettingsLlmRes>("/settings/llm", { method: "PUT", body: patch });
}

export interface ResolvedName {
  label: string;
  name: string;
}

export type ResolvedNames = Record<string, ResolvedName | null>;

export interface ResolveNamesRes {
  names: ResolvedNames;
}

export function resolveNames(ids: string[]): Promise<ResolveNamesRes> {
  return apiFetch<ResolveNamesRes>("/names/resolve", { method: "POST", body: { ids } });
}

export interface ChatSessionListRes {
  sessions: ChatSessionSummary[];
}

export function listSessions(): Promise<ChatSessionSummary[]> {
  return apiFetch<ChatSessionListRes>("/chat/sessions").then((res) => res.sessions);
}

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

export function getSessionThinking(
  sessionId: string,
  messageId: string,
  blockIndex: number,
): Promise<GetSessionThinkingRes> {
  return apiFetch<GetSessionThinkingRes>(
    `/chat/sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(messageId)}/thinking?blockIndex=${blockIndex}`,
  );
}

export interface DeleteChatSessionRes {
  deleted: true;
}

export function deleteChatSession(sessionId: string): Promise<DeleteChatSessionRes> {
  return apiFetch<DeleteChatSessionRes>(`/chat/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
  });
}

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

export function confirmProposal(proposalId: string): Promise<ConfirmProposalRes> {
  return apiFetch<ConfirmProposalRes>(`/proposal/${proposalId}/confirm`, { method: "POST" });
}

export interface RejectProposalRes {
  rejected: true;
}

export function rejectProposal(proposalId: string): Promise<RejectProposalRes> {
  return apiFetch<RejectProposalRes>(`/proposal/${proposalId}/reject`, { method: "POST" });
}

export function getCloudStatus(): Promise<CloudStatus> {
  return apiFetch<CloudStatus>("/cloud/status");
}

export function putCloudConfig(patch: {
  url?: string;
  username?: string;
  password?: string;
  device?: string;
  autoPush?: boolean;
}): Promise<CloudConfigPutResult> {
  return apiFetch<CloudConfigPutResult>("/cloud/config", { method: "PUT", body: patch });
}

export function testCloudConnection(): Promise<CloudTestResult> {
  return apiFetch<CloudTestResult>("/cloud/test", { method: "POST" });
}

export function pullCloudBackup(options: { fileName?: string } = {}): Promise<CloudPullResult> {
  return apiFetch<CloudPullResult>("/cloud/pull", {
    method: "POST",
    body: { ...(options.fileName !== undefined ? { file_name: options.fileName } : {}) },
  });
}

export function pushCloudBackup(options: { fileName?: string; force?: boolean } = {}): Promise<CloudPushResult> {
  return apiFetch<CloudPushResult>("/cloud/push", {
    method: "POST",
    body: {
      ...(options.fileName !== undefined ? { file_name: options.fileName } : {}),
      ...(options.force !== undefined ? { force: options.force } : {}),
    },
  });
}

export function getCloudRemoteBooks(): Promise<CloudRemoteBooksResult> {
  return apiFetch<CloudRemoteBooksResult>("/cloud/remote-books");
}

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

export function getPracticeSamples(): Promise<PracticeSamplesRes> {
  return apiFetch<PracticeSamplesRes>("/practice/samples");
}

export function createPracticeSample(body: {
  work_id?: string | null;
  excerpt_label?: string;
  text: string;
}): Promise<PracticeSampleDetail> {
  return apiFetch<PracticeSampleDetail>("/practice/samples", { method: "POST", body });
}

export function getPracticeSample(id: string): Promise<PracticeSampleDetail> {
  return apiFetch<PracticeSampleDetail>(`/practice/samples/${id}`);
}

export function updatePracticeSampleDraft(id: string, draft: string): Promise<PracticeDraftPutRes> {
  return apiFetch<PracticeDraftPutRes>(`/practice/samples/${id}`, { method: "PUT", body: { draft } });
}

export function getPracticeStylePack(): Promise<PracticeStylePack> {
  return apiFetch<PracticeStylePack>("/practice/style-pack");
}

export function updatePracticeStylePack(content: string): Promise<PracticeStylePack> {
  return apiFetch<PracticeStylePack>("/practice/style-pack", { method: "PUT", body: { content } });
}

export function resetPracticeStylePack(): Promise<PracticeStylePack> {
  return apiFetch<PracticeStylePack>("/practice/style-pack", { method: "DELETE" });
}

export function getPracticePieces(): Promise<PracticePiecesRes> {
  return apiFetch<PracticePiecesRes>("/practice/free");
}

export function createPracticePiece(body: {
  topic_source: PracticeTopicSource;
  topic?: string;
  brief?: string;
}): Promise<PracticePieceDetail> {
  return apiFetch<PracticePieceDetail>("/practice/free", { method: "POST", body });
}

export function getPracticePiece(id: string): Promise<PracticePieceDetail> {
  return apiFetch<PracticePieceDetail>(`/practice/free/${id}`);
}

export function updatePracticePieceDraft(id: string, draft: string): Promise<PracticeDraftPutRes> {
  return apiFetch<PracticeDraftPutRes>(`/practice/free/${id}`, { method: "PUT", body: { draft } });
}

export function deletePracticeSample(id: string): Promise<{ deleted: true }> {
  return apiFetch<{ deleted: true }>(`/practice/samples/${id}`, { method: "DELETE" });
}

export function deletePracticePiece(id: string): Promise<{ deleted: true }> {
  return apiFetch<{ deleted: true }>(`/practice/free/${id}`, { method: "DELETE" });
}

export interface PiConfigDir {
  dir: string;
  defaultDir: string;
}

export function getPiConfigDir(): Promise<PiConfigDir> {
  return apiFetch<PiConfigDir>("/settings/pi/dir");
}

export function setPiConfigDir(dir: string): Promise<PiConfigDir> {
  return apiFetch<PiConfigDir>("/settings/pi/dir", { method: "PUT", body: { dir } });
}

export interface ConfigFileText {
  name: ConfigFileName;
  exists: boolean;
  content: string;
}

export function getConfigFile(name: ConfigFileName): Promise<ConfigFileText> {
  return apiFetch<ConfigFileText>(`/settings/config-file/${name}`);
}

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

export function getProjectPrompts(): Promise<ProjectPromptsPayload> {
  return apiFetch<ProjectPromptsPayload>("/project/prompts");
}

export function saveProjectPrompts(body: {
  enabled: boolean;
  prompts: Partial<Record<PromptKey, string>>;
}): Promise<ProjectPromptsPayload> {
  return apiFetch<ProjectPromptsPayload>("/project/prompts", { method: "PUT", body });
}

export function saveConfigFile(name: ConfigFileName, content: string): Promise<{ saved: true }> {
  return apiFetch<{ saved: true }>(`/settings/config-file/${name}`, { method: "PUT", body: { content } });
}

export function getContextSessions(): Promise<ContextSessionsRes> {
  return apiFetch<ContextSessionsRes>("/context/sessions");
}

export function getContextReport(type: ContextSessionType, id: string): Promise<ContextReport> {
  return apiFetch<ContextReport>(`/context/sessions/${type}/${encodeURIComponent(id)}`);
}

export function getContextText(
  type: ContextSessionType,
  id: string,
  query: { kind: ContextTextKind; name?: string; key?: string },
): Promise<ContextTextRes> {
  return apiFetch<ContextTextRes>(`/context/sessions/${type}/${encodeURIComponent(id)}/text`, { query });
}

export function getDeductionSessions(): Promise<DeductionSessionsRes> {
  return apiFetch<DeductionSessionsRes>("/deduction/sessions");
}

export function createDeductionSession(body: {
  name: string;
  anchor: DeductionAnchor;
}): Promise<DeductionSessionCreateRes> {
  return apiFetch<DeductionSessionCreateRes>("/deduction/sessions", { method: "POST", body });
}

export function getDeductionSession(id: string): Promise<DeductionSessionDetailRes> {
  return apiFetch<DeductionSessionDetailRes>(`/deduction/sessions/${id}`);
}

export function renameDeductionSession(
  id: string,
  name: string,
): Promise<DeductionSessionPatchRes> {
  return apiFetch<DeductionSessionPatchRes>(`/deduction/sessions/${id}`, {
    method: "PATCH",
    body: { name },
  });
}

export function deleteDeductionSession(id: string): Promise<{ deleted: true }> {
  return apiFetch<{ deleted: true }>(`/deduction/sessions/${id}`, { method: "DELETE" });
}

export function selectDeductionCandidate(
  id: string,
  body: { round_id: string; candidate_id: string },
): Promise<DeductionSelectRes> {
  return apiFetch<DeductionSelectRes>(`/deduction/sessions/${id}/select`, {
    method: "POST",
    body,
  });
}

export function getDeductionDrafts(): Promise<DeductionDraftsRes> {
  return apiFetch<DeductionDraftsRes>("/deduction/drafts");
}

export function createDeductionDraft(body: {
  session_id: string;
  candidate_id: string;
  name: string;
}): Promise<DeductionDraftCreateRes> {
  return apiFetch<DeductionDraftCreateRes>("/deduction/drafts", { method: "POST", body });
}

export function getDeductionDraft(id: string): Promise<DeductionDraftDetailRes> {
  return apiFetch<DeductionDraftDetailRes>(`/deduction/drafts/${id}`);
}

export function updateDeductionDraft(
  id: string,
  body: DeductionDraftPatchReq,
): Promise<DeductionDraftPatchRes> {
  return apiFetch<DeductionDraftPatchRes>(`/deduction/drafts/${id}`, {
    method: "PATCH",
    body,
  });
}

export function deleteDeductionDraft(id: string): Promise<{ deleted: true }> {
  return apiFetch<{ deleted: true }>(`/deduction/drafts/${id}`, { method: "DELETE" });
}

export function promoteDeductionDraft(id: string): Promise<DeductionPromoteRes> {
  return apiFetch<DeductionPromoteRes>(`/deduction/drafts/${id}/promote`, {
    method: "POST",
    body: {},
  });
}

export function searchAll(query: string, limit: number, signal?: AbortSignal): Promise<SearchRes> {
  return apiFetch<SearchRes>("/search", { query: { q: query, limit }, signal });
}
