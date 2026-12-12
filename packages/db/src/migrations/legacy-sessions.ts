import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { writeTextAtomic } from "../storage/atomic.js";

const LEGACY_SESSIONS_DIR_NAME = "sessions";

const LEGACY_SESSION_FILE_VERSION = 1;

const LEGACY_SESSION_ID_PATTERN = /^sess_[A-Za-z0-9_-]{1,64}$/;

export interface LegacySessionRow {
  id: string;
  role: string;
  content: string | null;
  tool_calls: unknown[] | null;
  tool_call_id: string | null;
  created_at: string;
}

export function isValidLegacySessionId(id: string): boolean {
  return LEGACY_SESSION_ID_PATTERN.test(id);
}

export function legacySessionsDirPath(projectRoot: string): string {
  return join(projectRoot, LEGACY_SESSIONS_DIR_NAME);
}

function legacySessionFilePath(projectRoot: string, sessionId: string): string {
  return join(legacySessionsDirPath(projectRoot), `${sessionId}.jsonl`);
}

function serializeMessageLine(row: LegacySessionRow): string {
  const line: Record<string, unknown> = {
    type: "message",
    id: row.id,
    role: row.role,
    content: row.content ?? null,
    created_at: row.created_at,
  };
  if (row.tool_calls != null) line.tool_calls = row.tool_calls;
  if (row.tool_call_id != null) line.tool_call_id = row.tool_call_id;
  return `${JSON.stringify(line)}\n`;
}

export function writeLegacySessionFile(
  projectRoot: string,
  sessionId: string,
  rows: readonly LegacySessionRow[],
): void {
  if (!isValidLegacySessionId(sessionId)) {
    throw new Error(`旧会话 id 非法（应为 ^sess_[A-Za-z0-9_-]{1,64}$）：${sessionId}`);
  }
  const dir = legacySessionsDirPath(projectRoot);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const header = `${JSON.stringify({
    type: "session",
    version: LEGACY_SESSION_FILE_VERSION,
    id: sessionId,
    created_at: rows[0]?.created_at ?? "",
  })}\n`;
  writeTextAtomic(legacySessionFilePath(projectRoot, sessionId), header + rows.map(serializeMessageLine).join(""));
}
