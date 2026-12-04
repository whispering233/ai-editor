// 副大纲与提升 REST 端点测试：/api/v1/deduction/drafts 六个端点（2026-11）
//
// **形态：经 `startServer` 装配真实 app**（不是手搭 Hono）——`requireKind("novel")` 与两个推演路由组的挂载点
// 只在 `index.ts` 一处（同 deduction.test.ts / kind-guard.test.ts 口径）。断言落在真 HTTP 响应 + 真 `outline.json`：
// 状态码、与 `docs/api/140-api-deduction.md` 逐字对齐的字段名键集、**卷 children 的具体顺序**。
//
// 判据覆盖（140 文档「副大纲（drafts）」全节）：
// ① 存为副大纲（多轮选取后的路径拼接顺序 / 生成章 `ch-*` id / `anchor` = 推演 anchor 原样拷贝）
// ② 列表（`chapterCount` + 倒序）③ 详情 `inherited`（outline 起点 / draft 起点 / 上游已删 → `broken`）
// ④ PATCH（改名 / 改章 / 删章 / 未知章 id / 已提升只读 / 空对象幂等）
// ⑤ DELETE（不级联下游 draft）⑥ promote 六条语义（纯追加位置 / 链式连带 / 中断重试幂等 / 已提升幂等 /
// 锚点破损 400 + 树不变 / 卷软删 409）。
//
// 轮次一律用 K2 的查询函数直接写（`insertDeductionRound` / `setSelectedCandidate`）——不经 chat 链路（那属 K5b）。
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  DeductionAnchor,
  DeductionDraft,
  DeductionDraftDetailRes,
  DeductionDraftSummary,
  DeductionDraftsRes,
  DeductionParams,
  DeductionPromoteRes,
  DeductionSession,
  OutlineFileChapter,
  OutlineFileNode,
  OutlineFileTree,
} from "@whispering233/ai-editor-shared";
import { CHAPTER_FUNCTIONS, CHAPTER_TENSIONS } from "@whispering233/ai-editor-shared";
import {
  type Db,
  closeDatabase,
  createDeductionDraft,
  deleteDeductionDraft,
  findOutlineNode,
  getDeductionDraft,
  insertDeductionRound,
  openDatabase,
  readOutlineFile,
  SCHEMA_VERSION,
  setSelectedCandidate,
  setUserVersion,
  writeOutlineFile,
  writeProjectFile,
} from "@whispering233/ai-editor-db";
import { startServer, type ServerHandle } from "../index.js";
import { setCurrentProject } from "../project-context.js";
import { resetModelRuntime } from "../model-runtime.js";

const HOST_HEADERS = { host: "127.0.0.1" };
const JSON_HEADERS = { ...HOST_HEADERS, "content-type": "application/json" };
const T0 = "2026-11-01T10:00:00Z";
const DRAFTS_PATH = "/api/v1/deduction/drafts";
const SESSIONS_PATH = "/api/v1/deduction/sessions";

/** 文档逐字给定的字段名键集（键集断言 = 响应字段名与 140 文档一字不差） */
const DRAFT_KEYS = ["anchor", "chapters", "createdAt", "id", "name", "promotedAt", "updatedAt"];
const SUMMARY_KEYS = ["anchor", "chapterCount", "createdAt", "id", "name", "promotedAt", "updatedAt"];
const DETAIL_KEYS = ["draft", "inherited"];
const PROMOTE_KEYS = ["alreadyPromoted", "nodes", "promoted"];
const PROMOTED_ENTRY_KEYS = ["createdNodeIds", "draftId", "name", "volumeId"];

/** 一轮的最小合法参数（`labels` 三格 null = 让 AI 自定） */
function params(): DeductionParams {
  return { chapter_count: 2, labels: [null, null, null] };
}

const tmpDirs: string[] = [];
const handles: ServerHandle[] = [];
let homeDir: string;
let originalHome: string | undefined;
let originalUserProfile: string | undefined;

function makeTmpDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

/**
 * 小说工作区 fixture：
 * - `vol-1` 正常卷：`ch-1` / `ch-2`（提升的落地位置与卷序断言都看这一卷）
 * - `vol-2` **已软删**卷：`ch-9`（用于 409 `OUTLINE_ANCESTOR_DELETED`）
 * - `vol-3` 正常空卷（卷锚点的空卷路径：继承只有卷、提升落卷首）
 */
function novelOutline(): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "第一卷",
        updated_at: T0,
        children: [
          { id: "ch-1", type: "chapter", title: "第一章", updated_at: T0 },
          { id: "ch-2", type: "chapter", title: "第二章", updated_at: T0 },
        ],
      },
      {
        id: "vol-2",
        type: "volume",
        title: "第二卷",
        updated_at: T0,
        deleted: true,
        deleted_at: T0,
        children: [{ id: "ch-9", type: "chapter", title: "第九章", updated_at: T0 }],
      },
      { id: "vol-3", type: "volume", title: "第三卷", updated_at: T0, children: [] },
    ],
  };
}

/** 建小说工作区（三文件落盘）并以该目录为创作根启动真实服务 */
async function startNovelWorkspace(): Promise<ServerHandle> {
  const dir = makeTmpDir("ai-editor-drafts-");
  tmpDirs.push(dir);
  writeProjectFile(dir, {
    id: "proj-novel-1",
    name: "副大纲测试书",
    language: "zh",
    schema_version: SCHEMA_VERSION,
    current_position: null,
    created_at: T0,
    updated_at: T0,
    kind: "novel",
  });
  writeOutlineFile(dir, novelOutline());
  const db = openDatabase(join(dir, "data.db"));
  try {
    setUserVersion(db, SCHEMA_VERSION);
  } finally {
    closeDatabase(db);
  }
  const handle = await startServer(dir, { port: 0, openBrowser: false });
  handles.push(handle);
  expect(handle.project?.config.kind, "前置：服务已打开该小说工作区").toBe("novel");
  return handle;
}

