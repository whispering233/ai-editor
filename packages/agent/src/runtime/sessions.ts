// pi 运行时：项目会话文件的读写与投影（server 只经本模块接触会话存储）
//
// 为什么收在这里：会话文件是 pi `SessionManager` 的所有物（v3 树状 JSONL，见 docs/db/40-db-files.md），
// 读条目 / 开管理器 / 投影消息形态的实现细节都属「pi 集成」——server 包只拿投影后的结果，
// 不 import pi（依赖方向：server → agent，pi 只在 agent 里）。
//
// **路径只从磁盘发现来**：`listProjectSessions` 扫 `<项目根>/sessions` 得到 `{id, path}` 映射，
// 调用方按 id 命中；客户端传入值永不参与路径拼接（旧 `sess_` 白名单校验随格式一并退休）。

import { SessionManager, type SessionEntry, type SessionInfo } from "@earendil-works/pi-coding-agent";
import type { ChatBranchPoint, ContextSessionType } from "@whispering233/ai-editor-shared";
import { truncate } from "@whispering233/ai-editor-shared";
import { projectMessageForWire, type WireMessage } from "./message-projection.js";
import { projectSessionsDir, sessionsDirOf } from "./paths.js";

export type { SessionEntry, SessionInfo } from "@earendil-works/pi-coding-agent";

/** 会话消息投影（比线协议消息多一个 entry id：历史接口与思维链端点按它定位） */
export interface WireSessionMessage extends WireMessage {
  id: string;
}

/**
 * 会话列表摘要的截断长度（字符）。
 * 与上下文报告的预览长度（`CONTEXT_REPORT_PREVIEW_CHARS`）是**两个概念**：这个服务「会话标题 / 列表末条」，
 * 那个服务「上下文报告的行内预览」，不要互相借值。
 */
export const SESSION_LAST_MESSAGE_MAX_LEN = 50;

// 会话目录的唯一映射在 `paths.ts`（类型 → 子目录表）：list / find / read 三处都经它取目录，
// 各传一次目录就是三个会各自漂移的口径。

/**
 * 项目会话列表（pi 发现）：
 * - 只认 `<项目根>/sessions` 下的 v3 会话文件（旧 v1 文件无 `cwd` 头字段 → 被 pi 的 cwd 过滤丢弃）
 * - 头部异常（时间不可解析）的候选跳过，避免后续 `toISOString()` 抛错
 */
export async function listProjectSessions(
  projectRoot: string,
  type: ContextSessionType = "chat",
): Promise<SessionInfo[]> {
  const infos = await SessionManager.list(projectRoot, sessionsDirOf(projectRoot, type));
  return infos.filter((info) => !Number.isNaN(info.created.getTime()) && !Number.isNaN(info.modified.getTime()));
}

/** 按 id 找会话（磁盘发现映射；未命中 → null） */
export async function findProjectSession(
  projectRoot: string,
  sessionId: string,
  type: ContextSessionType = "chat",
): Promise<SessionInfo | null> {
  const sessions = await listProjectSessions(projectRoot, type);
  return sessions.find((info) => info.id === sessionId) ?? null;
}

