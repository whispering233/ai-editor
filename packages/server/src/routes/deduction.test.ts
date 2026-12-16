import { describe, expect, it } from "vitest";
import type { DeductionAnchor, DeductionParams, DeductionRound, DeductionSession, DeductionSessionDetailRes, DeductionSessionsRes, DeductionSelectRes, OutlineFileTree } from "@whispering233/ai-editor-shared";
import { SCHEMA_VERSION, createDeductionDraft, getDeductionSession, insertDeductionRound, listDeductionDrafts, listDeductionRounds } from "@whispering233/ai-editor-db";
import type { ServerHandle } from "../index.js";
import { projectCycle, sandboxHome, startNovelWorkspace, dbOf } from "../test-support/index.js";
import { expectHttpError, type HttpErrorCase } from "../test-support/http-error-table.js";
import { HOST_HEADERS, JSON_HEADERS } from "../test-support/http.js";

const T0 = "2026-11-01T10:00:00Z";

sandboxHome();
projectCycle();

const SESSION_KEYS = ["anchor", "createdAt", "id", "name", "roundCount", "updatedAt"];
const ROUND_KEYS = ["candidates", "createdAt", "id", "parentCandidateId", "params", "selectedCandidateId"];
const DETAIL_KEYS = ["rounds", "session"];

function params(chapterCount = 1): DeductionParams {
  return { chapter_count: chapterCount, labels: [null, null, null] };
}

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

interface ApiResult<T> {
  status: number;
  data: T;
  error?: { code: string; message: string; fields?: string[] };
}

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

function expectKeys(actual: object, expected: string[], note?: string): void {
  expect(Object.keys(actual).sort(), note).toEqual([...expected].sort());
}

const SESSIONS_PATH = "/api/v1/deduction/sessions";

async function createSession(
  handle: ServerHandle,
  input: { name: string; anchor: DeductionAnchor },
): Promise<DeductionSession> {
  const res = await api<{ session: DeductionSession }>(handle, "POST", SESSIONS_PATH, input);
  expect(res.status, "前置：建推演 200").toBe(200);
  return res.data.session;
}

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