/** 当前工作区的创作根（读 / 写 outline.json 用） */
function rootOf(handle: ServerHandle): string {
  const project = handle.project;
  if (project === null) throw new Error("前置失败：没有打开的当前工作区");
  return project.root;
}

/** 当前工作区的 data.db（造轮次 / 造 draft 用） */
function dbOf(handle: ServerHandle): Db {
  const project = handle.project;
  if (project === null) throw new Error("前置失败：没有打开的当前工作区");
  return project.db;
}

interface ApiResult<T> {
  status: number;
  data: T;
  error?: { code: string; message: string; fields?: string[] };
}

/** 发一条 JSON 请求并拆出 { status, data, error }（body 省略 = 不带请求体） */
async function api<T = unknown>(
  handle: ServerHandle,
  method: string,
  path: string,
  body?: unknown,
): Promise<ApiResult<T>> {
  const res = await handle.app.request(path, {
    method,
    headers: body === undefined ? HOST_HEADERS : JSON_HEADERS,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = (await res.json()) as { success: boolean; data: T; error?: ApiResult<T>["error"] };
  return { status: res.status, data: json.data, error: json.error };
}

/** 键集断言（与文档字段名逐字对齐；顺序无关） */
function expectKeys(actual: object, expected: string[], note?: string): void {
  expect(Object.keys(actual).sort(), note).toEqual([...expected].sort());
}

/** 建推演（前置） */
async function createSession(handle: ServerHandle, input: { name: string; anchor: DeductionAnchor }): Promise<DeductionSession> {
  const res = await api<{ session: DeductionSession }>(handle, "POST", SESSIONS_PATH, input);
  expect(res.status, "前置：建推演 200").toBe(200);
  return res.data.session;
}

/** 直接落一轮（不走 chat）：章标题带 `tag` 前缀，便于断言路径拼接顺序 */
function seedRound(
  handle: ServerHandle,
  sessionId: string,
  tag: string,
  options?: { parentCandidateId?: string; chapterCount?: number },
): { id: string; candidateIds: string[] } {
  const chapterCount = options?.chapterCount ?? 1;
  const chapters = Array.from({ length: chapterCount }, (_, i) => ({
    title: `${tag}-${i + 1}`,
    summary: `${tag} 摘要 ${i + 1}`,
  }));
  const row = insertDeductionRound(dbOf(handle), {
    sessionId,
    ...(options?.parentCandidateId === undefined ? {} : { parentCandidateId: options.parentCandidateId }),
    params: params(),
    candidates: [
      { label: "走向一", chapters },
      { label: "走向二", chapters },
      { label: "走向三", chapters },
    ],
  });
  return { id: row.id, candidateIds: row.candidates.map((candidate) => candidate.id) };
}

/** 某卷的 children（落地顺序断言用） */
function volumeChildren(tree: OutlineFileTree, volumeId: string): OutlineFileNode[] {
  const volume = findOutlineNode(tree, volumeId);
  if (volume === undefined || volume.type !== "volume") throw new Error(`fixture: 卷不存在 ${volumeId}`);
  return volume.children ?? [];
}

/** 卷内章的 id 列表（顺序即章序） */
function chapterIdsOf(tree: OutlineFileTree, volumeId: string): string[] {
  return volumeChildren(tree, volumeId).map((child) => child.id);
}

/** 把给定章节点插到某卷的某章之后（模拟「树已写、promoted_at 未置」的中断状态） */
function insertChaptersInto(
  root: string,
  volumeId: string,
  afterChapterId: string,
  nodes: OutlineFileChapter[],
): void {
  const tree = readOutlineFile(root);
  const volume = findOutlineNode(tree, volumeId);
  if (volume === undefined || volume.type !== "volume") throw new Error(`fixture: 卷不存在 ${volumeId}`);
  const children = volume.children ?? (volume.children = []);
  children.splice(children.findIndex((child) => child.id === afterChapterId) + 1, 0, ...nodes);
  writeOutlineFile(root, tree);
}

beforeEach(() => {
  originalHome = process.env.HOME;
  originalUserProfile = process.env.USERPROFILE;
  homeDir = makeTmpDir("ai-editor-drafts-home-");
  process.env.HOME = homeDir;
  process.env.USERPROFILE = homeDir; // Windows：os.homedir() 只读 USERPROFILE（HOME 改了没用）
  expect(homedir()).toBe(homeDir); // 沙箱守卫：失效就这里红，而不是静默读写真实家目录
  resetModelRuntime(); // pi 运行时单例持有 agent dir 路径：HOME 变了必须重建
});

afterEach(async () => {
  for (const handle of handles.splice(0)) {
    await handle.close(); // 关监听 + 释放 data.db；再清单例（避免留下已关闭的连接）
  }
  setCurrentProject(null);
  resetModelRuntime();
  if (originalHome !== undefined) process.env.HOME = originalHome;
  else delete process.env.HOME;
  if (originalUserProfile !== undefined) process.env.USERPROFILE = originalUserProfile;
  else delete process.env.USERPROFILE;
  rmSync(homeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  for (const dir of tmpDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe("POST/GET /deduction/drafts", () => {
  it("存为副大纲：路径按轮序拼接、生成章带 ch-* id、anchor = 推演 anchor 原样拷贝；列表只给章数", async () => {
    const h = await startNovelWorkspace();
    const session = await createSession(h, { name: "主线推演", anchor: { kind: "outline", chapter_id: "ch-1" } });
    const root = seedRound(h, session.id, "R1", { chapterCount: 2 });
    // 第一轮选走向一，再从它继续第二轮（路径由结构链决定：R1-1/R1-2 → R2-1）
    setSelectedCandidate(dbOf(h), root.id, root.candidateIds[0]!);
    const second = seedRound(h, session.id, "R2", { parentCandidateId: root.candidateIds[0]! });
    setSelectedCandidate(dbOf(h), second.id, second.candidateIds[1]!);

    const created = await api<{ draft: DeductionDraft }>(h, "POST", DRAFTS_PATH, {
      session_id: session.id,
      candidate_id: second.candidateIds[1]!,
      name: "  第一份副大纲 ",
    });
    expect(created.status).toBe(200);
    expectKeys(created.data, ["draft"]);
    const draft = created.data.draft;
    expectKeys(draft, DRAFT_KEYS);
    expect(draft.id.startsWith("df-")).toBe(true);
    expect(draft.name).toBe("第一份副大纲"); // trim 后落库
    expect(draft.anchor).toEqual({ kind: "outline", chapter_id: "ch-1" }); // 原样拷贝
    expect(draft.promotedAt).toBeNull();
    expect(draft.createdAt).toBe(draft.updatedAt);
    expect(draft.chapters.map((chapter) => chapter.title)).toEqual(["R1-1", "R1-2", "R2-1"]);
    expect(draft.chapters.map((chapter) => chapter.summary)).toEqual(["R1 摘要 1", "R1 摘要 2", "R2 摘要 1"]);
    const ids = draft.chapters.map((chapter) => chapter.id);
    ids.forEach((chapterId) => expect(chapterId.startsWith("ch-")).toBe(true));
    expect(new Set(ids).size).toBe(ids.length);
    // 生成章只活在 draft 里：创建即与树脱钩（不在 outline.json 里）
    const tree = readOutlineFile(rootOf(h));
    ids.forEach((chapterId) => expect(findOutlineNode(tree, chapterId), "生成章不落树").toBeUndefined());

    const list = await api<DeductionDraftsRes>(h, "GET", DRAFTS_PATH);
    expect(list.status).toBe(200);
    expectKeys(list.data, ["drafts"]);
    expect(list.data.drafts).toHaveLength(1);
    const summary: DeductionDraftSummary = list.data.drafts[0]!;
    expectKeys(summary, SUMMARY_KEYS, "列表项不回生成章正文，只给章数");
    expect(summary).toEqual({
      id: draft.id,
      name: draft.name,
      chapterCount: 3,
      anchor: draft.anchor,
      promotedAt: null,
      createdAt: draft.createdAt,
      updatedAt: draft.updatedAt,
    });

    // 第二份：按名字定位（同名允许；**不断言跨条顺序**——同毫秒写入时次序由 id 决定，不是契约）
    const later = await api<{ draft: DeductionDraft }>(h, "POST", DRAFTS_PATH, {
      session_id: session.id,
      candidate_id: root.candidateIds[2]!,
      name: "第二份副大纲",
    });
    expect(later.status).toBe(200);
    const list2 = await api<DeductionDraftsRes>(h, "GET", DRAFTS_PATH);
    expect(list2.data.drafts.map((one) => one.name).sort()).toEqual(["第一份副大纲", "第二份副大纲"]);
    expect(list2.data.drafts.find((one) => one.name === "第二份副大纲")?.chapterCount).toBe(2); // 第一轮另一条候选自身的 2 章
  });

  it("候选不属于该推演 → 400；推演不存在 → 404；空名 → 400", async () => {
    const h = await startNovelWorkspace();
    const session = await createSession(h, { name: "推演", anchor: { kind: "outline", chapter_id: "ch-1" } });
    const root = seedRound(h, session.id, "R1");

    const foreign = await api(h, "POST", DRAFTS_PATH, {
      session_id: session.id,
      candidate_id: "dc-404",
      name: "偷来的候选",
    });
    expect(foreign.status).toBe(400);
    expect(foreign.error?.code).toBe("VALIDATION_ERROR");

    const missingSession = await api(h, "POST", DRAFTS_PATH, {
      session_id: "dd-404",
      candidate_id: root.candidateIds[0]!,
      name: "无主",
    });
    expect(missingSession.status).toBe(404);
    expect(missingSession.error?.code).toBe("DEDUCTION_SESSION_NOT_FOUND");

    const emptyName = await api(h, "POST", DRAFTS_PATH, {
      session_id: session.id,
      candidate_id: root.candidateIds[0]!,
      name: "   ",
    });
    expect(emptyName.status).toBe(400);
    expect(emptyName.error?.code).toBe("VALIDATION_ERROR");

    expect((await api<DeductionDraftsRes>(h, "GET", DRAFTS_PATH)).data.drafts).toEqual([]); // 一枚都没落库
  });
});

describe("GET /deduction/drafts/:id（inherited）", () => {
  it("outline 起点：祖先链只到起点章为止（含）；draft 起点：读上游 draft 的章", async () => {
    const h = await startNovelWorkspace();
    const session = await createSession(h, { name: "推演", anchor: { kind: "outline", chapter_id: "ch-2" } });
    const round = seedRound(h, session.id, "R1", { chapterCount: 2 });
    const first = await api<{ draft: DeductionDraft }>(h, "POST", DRAFTS_PATH, {
      session_id: session.id,
      candidate_id: round.candidateIds[0]!,
      name: "上游副大纲",
    });
    expect(first.status).toBe(200);
    const upstream = first.data.draft;

    const detail = await api<DeductionDraftDetailRes>(h, "GET", `${DRAFTS_PATH}/${upstream.id}`);
    expect(detail.status).toBe(200);
    expectKeys(detail.data, DETAIL_KEYS);
    expectKeys(detail.data.draft, DRAFT_KEYS);
    expect(detail.data.inherited).toEqual({
      kind: "outline",
      nodes: [
        { id: "vol-1", title: "第一卷", type: "volume" },
        { id: "ch-2", title: "第二章", type: "chapter" },
      ],
    });

    // 从上游副大纲的「第 2 章」继续推演 ⇒ 下游 draft 的 inherited = 上游的生成章，只到起点章为止
    const startChapter = upstream.chapters[1]!;
    const downstreamSession = await createSession(h, {
      name: "从副大纲继续",
      anchor: { kind: "draft", draft_id: upstream.id, chapter_id: startChapter.id },
    });
    const downstreamRound = seedRound(h, downstreamSession.id, "R9");
    const downstream = await api<{ draft: DeductionDraft }>(h, "POST", DRAFTS_PATH, {
      session_id: downstreamSession.id,
      candidate_id: downstreamRound.candidateIds[0]!,
      name: "下游副大纲",
    });
    expect(downstream.status).toBe(200);
    expect(downstream.data.draft.anchor).toEqual({
      kind: "draft",
      draft_id: upstream.id,
      chapter_id: startChapter.id,
    });

    const downstreamDetail = await api<DeductionDraftDetailRes>(h, "GET", `${DRAFTS_PATH}/${downstream.data.draft.id}`);
    expect(downstreamDetail.status).toBe(200);
    expect(downstreamDetail.data.inherited).toEqual({
      kind: "draft",
      nodes: upstream.chapters.slice(0, 2).map((chapter) => ({
        id: chapter.id,
        title: chapter.title,
        type: "chapter",
      })),
    });
    expect("broken" in downstreamDetail.data.inherited).toBe(false);

    const missing = await api(h, "GET", `${DRAFTS_PATH}/df-404`);
    expect(missing.status).toBe(404);
    expect(missing.error?.code).toBe("DEDUCTION_DRAFT_NOT_FOUND");
  });

  it("卷起点：inherited = 卷 + 末章（空卷只有卷）；卷缺失 / 软删 → broken", async () => {
    const h = await startNovelWorkspace();
    const session = await createSession(h, { name: "卷末推演", anchor: { kind: "volume", volume_id: "vol-1" } });
    const round = seedRound(h, session.id, "RV");
    const created = await api<{ draft: DeductionDraft }>(h, "POST", DRAFTS_PATH, {
      session_id: session.id,
      candidate_id: round.candidateIds[0]!,
      name: "卷末副大纲",
    });
    expect(created.status).toBe(200);
    expect(created.data.draft.anchor).toEqual({ kind: "volume", volume_id: "vol-1" }); // 原样拷贝
    const detail = await api<DeductionDraftDetailRes>(h, "GET", `${DRAFTS_PATH}/${created.data.draft.id}`);
    expect(detail.data.inherited).toEqual({
      kind: "outline",
      nodes: [
        { id: "vol-1", title: "第一卷", type: "volume" },
        { id: "ch-2", title: "第二章", type: "chapter" },
      ],
    });

    const emptySession = await createSession(h, { name: "空卷推演", anchor: { kind: "volume", volume_id: "vol-3" } });
    const emptyRound = seedRound(h, emptySession.id, "RE");
    const emptyDraft = await api<{ draft: DeductionDraft }>(h, "POST", DRAFTS_PATH, {
      session_id: emptySession.id,
      candidate_id: emptyRound.candidateIds[0]!,
      name: "空卷副大纲",
    });
    const emptyDetail = await api<DeductionDraftDetailRes>(h, "GET", `${DRAFTS_PATH}/${emptyDraft.data.draft.id}`);
    expect(emptyDetail.data.inherited).toEqual({
      kind: "outline",
      nodes: [{ id: "vol-3", title: "第三卷", type: "volume" }],
    });

    for (const [volumeId, note] of [
      ["vol-2", "卷已软删"],
      ["vol-404", "卷不存在"],
      ["ch-1", "不是卷"],
    ] as const) {
      const broken = createDeductionDraft(dbOf(h), {
        name: `坏卷锚点：${note}`,
        anchor: { kind: "volume", volume_id: volumeId },
        chapters: [{ id: `ch-broken-${volumeId}`, title: "孤儿生成章", summary: "" }],
      });
      const brokenDetail = await api<DeductionDraftDetailRes>(h, "GET", `${DRAFTS_PATH}/${broken.id}`);
      expect(brokenDetail.status, note).toBe(200);
      expect(brokenDetail.data.inherited, note).toEqual({ kind: "outline", nodes: [], broken: true });
    }
  });

  it("锚点破损不抛错：上游 draft 已删 / 起点章已 purge → 200 + broken + nodes 空", async () => {
    const h = await startNovelWorkspace();
    const upstream = createDeductionDraft(dbOf(h), {
      name: "会被删的上游",
      anchor: { kind: "outline", chapter_id: "ch-1" },
      chapters: [{ id: "ch-up1", title: "上游生成章", summary: "" }],
    });
    const orphan = createDeductionDraft(dbOf(h), {
      name: "锚在上游的下游",
      anchor: { kind: "draft", draft_id: upstream.id, chapter_id: "ch-up1" },
      chapters: [{ id: "ch-down1", title: "下游生成章", summary: "" }],
    });
    const purged = createDeductionDraft(dbOf(h), {
      name: "锚在已 purge 的章",
      anchor: { kind: "outline", chapter_id: "ch-404" },
      chapters: [{ id: "ch-ghost", title: "孤儿生成章", summary: "" }],
    });

    deleteDeductionDraft(dbOf(h), upstream.id); // 上游物理删（下游不级联删）

    const broken = await api<DeductionDraftDetailRes>(h, "GET", `${DRAFTS_PATH}/${orphan.id}`);
    expect(broken.status).toBe(200);
    expect(broken.data.inherited).toEqual({ kind: "draft", nodes: [], broken: true });
    expect(broken.data.draft.chapters.map((chapter) => chapter.id)).toEqual(["ch-down1"]); // 生成章照常可读

    const ghost = await api<DeductionDraftDetailRes>(h, "GET", `${DRAFTS_PATH}/${purged.id}`);
    expect(ghost.status).toBe(200);
    expect(ghost.data.inherited).toEqual({ kind: "outline", nodes: [], broken: true });
  });
});

describe("PATCH /deduction/drafts/:id", () => {
  it("改名 / 改章（部分合并）/ 删章（缺省即删）/ 空对象幂等 / 未知章 id 400", async () => {
    const h = await startNovelWorkspace();
    const session = await createSession(h, { name: "推演", anchor: { kind: "outline", chapter_id: "ch-1" } });
    const round = seedRound(h, session.id, "R1", { chapterCount: 2 });
    const created = await api<{ draft: DeductionDraft }>(h, "POST", DRAFTS_PATH, {
      session_id: session.id,
      candidate_id: round.candidateIds[0]!,
      name: "旧名",
    });
    const draft = created.data.draft;
    const [first, second] = draft.chapters as [DeductionDraft["chapters"][number], DeductionDraft["chapters"][number]];

    const renamed = await api<{ draft: DeductionDraft }>(h, "PATCH", `${DRAFTS_PATH}/${draft.id}`, { name: "新名" });
    expect(renamed.status).toBe(200);
    expectKeys(renamed.data.draft, DRAFT_KEYS);
    expect(renamed.data.draft.name).toBe("新名");
    expect(renamed.data.draft.chapters).toEqual(draft.chapters); // 章原样保留
    expect(renamed.data.draft.createdAt).toBe(draft.createdAt);

    // 改章：只传 title ⇒ summary 保留；顺序按请求数组
    const edited = await api<{ draft: DeductionDraft }>(h, "PATCH", `${DRAFTS_PATH}/${draft.id}`, {
      chapters: [{ id: second.id, title: "改过的第二章", function: CHAPTER_FUNCTIONS[2] }, { id: first.id }],
    });
    expect(edited.status).toBe(200);
    const chapters = edited.data.draft.chapters;
    expect(chapters.map((chapter) => chapter.id)).toEqual([second.id, first.id]);
    expect(chapters[0]!.title).toBe("改过的第二章");
    expect(chapters[0]!.summary).toBe(second.summary);
    expect(chapters[0]!.function).toBe(CHAPTER_FUNCTIONS[2]);
    expect(chapters[1]).toEqual(first);

    // 缺省的章 = 删除
    const trimmed = await api<{ draft: DeductionDraft }>(h, "PATCH", `${DRAFTS_PATH}/${draft.id}`, {
      chapters: [{ id: first.id }],
    });
    expect(trimmed.status).toBe(200);
    expect(trimmed.data.draft.chapters.map((chapter) => chapter.id)).toEqual([first.id]);

    // 空对象 = 幂等：不写库、updatedAt 不推进
    const noop = await api<{ draft: DeductionDraft }>(h, "PATCH", `${DRAFTS_PATH}/${draft.id}`, {});
    expect(noop.status).toBe(200);
    expect(noop.data.draft).toEqual(trimmed.data.draft);

    // 未知章 id → 400 且不写库
    const unknown = await api(h, "PATCH", `${DRAFTS_PATH}/${draft.id}`, {
      chapters: [{ id: first.id }, { id: "ch-404", title: "凭空一章" }],
    });
    expect(unknown.status).toBe(400);
    expect(unknown.error?.code).toBe("VALIDATION_ERROR");
    expect(getDeductionDraft(dbOf(h), draft.id)?.chapters.map((chapter) => chapter.id)).toEqual([first.id]);

    const missing = await api(h, "PATCH", `${DRAFTS_PATH}/df-404`, { name: "x" });
    expect(missing.status).toBe(404);
    expect(missing.error?.code).toBe("DEDUCTION_DRAFT_NOT_FOUND");
  });

  it("已提升的 draft 只读 → 400 DEDUCTION_DRAFT_PROMOTED（改名与改章都拒）", async () => {
    const h = await startNovelWorkspace();
    const session = await createSession(h, { name: "推演", anchor: { kind: "outline", chapter_id: "ch-1" } });
    const round = seedRound(h, session.id, "R1");
    const created = await api<{ draft: DeductionDraft }>(h, "POST", DRAFTS_PATH, {
      session_id: session.id,
      candidate_id: round.candidateIds[0]!,
      name: "将被提升",
    });
    const draft = created.data.draft;
    expect((await api(h, "POST", `${DRAFTS_PATH}/${draft.id}/promote`)).status).toBe(200);

    const renamed = await api(h, "PATCH", `${DRAFTS_PATH}/${draft.id}`, { name: "提升后改名" });
    expect(renamed.status).toBe(400);
    expect(renamed.error?.code).toBe("DEDUCTION_DRAFT_PROMOTED");

    const rechaptered = await api(h, "PATCH", `${DRAFTS_PATH}/${draft.id}`, {
      chapters: [{ id: draft.chapters[0]!.id, title: "提升后改章" }],
    });
    expect(rechaptered.status).toBe(400);
    expect(rechaptered.error?.code).toBe("DEDUCTION_DRAFT_PROMOTED");

    // 落库内容一字未动
    const row = getDeductionDraft(dbOf(h), draft.id);
    expect(row?.name).toBe("将被提升");
    expect(row?.chapters[0]!.title).toBe(draft.chapters[0]!.title);
  });
});

describe("DELETE /deduction/drafts/:id", () => {
  it("物理删；下游 draft 不级联删（锚点转破损）；重复删 404", async () => {
    const h = await startNovelWorkspace();
    const upstream = createDeductionDraft(dbOf(h), {
      name: "上游",
      anchor: { kind: "outline", chapter_id: "ch-1" },
      chapters: [{ id: "ch-up1", title: "上游生成章", summary: "" }],
    });
    const downstream = createDeductionDraft(dbOf(h), {
      name: "下游",
      anchor: { kind: "draft", draft_id: upstream.id, chapter_id: "ch-up1" },
      chapters: [{ id: "ch-down1", title: "下游生成章", summary: "" }],
    });

    const deleted = await api<{ deleted: true }>(h, "DELETE", `${DRAFTS_PATH}/${upstream.id}`);
    expect(deleted.status).toBe(200);
    expect(deleted.data).toEqual({ deleted: true });
    expect(getDeductionDraft(dbOf(h), upstream.id)).toBeNull();
    expect(getDeductionDraft(dbOf(h), downstream.id)?.name).toBe("下游");

    const broken = await api<DeductionDraftDetailRes>(h, "GET", `${DRAFTS_PATH}/${downstream.id}`);
    expect(broken.data.inherited.broken).toBe(true);

    const again = await api(h, "DELETE", `${DRAFTS_PATH}/${upstream.id}`);
    expect(again.status).toBe(404);
    expect(again.error?.code).toBe("DEDUCTION_DRAFT_NOT_FOUND");
  });
});

describe("POST /deduction/drafts/:id/promote", () => {
  /** 建一份「起点 = ch-1」的 draft，返回 { draft, chapterIds } */
  async function seedDraftFromCh1(h: ServerHandle, name: string, chapterCount = 2): Promise<DeductionDraft> {
    const session = await createSession(h, { name: `${name} 推演`, anchor: { kind: "outline", chapter_id: "ch-1" } });
    const round = seedRound(h, session.id, name, { chapterCount });
    const created = await api<{ draft: DeductionDraft }>(h, "POST", DRAFTS_PATH, {
      session_id: session.id,
      candidate_id: round.candidateIds[0]!,
      name,
    });
    expect(created.status, "前置：建 draft 200").toBe(200);
    return created.data.draft;
  }

  it("单份 draft：纯追加到起点章之后（卷 children 顺序 + 章 id 原样 + 结构化字段进 data）", async () => {
    const h = await startNovelWorkspace();
    const session = await createSession(h, { name: "推演", anchor: { kind: "outline", chapter_id: "ch-1" } });
    const round = insertDeductionRound(dbOf(h), {
      sessionId: session.id,
      params: params(),
      candidates: [
        {
          label: "走向一",
          chapters: [
            { title: "生成一", summary: "摘要一", function: CHAPTER_FUNCTIONS[1], tension: CHAPTER_TENSIONS[2] },
            { title: "生成二", summary: "", tags: ["主线"] },
          ],
        },
        { label: "走向二", chapters: [{ title: "丙", summary: "" }] },
        { label: "走向三", chapters: [{ title: "丁", summary: "" }] },
      ],
    });
    const created = await api<{ draft: DeductionDraft }>(h, "POST", DRAFTS_PATH, {
      session_id: session.id,
      candidate_id: round.candidates[0]!.id,
      name: "待提升",
    });
    const draft = created.data.draft;
    const [one, two] = draft.chapters as [DeductionDraft["chapters"][number], DeductionDraft["chapters"][number]];

    const promoted = await api<DeductionPromoteRes>(h, "POST", `${DRAFTS_PATH}/${draft.id}/promote`);
    expect(promoted.status).toBe(200);
    expectKeys(promoted.data, PROMOTE_KEYS);
    expect(promoted.data.alreadyPromoted).toBe(false);
    expect(promoted.data.promoted).toHaveLength(1);
    const entry = promoted.data.promoted[0]!;
    expectKeys(entry, PROMOTED_ENTRY_KEYS);
    expect(entry).toEqual({
      draftId: draft.id,
      name: "待提升",
      createdNodeIds: [one.id, two.id], // 章 id 原样落地
      volumeId: "vol-1", // = 起点章所属卷
    });
    expect(promoted.data.nodes.map((node) => node.id)).toEqual([one.id, two.id]);
    expect(promoted.data.nodes.every((node) => node.type === "chapter")).toBe(true);

    const tree = readOutlineFile(rootOf(h));
    // 落地位置 = 起点章之后（同卷），既有章不软删、顺序不变
    expect(chapterIdsOf(tree, "vol-1")).toEqual(["ch-1", one.id, two.id, "ch-2"]);
    const landedOne = findOutlineNode(tree, one.id) as OutlineFileChapter;
    expect(landedOne.title).toBe("生成一");
    expect(landedOne.summary).toBe("摘要一");
    expect(landedOne.data).toEqual({ function: CHAPTER_FUNCTIONS[1], tension: CHAPTER_TENSIONS[2] });
    expect(landedOne.children).toEqual([]); // 章要能挂场景
    const landedTwo = findOutlineNode(tree, two.id) as OutlineFileChapter;
    expect(landedTwo.summary).toBeUndefined(); // 空摘要不落键
    expect(landedTwo.data).toEqual({ tags: ["主线"] });

    // 提升后 draft 冻结（promotedAt 非空）
    expect(getDeductionDraft(dbOf(h), draft.id)?.promoted_at).not.toBeNull();
  });

  it("链式：上游未提升 ⇒ 一起落地，链首在前（含上游的连带清单）", async () => {
    const h = await startNovelWorkspace();
    const upstream = await seedDraftFromCh1(h, "上游", 2);
    const startChapter = upstream.chapters[1]!;
    const downstreamSession = await createSession(h, {
      name: "从上游继续",
      anchor: { kind: "draft", draft_id: upstream.id, chapter_id: startChapter.id },
    });
    const downstreamRound = seedRound(h, downstreamSession.id, "下游", { chapterCount: 1 });
    const downstream = await api<{ draft: DeductionDraft }>(h, "POST", DRAFTS_PATH, {
      session_id: downstreamSession.id,
      candidate_id: downstreamRound.candidateIds[0]!,
      name: "下游",
    });
    const tail = downstream.data.draft;

    const promoted = await api<DeductionPromoteRes>(h, "POST", `${DRAFTS_PATH}/${tail.id}/promote`);
    expect(promoted.status).toBe(200);
    expect(promoted.data.promoted.map((one) => one.draftId)).toEqual([upstream.id, tail.id]); // 链首 → 链尾
    expect(promoted.data.promoted.map((one) => one.name)).toEqual(["上游", "下游"]);
    expect(promoted.data.promoted.every((one) => one.volumeId === "vol-1")).toBe(true);
    expect(promoted.data.promoted[0]!.createdNodeIds).toEqual(upstream.chapters.map((chapter) => chapter.id));
    expect(promoted.data.promoted[1]!.createdNodeIds).toEqual(tail.chapters.map((chapter) => chapter.id));

    const tree = readOutlineFile(rootOf(h));
    expect(chapterIdsOf(tree, "vol-1")).toEqual([
      "ch-1",
      ...upstream.chapters.map((chapter) => chapter.id),
      ...tail.chapters.map((chapter) => chapter.id),
      "ch-2",
    ]);
    // 两份 draft 都被标记为已提升
    expect(getDeductionDraft(dbOf(h), upstream.id)?.promoted_at).not.toBeNull();
    expect(getDeductionDraft(dbOf(h), tail.id)?.promoted_at).not.toBeNull();
  });

  it("中断重试：树里已有部分章 ⇒ 只补缺的、不重复插章，最后补置 promoted_at", async () => {
    const h = await startNovelWorkspace();
    const draft = createDeductionDraft(dbOf(h), {
      name: "半截落地",
      anchor: { kind: "outline", chapter_id: "ch-1" },
      chapters: [
        { id: "ch-half1", title: "已写进树的第一章", summary: "" },
        { id: "ch-half2", title: "还没写进去的第二章", summary: "" },
      ],
    });
    // 模拟「一次写之后、promoted_at 之前」的中断：只有第一章在树上
    insertChaptersInto(rootOf(h), "vol-1", "ch-1", [
      { id: "ch-half1", type: "chapter", title: "已写进树的第一章", updated_at: T0, children: [] },
    ]);

    const promoted = await api<DeductionPromoteRes>(h, "POST", `${DRAFTS_PATH}/${draft.id}/promote`);
    expect(promoted.status).toBe(200);
    expect(promoted.data.alreadyPromoted).toBe(false);
    // 落地清单 = 「章 id 在树里存在的那些」（本次补写的 + 之前已写的），与幂等命中同一把尺子
    expect(promoted.data.promoted[0]!.createdNodeIds).toEqual(["ch-half1", "ch-half2"]);
    expect(promoted.data.nodes.map((node) => node.id)).toEqual(["ch-half1", "ch-half2"]);

    const tree = readOutlineFile(rootOf(h));
    expect(chapterIdsOf(tree, "vol-1")).toEqual(["ch-1", "ch-half1", "ch-half2", "ch-2"]); // 无重复、链序不断档
    expect(getDeductionDraft(dbOf(h), draft.id)?.promoted_at).not.toBeNull();
  });

  it("已提升再调：alreadyPromoted = true，树与库都不再写", async () => {
    const h = await startNovelWorkspace();
    const draft = await seedDraftFromCh1(h, "提升一次", 2);
    expect((await api(h, "POST", `${DRAFTS_PATH}/${draft.id}/promote`)).status).toBe(200);
    const treeBefore = readOutlineFile(rootOf(h));
    const rowBefore = getDeductionDraft(dbOf(h), draft.id)!;

    const again = await api<DeductionPromoteRes>(h, "POST", `${DRAFTS_PATH}/${draft.id}/promote`);
    expect(again.status).toBe(200);
    expect(again.data.alreadyPromoted).toBe(true);
    expect(again.data.promoted).toHaveLength(1);
    expect(again.data.promoted[0]).toEqual({
      draftId: draft.id,
      name: draft.name,
      createdNodeIds: draft.chapters.map((chapter) => chapter.id),
      volumeId: "vol-1",
    });
    expect(again.data.nodes.map((node) => node.id)).toEqual(draft.chapters.map((chapter) => chapter.id));

    expect(readOutlineFile(rootOf(h))).toEqual(treeBefore); // 树一字未动
    expect(getDeductionDraft(dbOf(h), draft.id)).toEqual(rowBefore); // promoted_at 不被改写
  });

  it("卷锚点：追加到该卷 children 末尾（提升前的既有章保持在前）；空卷落卷首", async () => {
    const h = await startNovelWorkspace();
    const session = await createSession(h, { name: "卷末推演", anchor: { kind: "volume", volume_id: "vol-1" } });
    const round = seedRound(h, session.id, "V1", { chapterCount: 2 });
    const created = await api<{ draft: DeductionDraft }>(h, "POST", DRAFTS_PATH, {
      session_id: session.id,
      candidate_id: round.candidateIds[0]!,
      name: "卷末待提升",
    });
    const draft = created.data.draft;
    const [one, two] = draft.chapters;

    // 提升前作者又给该卷写了新章：卷末移动，提升必须追加到当时的卷末
    insertChaptersInto(rootOf(h), "vol-1", "ch-2", [
      { id: "ch-new", type: "chapter", title: "提升前新写", updated_at: T0, children: [] },
    ]);

    const promoted = await api<DeductionPromoteRes>(h, "POST", `${DRAFTS_PATH}/${draft.id}/promote`);
    expect(promoted.status).toBe(200);
    expect(promoted.data.promoted[0]!.volumeId).toBe("vol-1");
    expect(promoted.data.nodes.map((node) => node.id)).toEqual([one!.id, two!.id]);
    expect(chapterIdsOf(readOutlineFile(rootOf(h)), "vol-1")).toEqual(["ch-1", "ch-2", "ch-new", one!.id, two!.id]);

    // 空卷：生成的章落卷首
    const emptySession = await createSession(h, { name: "空卷推演", anchor: { kind: "volume", volume_id: "vol-3" } });
    const emptyRound = seedRound(h, emptySession.id, "V2");
    const emptyDraft = await api<{ draft: DeductionDraft }>(h, "POST", DRAFTS_PATH, {
      session_id: emptySession.id,
      candidate_id: emptyRound.candidateIds[0]!,
      name: "空卷待提升",
    });
    const emptyPromoted = await api<DeductionPromoteRes>(h, "POST", `${DRAFTS_PATH}/${emptyDraft.data.draft.id}/promote`);
    expect(emptyPromoted.status).toBe(200);
    expect(emptyPromoted.data.promoted[0]!.volumeId).toBe("vol-3");
    expect(chapterIdsOf(readOutlineFile(rootOf(h)), "vol-3")).toEqual(
      emptyDraft.data.draft.chapters.map((chapter) => chapter.id),
    );
  });

  it("卷锚点的下游链：上游未提升 ⇒ 一起追加到卷末，链首在前", async () => {
    const h = await startNovelWorkspace();
    const upstreamSession = await createSession(h, {
      name: "卷末上游",
      anchor: { kind: "volume", volume_id: "vol-1" },
    });
    const upstreamRound = seedRound(h, upstreamSession.id, "VU", { chapterCount: 2 });
    const upstreamCreated = await api<{ draft: DeductionDraft }>(h, "POST", DRAFTS_PATH, {
      session_id: upstreamSession.id,
      candidate_id: upstreamRound.candidateIds[0]!,
      name: "上游卷末",
    });
    const upstream = upstreamCreated.data.draft;

    const downstreamSession = await createSession(h, {
      name: "从上游继续",
      anchor: { kind: "draft", draft_id: upstream.id, chapter_id: upstream.chapters[0]!.id },
    });
    const downstreamRound = seedRound(h, downstreamSession.id, "VD");
    const downstreamCreated = await api<{ draft: DeductionDraft }>(h, "POST", DRAFTS_PATH, {
      session_id: downstreamSession.id,
      candidate_id: downstreamRound.candidateIds[0]!,
      name: "下游",
    });
    const downstream = downstreamCreated.data.draft;

    const promoted = await api<DeductionPromoteRes>(h, "POST", `${DRAFTS_PATH}/${downstream.id}/promote`);
    expect(promoted.status).toBe(200);
    expect(promoted.data.promoted.map((one) => one.draftId)).toEqual([upstream.id, downstream.id]);
    expect(promoted.data.promoted.every((one) => one.volumeId === "vol-1")).toBe(true);
    expect(chapterIdsOf(readOutlineFile(rootOf(h)), "vol-1")).toEqual([
      "ch-1",
      "ch-2",
      ...upstream.chapters.map((chapter) => chapter.id),
      ...downstream.chapters.map((chapter) => chapter.id),
    ]);
  });

  it("卷锚点破损：卷已软删 → 409；卷不存在 / 不是卷 → 400；都不写半截", async () => {
    const h = await startNovelWorkspace();
    const treeBefore = readOutlineFile(rootOf(h));
    const cases = [
      { volumeId: "vol-2", code: "OUTLINE_ANCESTOR_DELETED", status: 409, note: "卷已软删" },
      { volumeId: "vol-404", code: "DEDUCTION_ANCHOR_BROKEN", status: 400, note: "卷不存在" },
      { volumeId: "ch-1", code: "DEDUCTION_ANCHOR_BROKEN", status: 400, note: "不是卷" },
    ] as const;
    for (const one of cases) {
      const draft = createDeductionDraft(dbOf(h), {
        name: `坏卷锚点：${one.note}`,
        anchor: { kind: "volume", volume_id: one.volumeId },
        chapters: [{ id: `ch-bad-${one.volumeId}`, title: "孤儿生成章", summary: "" }],
      });
      const res = await api(h, "POST", `${DRAFTS_PATH}/${draft.id}/promote`);
      expect(res.status, one.note).toBe(one.status);
      expect(res.error?.code, one.note).toBe(one.code);
      expect(getDeductionDraft(dbOf(h), draft.id)?.promoted_at, one.note).toBeNull();
    }
    expect(readOutlineFile(rootOf(h))).toEqual(treeBefore);
  });

  it("锚点破损 → 400 DEDUCTION_ANCHOR_BROKEN 且不写半截；卷已软删 → 409；draft 不存在 → 404", async () => {
    const h = await startNovelWorkspace();
    const treeBefore = readOutlineFile(rootOf(h));

    // ① 上游 draft 已删
    const upstream = createDeductionDraft(dbOf(h), {
      name: "会被删的上游",
      anchor: { kind: "outline", chapter_id: "ch-1" },
      chapters: [{ id: "ch-up1", title: "上游生成章", summary: "" }],
    });
    const orphan = createDeductionDraft(dbOf(h), {
      name: "锚在上游",
      anchor: { kind: "draft", draft_id: upstream.id, chapter_id: "ch-up1" },
      chapters: [{ id: "ch-down1", title: "下游生成章", summary: "" }],
    });
    deleteDeductionDraft(dbOf(h), upstream.id);
    const broken = await api(h, "POST", `${DRAFTS_PATH}/${orphan.id}/promote`);
    expect(broken.status).toBe(400);
    expect(broken.error?.code).toBe("DEDUCTION_ANCHOR_BROKEN");

    // ② 起点章已 purge（锚点指向不存在的章）
    const ghost = createDeductionDraft(dbOf(h), {
      name: "锚在已 purge 的章",
      anchor: { kind: "outline", chapter_id: "ch-404" },
      chapters: [{ id: "ch-ghost", title: "孤儿生成章", summary: "" }],
    });
    const ghostPromote = await api(h, "POST", `${DRAFTS_PATH}/${ghost.id}/promote`);
    expect(ghostPromote.status).toBe(400);
    expect(ghostPromote.error?.code).toBe("DEDUCTION_ANCHOR_BROKEN");

    // ③ 起点所在卷已软删 → 409（与 restore 同码：祖先不可见，先还原）
    const deletedVolume = createDeductionDraft(dbOf(h), {
      name: "锚在软删卷里",
      anchor: { kind: "outline", chapter_id: "ch-9" },
      chapters: [{ id: "ch-vol2", title: "第二卷的生成章", summary: "" }],
    });
    const ancestorDeleted = await api(h, "POST", `${DRAFTS_PATH}/${deletedVolume.id}/promote`);
    expect(ancestorDeleted.status).toBe(409);
    expect(ancestorDeleted.error?.code).toBe("OUTLINE_ANCESTOR_DELETED");

    // 三次失败都没写半截：树不变、三份 draft 都还没标已提升
    expect(readOutlineFile(rootOf(h))).toEqual(treeBefore);
    for (const id of [orphan.id, ghost.id, deletedVolume.id]) {
      expect(getDeductionDraft(dbOf(h), id)?.promoted_at).toBeNull();
    }

    const missing = await api(h, "POST", `${DRAFTS_PATH}/df-404/promote`);
    expect(missing.status).toBe(404);
    expect(missing.error?.code).toBe("DEDUCTION_DRAFT_NOT_FOUND");
  });
});