/** 打开会话读条目；会话不存在 / 文件在发现与打开之间损坏 → null（调用方转 404，不 500） */
export interface OpenedProjectSession {
  info: SessionInfo;
  /** 整份文件条目：计费（`sessionUsage`）与思维链定位用——成本不随分支消失 */
  entries: SessionEntry[];
  /** 活动分支路径（叶子 → 根，不含旁支；**不**做 compaction 裁剪）：历史消息与列表摘要按它投影 */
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

/**
 * 按**已发现的** `SessionInfo` 打开会话（不再反查目录）。
 * 列表摘要必须走这里：`findProjectSession` 会重扫 `sessions/` 目录，N 个会话就是 N 次扫描（O(N²)）。
 * 打开失败（发现与打开之间损坏）→ null，与原 `readProjectSession` 同口径。
 */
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

/** 分支点预览截断长度（提问 / 回答各自首行；与会话摘要 / 上下文报告的预览常量是不同概念） */
export const BRANCH_PREVIEW_MAX_CHARS = 80;

/** 分支目标无效（不存在 / 不属于该会话 / 首条 system / 不可继续）——server 映射 400 BRANCH_TARGET_MISSING */
export class BranchTargetMissingError extends Error {
  constructor(message = "分支目标不存在或不可继续") {
    super(message);
    this.name = "BranchTargetMissingError";
  }
}

/** 打开会话并读取指定分支（缺省 = 活动分支）；显式 leaf 无效时抛 BranchTargetMissingError */
export interface OpenedProjectSessionBranch extends OpenedProjectSession {
  /** 本次投影的叶子（缺省 = 活动 leaf；空会话 = null） */
  leafId: string | null;
  /** 会话文件当前的活动 leaf */
  activeLeafId: string | null;
  /** 本次投影路径上的分支点（旧 → 新；无旁支 = []） */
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

/** 会话首条 system 消息（pi transcript 快照）不可作为分支目标 */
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

/** leaf → root 的条目链（root → leaf 顺序）；坏父链在缺失处截断，不抛错 */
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

/** 沿“文件中最后追加的子节点”走到叶子（含 label / compaction 等非消息条目） */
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

/** 路径上最后一个可见 assistant 文本（未回答 → 空串） */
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

/** 显式 leaf 必须存在且不是首条 system 消息（预览允许 tool / 非消息条目） */
export function assertBranchTarget(entries: readonly SessionEntry[], leafId: string): void {
  const { byId } = buildTreeMaps(entries);
  const entry = byId.get(leafId);
  if (entry === undefined) throw new BranchTargetMissingError("分支目标不存在或不属于该会话");
  if (isSystemEntry(entry)) throw new BranchTargetMissingError("不能把会话首条 system 消息作为分支目标");
}

/** 从该 leaf 继续是否合法：目标存在、不是 system / tool、路径上没有未配对的 toolCall */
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

/** 能否从该 leaf 继续：直接复用 `assertBranchContinuable` 的判定（不另写一份） */
function isBranchContinuable(entries: readonly SessionEntry[], leafId: string): boolean {
  try {
    assertBranchContinuable(entries, leafId);
    return true;
  } catch {
    return false;
  }
}

/** 计算某条路径上的分支点：只按 user 消息聚合其它提问版本（旧 → 新） */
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

/**
 * 打开指定会话文件的 SessionManager（续聊装配用）。
 * 缺省（无 sessionFile）→ 在项目目录新建会话。
 */
export function openProjectSessionManager(projectRoot: string, sessionFile?: string): SessionManager {
  const sessionsDir = projectSessionsDir(projectRoot);
  return sessionFile === undefined
    ? SessionManager.create(projectRoot, sessionsDir)
    : SessionManager.open(sessionFile, sessionsDir);
}

/** 条目 → API 消息投影（只保留 user/assistant/tool 三类；未知角色不投影） */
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

/**
 * 末条可见文本（会话列表摘要用；全为空 → 空串）。
 *
 * **工具结果不算「可见文本」**（`role === "tool"` 跳过）：工具结果是一大段 JSON，
 * 以工具调用收尾的轮次（如练习点评 / 出题、小说侧提案类工具）会把工具输出当会话标题显示
 * （ui-verifier 像素走查实录：标题栏出现 `{"author_id":"jiangnan",…}`）。
 */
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

/**
 * 读取某条 assistant 消息指定下标块的思维链全文；不是 thinking 块 / 下标越界 → null
 * （调用方转 404 THINKING_NOT_FOUND——列表接口只回预览，全文按需拉取）。
 */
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

/**
 * 会话列表字段（`lastMessage` + `messageCount`）——**唯一定义处**。
 * 两个消费点：`GET /chat/sessions`（聊天面板）与 `GET /context/sessions`（调试页清单）。
 * 计数**不用** pi `SessionInfo.messageCount`：它把 pi 写入的 system 条目也算进去，
 * 而界面文案「N 条消息」指的是用户可见消息 ⇒ 数 `projectSessionMessages` 的长度。
 * **按活动分支**（`branchEntries`）：旁支（编辑重发 / 重新生成留下的旧回答）不计入。
 * 接收已发现的 `SessionInfo`（不是 id）：调用方已经 `list` 过一次，这里只 `open(info.path)`；
 * 再按 id 反查会重扫目录，会话上百后列表变 O(N²)（2026-12 实测）。
 */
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