describe("GET/POST /deduction/sessions", () => {
  it("空态列表 + 新建（outline 起点）：字段名逐字对齐、roundCount = 0", async () => {
    const h = await startNovelWorkspace(novelOutline());

    const empty = await api<DeductionSessionsRes>(h, "GET", SESSIONS_PATH);
    expect(empty.status).toBe(200);
    expect(empty.data).toEqual({ sessions: [] });

    const created = await api<{ session: DeductionSession }>(h, "POST", SESSIONS_PATH, {
      name: "  起点推演 ",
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
    const h = await startNovelWorkspace(novelOutline());
    const rows: HttpErrorCase[] = [
      { name: "不存在", method: "POST", path: SESSIONS_PATH, body: { name: "起点校验", anchor: { kind: "outline", chapter_id: "ch-404" } }, status: 400, code: "OUTLINE_NODE_NOT_FOUND", message: null, fields: "any" },
      { name: "章已软删", method: "POST", path: SESSIONS_PATH, body: { name: "起点校验", anchor: { kind: "outline", chapter_id: "ch-3" } }, status: 400, code: "OUTLINE_NODE_NOT_FOUND", message: null, fields: "any" },
      { name: "祖先卷已软删", method: "POST", path: SESSIONS_PATH, body: { name: "起点校验", anchor: { kind: "outline", chapter_id: "ch-9" } }, status: 400, code: "OUTLINE_NODE_NOT_FOUND", message: null, fields: "any" },
      { name: "起点不是章（场景）", method: "POST", path: SESSIONS_PATH, body: { name: "起点校验", anchor: { kind: "outline", chapter_id: "sc-1" } }, status: 400, code: "OUTLINE_NODE_NOT_FOUND", message: null, fields: "any" },
      { name: "起点不是章（卷）", method: "POST", path: SESSIONS_PATH, body: { name: "起点校验", anchor: { kind: "outline", chapter_id: "vol-1" } }, status: 400, code: "OUTLINE_NODE_NOT_FOUND", message: null, fields: "any" },
    ];
    for (const row of rows) await expectHttpError(h.app, row);
    expect((await api<DeductionSessionsRes>(h, "GET", SESSIONS_PATH)).data.sessions).toEqual([]);
  });

  it("draft 起点：生成章成功 / 副大纲不存在 404 / 章不属于该副大纲 400", async () => {
    const h = await startNovelWorkspace(novelOutline());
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

    const rows: HttpErrorCase[] = [
      { name: "副大纲不存在", method: "POST", path: SESSIONS_PATH, body: { name: "坏起点", anchor: { kind: "draft", draft_id: "df-404", chapter_id: "ch-d1" } }, status: 404, code: "DEDUCTION_DRAFT_NOT_FOUND", message: null, fields: "any" },
      { name: "章不属于该副大纲", method: "POST", path: SESSIONS_PATH, body: { name: "坏起点", anchor: { kind: "draft", draft_id: draft.id, chapter_id: "ch-1" } }, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
      { name: "空名", method: "POST", path: SESSIONS_PATH, body: { name: "   ", anchor: { kind: "outline", chapter_id: "ch-1" } }, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
      { name: "缺起点", method: "POST", path: SESSIONS_PATH, body: { name: "缺起点" }, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
    ];
    for (const row of rows) await expectHttpError(h.app, row);
  });

  it("volume 起点：非空卷 / 空卷成功；卷不存在或软删 400 OUTLINE_NODE_NOT_FOUND；非卷 400 VALIDATION_ERROR", async () => {
    const h = await startNovelWorkspace(novelOutline());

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

    const rows: HttpErrorCase[] = [
      { name: "卷不存在", method: "POST", path: SESSIONS_PATH, body: { name: "坏起点", anchor: { kind: "volume", volume_id: "vol-404" } }, status: 400, code: "OUTLINE_NODE_NOT_FOUND", message: null, fields: "any" },
      { name: "卷已软删", method: "POST", path: SESSIONS_PATH, body: { name: "坏起点", anchor: { kind: "volume", volume_id: "vol-2" } }, status: 400, code: "OUTLINE_NODE_NOT_FOUND", message: null, fields: "any" },
      { name: "非卷", method: "POST", path: SESSIONS_PATH, body: { name: "坏起点", anchor: { kind: "volume", volume_id: "ch-1" } }, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
    ];
    for (const row of rows) await expectHttpError(h.app, row);

    expect((await api<DeductionSessionsRes>(h, "GET", SESSIONS_PATH)).data.sessions).toHaveLength(2);
  });
});

describe("GET/PATCH/DELETE /deduction/sessions/:id", () => {
  it("详情：整棵树一次返回（轮次升序、parentCandidateId 成树、params 原样回显）；roundCount 一致", async () => {
    const h = await startNovelWorkspace(novelOutline());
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
    expect(rounds.map((round) => round.id)).toEqual([root.id, child.id]);
    rounds.forEach((round) => expectKeys(round, ROUND_KEYS, "轮次字段 = 文档形状"));
    const [first, second] = rounds as [DeductionRound, DeductionRound];
    expect(first.parentCandidateId).toBeNull();
    expect(second.parentCandidateId).toBe(root.candidateIds[0]);
    expect(first.params).toEqual(params());
    expect(first.selectedCandidateId).toBeNull();
    expect(first.candidates.map((candidate) => candidate.ord)).toEqual([0, 1, 2]);
    expect(first.candidates[0]!.chapters[0]!.ord).toBe(0);

    const list = await api<DeductionSessionsRes>(h, "GET", SESSIONS_PATH);
    expect(list.data.sessions[0]!.roundCount).toBe(2);

    const missing = await api(h, "GET", `${SESSIONS_PATH}/dd-404`);
    expect(missing.status).toBe(404);
    expect(missing.error?.code).toBe("DEDUCTION_SESSION_NOT_FOUND");
  });

  it("改名：推进 updatedAt 且 roundCount 不变；空对象幂等；空名 400；不存在 404", async () => {
    const h = await startNovelWorkspace(novelOutline());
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
    expect(patched.data.session.updatedAt >= session.updatedAt).toBe(true);

    const noop = await api<{ session: DeductionSession }>(h, "PATCH", `${SESSIONS_PATH}/${session.id}`, {});
    expect(noop.status).toBe(200);
    expect(noop.data.session.updatedAt).toBe(patched.data.session.updatedAt);
    expect(noop.data.session.name).toBe("新名");

    const rows: HttpErrorCase[] = [
      { name: "空名", method: "PATCH", path: `${SESSIONS_PATH}/${session.id}`, body: { name: "  " }, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
      { name: "不存在", method: "PATCH", path: `${SESSIONS_PATH}/dd-404`, body: { name: "x" }, status: 404, code: "DEDUCTION_SESSION_NOT_FOUND", message: null, fields: "any" },
    ];
    for (const row of rows) await expectHttpError(h.app, row);
  });

  it("删除：连同轮次物理删；不级联删副大纲；重复删 404", async () => {
    const h = await startNovelWorkspace(novelOutline());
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
    expect(listDeductionRounds(dbOf(h), session.id)).toEqual([]);
    expect(listDeductionDrafts(dbOf(h))).toHaveLength(1);

    const again = await api(h, "DELETE", `${SESSIONS_PATH}/${session.id}`);
    expect(again.status).toBe(404);
    expect(again.error?.code).toBe("DEDUCTION_SESSION_NOT_FOUND");
  });
});

describe("POST /deduction/sessions/:id/select", () => {
  it("末轮可改选中（同轮多次取最后一次）；非末轮 400；候选不属于该轮 400；跨推演的轮次 id 400", async () => {
    const h = await startNovelWorkspace(novelOutline());
    const session = await createSession(h, { name: "选中", anchor: { kind: "outline", chapter_id: "ch-1" } });
    const root = seedRound(h, session.id);
    const child = seedRound(h, session.id, root.candidateIds[0]!);
    const selectPath = (sessionId: string): string => `${SESSIONS_PATH}/${sessionId}/select`;

    const selected = await api<DeductionSelectRes>(h, "POST", selectPath(session.id), {
      round_id: child.id,
      candidate_id: child.candidateIds[1]!,
    });
    expect(selected.status).toBe(200);
    expectKeys(selected.data, ["round"]);
    expectKeys(selected.data.round, ["id", "selectedCandidateId"]);
    expect(selected.data.round).toEqual({ id: child.id, selectedCandidateId: child.candidateIds[1] });

    const reselected = await api<DeductionSelectRes>(h, "POST", selectPath(session.id), {
      round_id: child.id,
      candidate_id: child.candidateIds[2]!,
    });
    expect(reselected.status).toBe(200);
    const detail = await api<DeductionSessionDetailRes>(h, "GET", `${SESSIONS_PATH}/${session.id}`);
    expect(detail.data.rounds[1]!.selectedCandidateId).toBe(child.candidateIds[2]);

    const other = await createSession(h, { name: "另一个推演", anchor: { kind: "outline", chapter_id: "ch-2" } });
    const otherRound = seedRound(h, other.id);
    const rows: HttpErrorCase[] = [
      { name: "非末轮", method: "POST", path: selectPath(session.id), body: { round_id: root.id, candidate_id: root.candidateIds[1]! }, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
      { name: "候选不属于该轮", method: "POST", path: selectPath(session.id), body: { round_id: child.id, candidate_id: root.candidateIds[0]! }, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
      { name: "跨推演的轮次 id", method: "POST", path: selectPath(session.id), body: { round_id: otherRound.id, candidate_id: otherRound.candidateIds[0]! }, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
      { name: "推演不存在", method: "POST", path: selectPath("dd-404"), body: { round_id: child.id, candidate_id: child.candidateIds[0]! }, status: 404, code: "DEDUCTION_SESSION_NOT_FOUND", message: null, fields: "any" },
    ];
    for (const row of rows) await expectHttpError(h.app, row);
  });
});
