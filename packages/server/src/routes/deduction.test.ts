// 推演会话 REST 端点测试：/api/v1/deduction/sessions 六个端点（2026-11）
//
// **形态：经 `startServer` 装配真实 app**（不是手搭 Hono）——前置守卫 `requireKind("novel")` 的挂载点
// 只在 `index.ts` 一处，手搭 app 会漏掉「index.ts 少挂一组 / 守卫写在 app.route 之后」这类缺陷
// （同 practice.test.ts / kind-guard.test.ts 口径）。断言全部落在真 HTTP 响应上：
// 状态码 + **与 `docs/api/140-api-deduction.md` 逐字对齐的字段名键集**。
//
// 判据覆盖：① 列表空态 ② 三种 anchor 的成功路径（`outline` 起点章 / `draft` 生成章 / `volume` 卷末）
// ③ 起点四种失败（不存在 / 已软删 / 祖先软删 / 不是章）+ `draft` 两种失败（不存在 404 / 章不属于 400）
// ④ 详情含轮次（升序、`parentCandidateId` 成树、`params` 原样回显）⑤ 列表 `roundCount`
// ⑥ 改名（推进 `updatedAt`、空对象幂等、空名 400）⑦ 删除（连同轮次、不级联 draft、重复删 404）
// ⑧ select（成功 / 非末轮 400 / 候选不属于该轮 400 / 跨推演的轮次 id 400）。
//
// 轮次一律用 K2 的查询函数直接写（`insertDeductionRound`）——不经 chat 链路（那属 K5b）。
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  DeductionAnchor,
  DeductionParams,
  DeductionRound,
  DeductionSession,
  DeductionSessionDetailRes,
  DeductionSessionsRes,
  DeductionSelectRes,
  OutlineFileTree,
} from "@whispering233/ai-editor-shared";
import {
  SCHEMA_VERSION,
  type Db,
  closeDatabase,
  createDeductionDraft,
  getDeductionSession,
  insertDeductionRound,
  listDeductionDrafts,
  listDeductionRounds,
  openDatabase,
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

/** 文档逐字给定的字段名键集（键集断言 = 响应字段名与 140 文档一字不差） */
const SESSION_KEYS = ["anchor", "createdAt", "id", "name", "roundCount", "updatedAt"];
const ROUND_KEYS = ["candidates", "createdAt", "id", "parentCandidateId", "params", "selectedCandidateId"];
const DETAIL_KEYS = ["rounds", "session"];

/** 一轮的最小合法参数（`labels` 三格 null = 让 AI 自定） */
function params(chapterCount = 1): DeductionParams {
  return { chapter_count: chapterCount, labels: [null, null, null] };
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
 * 小说工作区 fixture（起点校验覆盖四种失败所需的形状）：
 * - `vol-1` 正常卷：`ch-1` / `ch-2` 正常章、`ch-3` **已软删**章
 * - `vol-2` **已软删**卷：`ch-9` 本身未删但**祖先链软删**
 * - `vol-3` 正常卷：`ch-4`（其下 `sc-1` 场景，用于「不是章」）
 * - `vol-4` 正常空卷（卷末 = 卷首，验卷锚点的空卷路径）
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
          { id: "ch-3", type: "chapter", title: "第三章", updated_at: T0, deleted: true, deleted_at: T0 },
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
      {
        id: "vol-3",
        type: "volume",
        title: "第三卷",
        updated_at: T0,
        children: [
          {
            id: "ch-4",
            type: "chapter",
            title: "第四章",
            updated_at: T0,
            children: [{ id: "sc-1", type: "scene", title: "场景", updated_at: T0 }],
          },
        ],
      },
      { id: "vol-4", type: "volume", title: "第四卷", updated_at: T0, children: [] },
    ],
  };
}

