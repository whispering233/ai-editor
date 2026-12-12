import { SessionManager, type SessionEntry, type SessionInfo } from "@earendil-works/pi-coding-agent";
import type { ChatBranchPoint, ContextSessionType } from "@whispering233/ai-editor-shared";
import { truncate } from "@whispering233/ai-editor-shared";
import { projectMessageForWire, type WireMessage } from "./message-projection.js";
import { projectSessionsDir, sessionsDirOf } from "./paths.js";

export type { SessionEntry, SessionInfo } from "@earendil-works/pi-coding-agent";

export interface WireSessionMessage extends WireMessage {
  id: string;
}

export const SESSION_LAST_MESSAGE_MAX_LEN = 50;

export async function listProjectSessions(
  projectRoot: string,
  type: ContextSessionType = "chat",
): Promise<SessionInfo[]> {
  const infos = await SessionManager.list(projectRoot, sessionsDirOf(projectRoot, type));
  return infos.filter((info) => !Number.isNaN(info.created.getTime()) && !Number.isNaN(info.modified.getTime()));
}

export async function findProjectSession(
  projectRoot: string,
  sessionId: string,
  type: ContextSessionType = "chat",
): Promise<SessionInfo | null> {
  const sessions = await listProjectSessions(projectRoot, type);
  return sessions.find((info) => info.id === sessionId) ?? null;
}

export interface OpenedProjectSession {
  info: SessionInfo;
  entries: SessionEntry[];
  branchEntries: SessionEntry[];
}

export async function readProjectSession(
  projectRoot: string,
  sessionId: string,
  type: ContextSessionType = "chat",
): Promise<OpenedProjectSession | null> {
  const info = await findProjectSession(projectRoot, sessionId, type);
  if (info === null) return null;
  return openProjectSessionInfo(projectRoot, info, type);
}

async function openProjectSessionInfo(
  projectRoot: string,
  info: SessionInfo,
  type: ContextSessionType,
): Promise<OpenedProjectSession | null> {
  try {
    const manager = SessionManager.open(info.path, sessionsDirOf(projectRoot, type));
    return { info, entries: manager.getEntries(), branchEntries: manager.getBranch() };
  } catch {
    return null;
  }
}

export const BRANCH_PREVIEW_MAX_CHARS = 80;

export class BranchTargetMissingError extends Error {
  constructor(message = "分支目标不存在或不可继续") {
    super(message);
    this.name = "BranchTargetMissingError";
  }
}

export interface OpenedProjectSessionBranch extends OpenedProjectSession {
  leafId: string | null;
  activeLeafId: string | null;
  branchPoints: ChatBranchPoint[];
}

export async function readProjectSessionBranch(
  projectRoot: string,
  sessionId: string,
  leafId?: string,
  type: ContextSessionType = "chat",
): Promise<OpenedProjectSessionBranch | null> {
  const info = await findProjectSession(projectRoot, sessionId, type);
  if (info === null) return null;
  try {
    const manager = SessionManager.open(info.path, sessionsDirOf(projectRoot, type));
    const entries = manager.getEntries();
    const activeLeafId = manager.getLeafId();
    const targetLeaf = leafId ?? activeLeafId;
    if (targetLeaf === null) {
      return { info, entries, branchEntries: [], leafId: null, activeLeafId, branchPoints: [] };
    }
    if (leafId !== undefined) assertBranchTarget(entries, leafId);
    return {
      info,
      entries,
      branchEntries: manager.getBranch(targetLeaf),
      leafId: targetLeaf,
      activeLeafId,
      branchPoints: buildBranchPoints(entries, targetLeaf),
    };
  } catch (err) {
    if (err instanceof BranchTargetMissingError) throw err;
    return null;
  }
}

function entryWireMessage(entry: SessionEntry): WireMessage | null {
  return entry.type === "message" ? projectMessageForWire(entry.message) : null;
}

function isSystemEntry(entry: SessionEntry): boolean {
  if (entry.type !== "message") return false;
  return (entry.message as { role?: unknown }).role === "system";
}

function buildTreeMaps(entries: readonly SessionEntry[]): {
  byId: Map<string, SessionEntry>;
  children: Map<string, SessionEntry[]>;
} {
  const byId = new Map<string, SessionEntry>();
  const children = new Map<string, SessionEntry[]>();
  for (const entry of entries) {
    byId.set(entry.id, entry);
    const key = entry.parentId ?? "";
    const list = children.get(key);
    if (list === undefined) children.set(key, [entry]);
    else list.push(entry);
  }
  return { byId, children };
}

function pathToRoot(byId: Map<string, SessionEntry>, leafId: string): SessionEntry[] {
  const path: SessionEntry[] = [];
  const seen = new Set<string>();
  let current = byId.get(leafId);
  while (current !== undefined && !seen.has(current.id)) {
    seen.add(current.id);
    path.push(current);
    current = current.parentId === null ? undefined : byId.get(current.parentId);
  }
  return path.slice().reverse();
}

function lastDescendant(children: Map<string, SessionEntry[]>, entry: SessionEntry): SessionEntry {
  let current = entry;
  for (;;) {
    const list = children.get(current.id);
    if (list === undefined || list.length === 0) return current;
    const next = list[list.length - 1];
    if (next === undefined) return current;
    current = next;
  }
}

