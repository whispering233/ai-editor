import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import type { Db } from "../connection.js";
import { getUserVersion, SCHEMA_VERSION } from "../schema.js";
import { ensureSchemaCompatible } from "../queries/migration.js";
import { legacyDbAt, tempDb } from "../test-support/index.js";

let db: Db;
const temp = tempDb("ai-editor-db-migration-006-");

function legacySessionsDir(root: string): string {
  return join(root, "sessions");
}

function readLegacyMessageLines(root: string, sessionId: string): Array<Record<string, unknown>> {
  const raw = readFileSync(join(legacySessionsDir(root), `${sessionId}.jsonl`), "utf8");
  return raw
    .split("\n")
    .slice(1)
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

const LEGACY_CHAT_DDL = `
CREATE TABLE chat_messages (
  id            TEXT PRIMARY KEY,
  session_id    TEXT NOT NULL,
  project_id    TEXT NOT NULL,
  role          TEXT NOT NULL CHECK(role IN ('user','assistant','tool')),
  content       TEXT,
  tool_calls    TEXT,
  tool_call_id  TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX idx_chat_session ON chat_messages(session_id, created_at);
`;

afterEach(() => {
  vi.restoreAllMocks();
});

type ChatRow = {
  id: string;
  session_id: string;
  role: string;
  content?: string | null;
  tool_calls?: string | null;
  tool_call_id?: string | null;
  created_at: string;
};

function seedLegacyV5(rows: ChatRow[]): Db {
  return legacyDbAt(temp, {
    version: 5,
    exec: [LEGACY_CHAT_DDL],
    seed: (d) => {
      const insert = d.prepare(
        `INSERT INTO chat_messages (id, session_id, project_id, role, content, tool_calls, tool_call_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const r of rows) {
        insert.run(
          r.id,
          r.session_id,
          "proj-legacy",
          r.role,
          r.content ?? null,
          r.tool_calls ?? null,
          r.tool_call_id ?? null,
          r.created_at,
        );
      }
    },
  });
}

function tableExists(d: Db, name: string): boolean {
  return d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name) !== undefined;
}

describe("迁移 006：对话历史出库", () => {
  it("导出内容/顺序保真（含 tool_calls / tool_call_id）、表消失、版本推进到 SCHEMA_VERSION", () => {
    db = seedLegacyV5([
      {
        id: "m1",
        session_id: "sess_a",
        role: "user",
        content: "问题一",
        created_at: "2026-08-01T10:00:00Z",
      },
      {
        id: "m2",
        session_id: "sess_a",
        role: "assistant",
        content: "查询中",
        tool_calls: JSON.stringify([{ id: "call_1", type: "function", function: { name: "get_entity", arguments: "{}" } }]),
        created_at: "2026-08-01T10:01:00Z",
      },
      {
        id: "m3",
        session_id: "sess_a",
        role: "tool",
        content: "结果",
        tool_call_id: "call_1",
        created_at: "2026-08-01T10:02:00Z",
      },
      { id: "m4", session_id: "sess_b", role: "user", content: "另一个会话", created_at: "2026-08-02T09:00:00Z" },
    ]);

    const { db: active } = ensureSchemaCompatible(db, temp.dir, temp.dbPath);

    expect(tableExists(active, "chat_messages")).toBe(false);
    expect(getUserVersion(active)).toBe(SCHEMA_VERSION);

    const a = readLegacyMessageLines(temp.dir, "sess_a");
    expect(a.map((r) => r.id)).toEqual(["m1", "m2", "m3"]);
    expect(a.map((r) => r.role)).toEqual(["user", "assistant", "tool"]);
    expect(a[1]?.tool_calls).toEqual([
      { id: "call_1", type: "function", function: { name: "get_entity", arguments: "{}" } },
    ]);
    expect(a[2]?.tool_call_id).toBe("call_1");
    expect(a[0]?.content).toBe("问题一");
    expect(readLegacyMessageLines(temp.dir, "sess_b").map((r) => r.id)).toEqual(["m4"]);
    const header = JSON.parse(readFileSync(join(legacySessionsDir(temp.dir), "sess_a.jsonl"), "utf8").split("\n")[0]!) as
      Record<string, unknown>;
    expect(header).toMatchObject({ type: "session", version: 1, id: "sess_a" });
  });

  it("非法 session_id 的旧会话不丢：以 sess_legacy_<hash> 文件名导出（确定性、无穿越产物）", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    db = seedLegacyV5([
      { id: "m1", session_id: "sess_ok", role: "user", content: "正常", created_at: "2026-08-01T10:00:00Z" },
      { id: "m2", session_id: "../../evil", role: "user", content: "穿越企图", created_at: "2026-08-01T10:01:00Z" },
      { id: "m3", session_id: "sess-无前缀", role: "user", content: "旧命名", created_at: "2026-08-01T10:02:00Z" },
    ]);

    ensureSchemaCompatible(db, temp.dir, temp.dbPath);

    expect(readLegacyMessageLines(temp.dir, "sess_ok").map((r) => r.id)).toEqual(["m1"]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("2 个 session_id 非法的旧会话"));
    const files = readdirSync(legacySessionsDir(temp.dir)).sort();
    expect(files).toHaveLength(3);
    const legacyFiles = files.filter((f) => f.startsWith("sess_legacy_"));
    expect(legacyFiles).toHaveLength(2);
    const contents = legacyFiles.map((f) => readLegacyMessageLines(temp.dir, f.replace(/\.jsonl$/, ""))[0]?.content);
    expect(contents.sort()).toEqual(["旧命名", "穿越企图"].sort());
    expect(existsSync(join(temp.dir, "evil.jsonl"))).toBe(false);
    expect(existsSync(join(dirname(temp.dir), "evil.jsonl"))).toBe(false);
  });

  it("库内无 chat_messages（新库/已迁移）→ no-op 不报错，版本照常推进", () => {
    db = legacyDbAt(temp, { version: 5 });
    const { db: active } = ensureSchemaCompatible(db, temp.dir, temp.dbPath);
    expect(getUserVersion(active)).toBe(SCHEMA_VERSION);
    expect(existsSync(legacySessionsDir(temp.dir))).toBe(false);
  });

  it("幂等：迁移后重跑无 pending，已导出文件不被改写", () => {
    db = seedLegacyV5([{ id: "m1", session_id: "sess_a", role: "user", content: "内容", created_at: "T1" }]);
    const first = ensureSchemaCompatible(db, temp.dir, temp.dbPath);
    const before = readLegacyMessageLines(temp.dir, "sess_a");

    const second = ensureSchemaCompatible(first.db, temp.dir, temp.dbPath);
    expect(second.result.rebuilt).toBe(false);
    expect(second.result.migrated).toBeUndefined();
    expect(readLegacyMessageLines(temp.dir, "sess_a")).toEqual(before);
  });

  it("空表（0 行）也推进版本并 DROP 表", () => {
    db = seedLegacyV5([]);
    const { db: active } = ensureSchemaCompatible(db, temp.dir, temp.dbPath);
    expect(tableExists(active, "chat_messages")).toBe(false);
    expect(getUserVersion(active)).toBe(SCHEMA_VERSION);
  });
});
