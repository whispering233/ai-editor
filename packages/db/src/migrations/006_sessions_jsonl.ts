import { createHash } from "node:crypto";
import type { Db } from "../connection.js";
import type { LegacySessionRow } from "./legacy-sessions.js";
import { isValidLegacySessionId, writeLegacySessionFile } from "./legacy-sessions.js";
import type { Migration } from "./index.js";

interface LegacyChatRow {
  id: string;
  session_id: string;
  role: string;
  content: string | null;
  tool_calls: string | null;
  tool_call_id: string | null;
  created_at: string;
}

function parseToolCallsColumn(json: string | null): unknown[] | null {
  if (json === null) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readLegacyRowsBySession(db: Db): Map<string, LegacySessionRow[]> {
  const rows = db
    .prepare(
      `SELECT id, session_id, role, content, tool_calls, tool_call_id, created_at
       FROM chat_messages
       ORDER BY session_id ASC, created_at ASC, rowid ASC`,
    )
    .all() as LegacyChatRow[];
  const bySession = new Map<string, LegacySessionRow[]>();
  for (const r of rows) {
    const list = bySession.get(r.session_id);
    const row: LegacySessionRow = {
      id: r.id,
      role: r.role,
      content: r.content,
      tool_calls: parseToolCallsColumn(r.tool_calls),
      tool_call_id: r.tool_call_id,
      created_at: r.created_at,
    };
    if (list === undefined) bySession.set(r.session_id, [row]);
    else list.push(row);
  }
  return bySession;
}

const migration006: Migration = {
  version: 6,
  up(db: Db, ctx) {
    if (!tableExists(db, "chat_messages")) return;
    const bySession = readLegacyRowsBySession(db);
    const exportable = [...bySession.keys()].filter((id) => isValidLegacySessionId(id));
    if (exportable.length > 0 && ctx.projectRoot === "") {
      throw new Error("迁移 006 需要项目目录（projectRoot）才能导出会话文件");
    }
    let remapped = 0;
    for (const [sessionId, rows] of bySession) {
      const targetId = isValidLegacySessionId(sessionId) ? sessionId : legacySessionId(sessionId);
      if (targetId !== sessionId) remapped += 1;
      writeLegacySessionFile(ctx.projectRoot, targetId, rows);
    }
    if (remapped > 0) {
      console.warn(
        `[db] 迁移 006：${remapped} 个 session_id 非法的旧会话已以 sess_legacy_<hash> 文件名导出（数据未丢，id 已变更）`,
      );
    }
    db.exec("DROP TABLE chat_messages");
  },
};

function legacySessionId(originalId: string): string {
  return `sess_legacy_${createHash("sha256").update(originalId).digest("hex").slice(0, 16)}`;
}

function tableExists(db: Db, name: string): boolean {
  const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
  return row !== undefined;
}

export default migration006;