/** 建小说工作区（三文件落盘）并以该目录为创作根启动真实服务 */
async function startNovelWorkspace(): Promise<ServerHandle> {
  const dir = makeTmpDir("ai-editor-deduction-");
  tmpDirs.push(dir);
  writeProjectFile(dir, {
    id: "proj-novel-1",
    name: "推演测试书",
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

const SESSIONS_PATH = "/api/v1/deduction/sessions";

/** 建推演（多数用例的前置）；返回新建响应 data.session */
async function createSession(
  handle: ServerHandle,
  input: { name: string; anchor: DeductionAnchor },
): Promise<DeductionSession> {
  const res = await api<{ session: DeductionSession }>(handle, "POST", SESSIONS_PATH, input);
  expect(res.status, "前置：建推演 200").toBe(200);
  return res.data.session;
}

/** 直接落一轮（不走 chat）：返回 db 层行（含生成的候选 id，供后续轮次当 parent） */
function seedRound(
  handle: ServerHandle,
  sessionId: string,
  parentCandidateId?: string,
): { id: string; candidateIds: string[] } {
  const row = insertDeductionRound(dbOf(handle), {
    sessionId,
    ...(parentCandidateId === undefined ? {} : { parentCandidateId }),
    params: params(),
    candidates: [
      { label: "走向一", chapters: [{ title: "章一", summary: "摘要一" }] },
      { label: "走向二", chapters: [{ title: "章二", summary: "摘要二" }] },
      { label: "走向三", chapters: [{ title: "章三", summary: "摘要三" }] },
    ],
  });
  return { id: row.id, candidateIds: row.candidates.map((candidate) => candidate.id) };
}

beforeEach(() => {
  originalHome = process.env.HOME;
  originalUserProfile = process.env.USERPROFILE;
  homeDir = makeTmpDir("ai-editor-deduction-home-");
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

describe("GET/POST /deduction/sessions", () => {
  it("空态列表 + 新建（outline 起点）：字段名逐字对齐、roundCount = 0", async () => {
    const h = await startNovelWorkspace();

    const empty = await api<DeductionSessionsRes>(h, "GET", SESSIONS_PATH);
    expect(empty.status).toBe(200);
    expect(empty.data).toEqual({ sessions: [] });

    const created = await api<{ session: DeductionSession }>(h, "POST", SESSIONS_PATH, {
      name: "  起点推演 ", // 名字 trim 后落库
      anchor: { kind: "outline", chapter_id: "ch-1" },
    });
    expect(created.status).toBe(200);
    expectKeys(created.data, ["session"]);
    const session = created.data.session;
    expectKeys(session, SESSION_KEYS);
    expect(session.id.startsWith("dd-")).toBe(true);
    expect(session.name).toBe("起点推演");
    expect(session.anchor).toEqual({ kind: "outline", chapter_id: "ch-1" });
    expect(session.roundCount).toBe(0);
    expect(session.createdAt).toBe(session.updatedAt);

    const list = await api<DeductionSessionsRes>(h, "GET", SESSIONS_PATH);
    expectKeys(list.data, ["sessions"]);
    expect(list.data.sessions).toHaveLength(1);
    expectKeys(list.data.sessions[0], SESSION_KEYS, "列表项 = 会话同一形状");
    expect(list.data.sessions[0]).toEqual(session);
  });

  it("outline 起点四种失败：不存在 / 已软删 / 祖先链软删 / 不是章 → 400 OUTLINE_NODE_NOT_FOUND", async () => {
    const h = await startNovelWorkspace();
    const cases = [
      { chapter_id: "ch-404", note: "不存在" },
      { chapter_id: "ch-3", note: "章已软删" },
      { chapter_id: "ch-9", note: "祖先卷已软删" },
      { chapter_id: "sc-1", note: "起点不是章（场景）" },
      { chapter_id: "vol-1", note: "起点不是章（卷）" },
    ];
    for (const one of cases) {
      const res = await api(h, "POST", SESSIONS_PATH, {
        name: "起点校验",
        anchor: { kind: "outline", chapter_id: one.chapter_id },
      });
      expect(res.status, one.note).toBe(400);
      expect(res.error?.code, one.note).toBe("OUTLINE_NODE_NOT_FOUND");
    }
    // 一枚都没落库
    expect((await api<DeductionSessionsRes>(h, "GET", SESSIONS_PATH)).data.sessions).toEqual([]);
  });

  it("draft 起点：生成章成功 / 副大纲不存在 404 / 章不属于该副大纲 400", async () => {
    const h = await startNovelWorkspace();
    const draft = createDeductionDraft(dbOf(h), {
      name: "上游副大纲",
      anchor: { kind: "outline", chapter_id: "ch-1" },
      chapters: [{ id: "ch-d1", title: "生成章一", summary: "" }],
    });

    const ok = await api<{ session: DeductionSession }>(h, "POST", SESSIONS_PATH, {
      name: "从副大纲继续",
      anchor: { kind: "draft", draft_id: draft.id, chapter_id: "ch-d1" },
    });
    expect(ok.status).toBe(200);
    expect(ok.data.session.anchor).toEqual({ kind: "draft", draft_id: draft.id, chapter_id: "ch-d1" });

    const missingDraft = await api(h, "POST", SESSIONS_PATH, {
      name: "坏起点",
      anchor: { kind: "draft", draft_id: "df-404", chapter_id: "ch-d1" },
    });
    expect(missingDraft.status).toBe(404);
    expect(missingDraft.error?.code).toBe("DEDUCTION_DRAFT_NOT_FOUND");

    const wrongChapter = await api(h, "POST", SESSIONS_PATH, {
      name: "坏起点",
      anchor: { kind: "draft", draft_id: draft.id, chapter_id: "ch-1" }, // 主大纲的章，不在该 draft 里
    });
    expect(wrongChapter.status).toBe(400);
    expect(wrongChapter.error?.code).toBe("VALIDATION_ERROR");

    // 空名 / 缺字段 → schema 层 400（`name` 空串 = 校验失败，不落库）
    const emptyName = await api(h, "POST", SESSIONS_PATH, {
      name: "   ",
      anchor: { kind: "outline", chapter_id: "ch-1" },
    });
    expect(emptyName.status).toBe(400);
    expect(emptyName.error?.code).toBe("VALIDATION_ERROR");
    const noAnchor = await api(h, "POST", SESSIONS_PATH, { name: "缺起点" });
    expect(noAnchor.status).toBe(400);
    expect(noAnchor.error?.code).toBe("VALIDATION_ERROR");
  });

  it("volume 起点：非空卷 / 空卷成功；卷不存在或软删 400 OUTLINE_NODE_NOT_FOUND；非卷 400 VALIDATION_ERROR", async () => {
    const h = await startNovelWorkspace();

    for (const [volumeId, note] of [
      ["vol-1", "非空卷 卷末"],
      ["vol-4", "空卷 卷首"],
    ] as const) {
      const created = await api<{ session: DeductionSession }>(h, "POST", SESSIONS_PATH, {
        name: `从${note}开始`,
        anchor: { kind: "volume", volume_id: volumeId },
      });
      expect(created.status, note).toBe(200);
      expect(created.data.session.anchor, note).toEqual({ kind: "volume", volume_id: volumeId });
    }

    const missing = await api(h, "POST", SESSIONS_PATH, {
      name: "坏起点",
      anchor: { kind: "volume", volume_id: "vol-404" },
    });
    expect(missing.status).toBe(400);
    expect(missing.error?.code).toBe("OUTLINE_NODE_NOT_FOUND");

    const deleted = await api(h, "POST", SESSIONS_PATH, {
      name: "坏起点",
      anchor: { kind: "volume", volume_id: "vol-2" }, // 已软删卷
    });
    expect(deleted.status).toBe(400);
    expect(deleted.error?.code).toBe("OUTLINE_NODE_NOT_FOUND");

    const notVolume = await api(h, "POST", SESSIONS_PATH, {
      name: "坏起点",
      anchor: { kind: "volume", volume_id: "ch-1" },
    });
    expect(notVolume.status).toBe(400);
    expect(notVolume.error?.code).toBe("VALIDATION_ERROR");

    // 两次成功落库、三次失败一枚没落库
    expect((await api<DeductionSessionsRes>(h, "GET", SESSIONS_PATH)).data.sessions).toHaveLength(2);
  });
});

describe("GET/PATCH/DELETE /deduction/sessions/:id", () => {
  it("详情：整棵树一次返回（轮次升序、parentCandidateId 成树、params 原样回显）；roundCount 一致", async () => {
    const h = await startNovelWorkspace();
    const session = await createSession(h, { name: "树", anchor: { kind: "outline", chapter_id: "ch-2" } });
    const root = seedRound(h, session.id);
    const child = seedRound(h, session.id, root.candidateIds[0]!);

    const detail = await api<DeductionSessionDetailRes>(h, "GET", `${SESSIONS_PATH}/${session.id}`);
    expect(detail.status).toBe(200);
    expectKeys(detail.data, DETAIL_KEYS);
    expectKeys(detail.data.session, SESSION_KEYS, "详情 session = 会话同一形状（含 roundCount）");
    expect(detail.data.session.roundCount).toBe(2);
    expect(detail.data.rounds).toHaveLength(2);

    const rounds = detail.data.rounds;
    expect(rounds.map((round) => round.id)).toEqual([root.id, child.id]); // 按 createdAt 升序（同毫秒按写入序）
    rounds.forEach((round) => expectKeys(round, ROUND_KEYS, "轮次字段 = 文档形状"));
    const [first, second] = rounds as [DeductionRound, DeductionRound];
    expect(first.parentCandidateId).toBeNull();
    expect(second.parentCandidateId).toBe(root.candidateIds[0]);
    expect(first.params).toEqual(params());
    expect(first.selectedCandidateId).toBeNull(); // 未选 = null（字段恒在）
    expect(first.candidates.map((candidate) => candidate.ord)).toEqual([0, 1, 2]);
    expect(first.candidates[0]!.chapters[0]!.ord).toBe(0);

    const list = await api<DeductionSessionsRes>(h, "GET", SESSIONS_PATH);
    expect(list.data.sessions[0]!.roundCount).toBe(2);

    const missing = await api(h, "GET", `${SESSIONS_PATH}/dd-404`);
    expect(missing.status).toBe(404);
    expect(missing.error?.code).toBe("DEDUCTION_SESSION_NOT_FOUND");
  });

  it("改名：推进 updatedAt 且 roundCount 不变；空对象幂等；空名 400；不存在 404", async () => {
    const h = await startNovelWorkspace();
    const session = await createSession(h, { name: "旧名", anchor: { kind: "outline", chapter_id: "ch-1" } });
    seedRound(h, session.id);

    const patched = await api<{ session: DeductionSession }>(h, "PATCH", `${SESSIONS_PATH}/${session.id}`, {
      name: "新名",
    });
    expect(patched.status).toBe(200);
    expectKeys(patched.data.session, SESSION_KEYS);
    expect(patched.data.session.name).toBe("新名");
    expect(patched.data.session.roundCount).toBe(1);
    expect(patched.data.session.createdAt).toBe(session.createdAt);
    expect(patched.data.session.updatedAt >= session.updatedAt).toBe(true); // 推进（同毫秒不判不等）

    // 空对象 = 幂等：不写库、updatedAt 不推进
    const noop = await api<{ session: DeductionSession }>(h, "PATCH", `${SESSIONS_PATH}/${session.id}`, {});
    expect(noop.status).toBe(200);
    expect(noop.data.session.updatedAt).toBe(patched.data.session.updatedAt);
    expect(noop.data.session.name).toBe("新名");

    const emptyName = await api(h, "PATCH", `${SESSIONS_PATH}/${session.id}`, { name: "  " });
    expect(emptyName.status).toBe(400);
    expect(emptyName.error?.code).toBe("VALIDATION_ERROR");

    const missing = await api(h, "PATCH", `${SESSIONS_PATH}/dd-404`, { name: "x" });
    expect(missing.status).toBe(404);
    expect(missing.error?.code).toBe("DEDUCTION_SESSION_NOT_FOUND");
  });

  it("删除：连同轮次物理删；不级联删副大纲；重复删 404", async () => {
    const h = await startNovelWorkspace();
    const session = await createSession(h, { name: "待删", anchor: { kind: "outline", chapter_id: "ch-1" } });
    seedRound(h, session.id);
    seedRound(h, session.id);
    createDeductionDraft(dbOf(h), {
      name: "同书的副大纲",
      anchor: { kind: "outline", chapter_id: "ch-1" },
      chapters: [{ id: "ch-d1", title: "生成章", summary: "" }],
    });

    const deleted = await api<{ deleted: true }>(h, "DELETE", `${SESSIONS_PATH}/${session.id}`);
    expect(deleted.status).toBe(200);
    expect(deleted.data).toEqual({ deleted: true });
    expect(getDeductionSession(dbOf(h), session.id)).toBeNull();
    expect(listDeductionRounds(dbOf(h), session.id)).toEqual([]); // 轮次一并删
    expect(listDeductionDrafts(dbOf(h))).toHaveLength(1); // 副大纲不级联删

    const again = await api(h, "DELETE", `${SESSIONS_PATH}/${session.id}`);
    expect(again.status).toBe(404);
    expect(again.error?.code).toBe("DEDUCTION_SESSION_NOT_FOUND");
  });
});

describe("POST /deduction/sessions/:id/select", () => {
  it("末轮可改选中（同轮多次取最后一次）；非末轮 400；候选不属于该轮 400；跨推演的轮次 id 400", async () => {
    const h = await startNovelWorkspace();
    const session = await createSession(h, { name: "选中", anchor: { kind: "outline", chapter_id: "ch-1" } });
    const root = seedRound(h, session.id);
    const child = seedRound(h, session.id, root.candidateIds[0]!);
    const selectPath = (sessionId: string): string => `${SESSIONS_PATH}/${sessionId}/select`;

    // 末轮成功：字段名 = 文档（`{ round: { id, selectedCandidateId } }`）
    const selected = await api<DeductionSelectRes>(h, "POST", selectPath(session.id), {
      round_id: child.id,
      candidate_id: child.candidateIds[1]!,
    });
    expect(selected.status).toBe(200);
    expectKeys(selected.data, ["round"]);
    expectKeys(selected.data.round, ["id", "selectedCandidateId"]);
    expect(selected.data.round).toEqual({ id: child.id, selectedCandidateId: child.candidateIds[1] });

    // 同轮再选：最后一次覆盖
    const reselected = await api<DeductionSelectRes>(h, "POST", selectPath(session.id), {
      round_id: child.id,
      candidate_id: child.candidateIds[2]!,
    });
    expect(reselected.status).toBe(200);
    const detail = await api<DeductionSessionDetailRes>(h, "GET", `${SESSIONS_PATH}/${session.id}`);
    expect(detail.data.rounds[1]!.selectedCandidateId).toBe(child.candidateIds[2]);

    // 非末轮（根轮已有下游轮次）→ 400：改它会让下游成为树上不可达的分支
    const nonLeaf = await api(h, "POST", selectPath(session.id), {
      round_id: root.id,
      candidate_id: root.candidateIds[1]!,
    });
    expect(nonLeaf.status).toBe(400);
    expect(nonLeaf.error?.code).toBe("VALIDATION_ERROR");

    // 候选不属于该轮 → 400（无外键，写入侧守卫是唯一防线）
    const foreignCandidate = await api(h, "POST", selectPath(session.id), {
      round_id: child.id,
      candidate_id: root.candidateIds[0]!,
    });
    expect(foreignCandidate.status).toBe(400);
    expect(foreignCandidate.error?.code).toBe("VALIDATION_ERROR");

    // 跨推演：另一个推演的轮次 id → 400（推演存在，坏的是请求里的 round_id）
    const other = await createSession(h, { name: "另一个推演", anchor: { kind: "outline", chapter_id: "ch-2" } });
    const otherRound = seedRound(h, other.id);
    const crossSession = await api(h, "POST", selectPath(session.id), {
      round_id: otherRound.id,
      candidate_id: otherRound.candidateIds[0]!,
    });
    expect(crossSession.status).toBe(400);
    expect(crossSession.error?.code).toBe("VALIDATION_ERROR");

    const missingSession = await api(h, "POST", selectPath("dd-404"), {
      round_id: child.id,
      candidate_id: child.candidateIds[0]!,
    });
    expect(missingSession.status).toBe(404);
    expect(missingSession.error?.code).toBe("DEDUCTION_SESSION_NOT_FOUND");
  });
});