function lastAssistantText(path: readonly SessionEntry[]): string {
  for (let index = path.length - 1; index >= 0; index -= 1) {
    const candidate = path[index];
    if (candidate === undefined) continue;
    const projected = entryWireMessage(candidate);
    if (projected?.role === "assistant" && projected.content.trim() !== "") return projected.content;
  }
  return "";
}

function previewText(text: string): string {
  const firstLine = text.trimStart().split(/\r\n|\r|\n/, 1)[0] ?? "";
  return truncate(firstLine.trimEnd(), BRANCH_PREVIEW_MAX_CHARS);
}

export function assertBranchTarget(entries: readonly SessionEntry[], leafId: string): void {
  const { byId } = buildTreeMaps(entries);
  const entry = byId.get(leafId);
  if (entry === undefined) throw new BranchTargetMissingError("分支目标不存在或不属于该会话");
  if (isSystemEntry(entry)) throw new BranchTargetMissingError("不能把会话首条 system 消息作为分支目标");
}

export function assertBranchContinuable(entries: readonly SessionEntry[], leafId: string): void {
  const { byId } = buildTreeMaps(entries);
  const entry = byId.get(leafId);
  if (entry === undefined) throw new BranchTargetMissingError("分支目标不存在或不属于该会话");
  if (isSystemEntry(entry)) throw new BranchTargetMissingError("不能把会话首条 system 消息作为分支目标");
  if (entryWireMessage(entry)?.role === "tool") {
    throw new BranchTargetMissingError("不能从工具结果继续分支");
  }
  const pending = new Set<string>();
  for (const candidate of pathToRoot(byId, leafId)) {
    const projected = entryWireMessage(candidate);
    if (projected === null) continue;
    if (projected.role === "assistant") {
      for (const call of projected.toolCalls ?? []) pending.add(call.id);
    } else if (projected.role === "tool" && projected.toolCallId !== undefined && projected.toolCallId !== null) {
      pending.delete(projected.toolCallId);
    }
  }
  if (pending.size > 0) throw new BranchTargetMissingError("分支末端有未完成的工具调用，不能从这里继续");
}

function isBranchContinuable(entries: readonly SessionEntry[], leafId: string): boolean {
  try {
    assertBranchContinuable(entries, leafId);
    return true;
  } catch {
    return false;
  }
}

export function buildBranchPoints(entries: readonly SessionEntry[], leafId: string): ChatBranchPoint[] {
  const { byId, children } = buildTreeMaps(entries);
  if (!byId.has(leafId)) throw new BranchTargetMissingError("分支目标不存在或不属于该会话");
  const points: ChatBranchPoint[] = [];
  for (const entry of pathToRoot(byId, leafId)) {
    if (entry.type !== "message" || entry.message.role !== "user") continue;
    const siblings = (children.get(entry.parentId ?? "") ?? []).filter(
      (candidate) =>
        candidate.id !== entry.id && candidate.type === "message" && candidate.message.role === "user",
    );
    if (siblings.length === 0) continue;
    const alternatives = siblings.map((sibling) => {
      const tip = lastDescendant(children, sibling);
      return {
        leafId: tip.id,
        questionPreview: previewText(entryWireMessage(sibling)?.content ?? ""),
        answerPreview: previewText(lastAssistantText(pathToRoot(byId, tip.id))),
        continuable: isBranchContinuable(entries, tip.id),
        createdAt: sibling.timestamp,
      };
    });
    points.push({ messageId: entry.id, alternatives });
  }
  return points;
}

export function openProjectSessionManager(projectRoot: string, sessionFile?: string): SessionManager {
  const sessionsDir = projectSessionsDir(projectRoot);
  return sessionFile === undefined
    ? SessionManager.create(projectRoot, sessionsDir)
    : SessionManager.open(sessionFile, sessionsDir);
}

export function projectSessionMessages(entries: readonly SessionEntry[]): WireSessionMessage[] {
  const messages: WireSessionMessage[] = [];
  for (const entry of entries) {
    if (entry.type !== "message") continue;
    const projected = projectMessageForWire(entry.message);
    if (projected === null) continue;
    messages.push({ id: entry.id, ...projected });
  }
  return messages;
}

export function lastVisibleSessionText(entries: readonly SessionEntry[]): string {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]!;
    if (entry.type !== "message") continue;
    const projected = projectMessageForWire(entry.message);
    if (projected === null || projected.role === "tool") continue;
    if (projected.content.trim() !== "") return projected.content;
  }
  return "";
}

export function readSessionThinking(
  entries: readonly SessionEntry[],
  messageId: string,
  blockIndex: number,
): string | null {
  const entry = entries.find((candidate) => candidate.id === messageId);
  if (entry === undefined || entry.type !== "message") return null;
  const content = (entry.message as { content?: unknown } | undefined)?.content;
  if (!Array.isArray(content)) return null;
  const block = content[blockIndex] as { type?: string; thinking?: unknown } | undefined;
  if (block === undefined || block.type !== "thinking" || typeof block.thinking !== "string") return null;
  return block.thinking;
}

export async function sessionSummaryFields(
  projectRoot: string,
  type: ContextSessionType,
  info: SessionInfo,
): Promise<{ lastMessage: string; messageCount: number }> {
  const opened = await openProjectSessionInfo(projectRoot, info, type);
  if (opened === null) return { lastMessage: "", messageCount: 0 };
  return {
    lastMessage: truncate(lastVisibleSessionText(opened.branchEntries), SESSION_LAST_MESSAGE_MAX_LEN),
    messageCount: projectSessionMessages(opened.branchEntries).length,
  };
}
