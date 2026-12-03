// server：对话运行时池 + 在途流登记
//
// 两件事只在这里做（session 文件的读写细节全在 agent 包 runtime/sessions.ts）：
// 1. **每项目一个 ProjectRuntime**：懒创建；切换项目/关闭项目或切换会话时释放
//    （dispose 会话 + 中止在途流 + 清空提案仓）。复用键 = （项目根, 会话文件, 会话用途）。
//    剧情推演是**每轮一个一次性会话**（恒不传会话文件 ⇒ 不复用，见 acquireProjectRuntime）。
// 2. **单项目单在途流 + 会话级在途登记**：CHAT_BUSY / SESSION_BUSY 两个 409 的判定依据。
//
// 路径安全：session_id → 文件路径只经 agent 包的磁盘发现（SessionManager.list）映射，
// 客户端传入值**永不参与路径拼接**（docs/db/40-db-files.md「sessions/」）。

import {
  createProjectRuntime,
  DEFAULT_SESSION_PURPOSE,
  defaultProposalStore,
  openProjectSessionManager,
  type ProjectRuntime,
  type ProjectRuntimeInput,
  type SessionPurpose,
} from "@whispering233/ai-editor-agent";
import type { Db } from "@whispering233/ai-editor-db";
import type { WorkspaceKind } from "@whispering233/ai-editor-shared";
import type { DeductionToolContext } from "@whispering233/ai-editor-tools";
import { applyActiveSettings, getModelRuntime, getSettingsManager } from "./model-runtime.js";
import { readPromptOverrides } from "./prompts-config.js";
import { createDeepSeekWebSearch } from "./web-search.js";
import { createDeepSeekFetch } from "./fetch.js";

/** 对话链路需要的最小项目上下文（不依赖 middleware，避免与 project.ts 形成运行时环） */
export interface ChatProjectTarget {
  root: string;
  projectId: string;
  db: Db;
  /** 工作区类型（已经 shared `resolveWorkspaceKind` 归一）：决定 AI 工具集与内核提示词 */
  kind: WorkspaceKind;
}

// ============ 运行时池 ============

/**
 * 运行时装配请求。`purpose` / `deduction` **只在剧情推演生成时出现**，且同进同出
 * （agent 包装配不变式 `assertSessionPurposeMatchesToolContext`：缺一即装配错误）。
 */
interface RuntimeRequest {
  target: ChatProjectTarget;
  sessionFile?: string;
  /** 会话用途（缺省 = 聊天）；`deduction` = 剧情推演的一次性会话（换内核提示词 + 收窄工具面 + 换会话目录） */
  purpose?: SessionPurpose;
  /** 推演每请求上下文（写库工具 `submit_deduction_round` 的全部「本轮身份」） */
  deduction?: DeductionToolContext;
}

export type RuntimeFactory = (request: RuntimeRequest) => Promise<ProjectRuntime>;

/** 缺省工厂：项目 sessions/ 目录 + 项目根 AGENTS.md 的 pi 运行时（装配细节见 agent 包 runtime/）
 * 模型目录/凭据/settings 用 server 层单例：设置端点与对话链路看到同一份配置（docs/design/config.md）。 */
export const defaultRuntimeFactory: RuntimeFactory = async ({ target, sessionFile, purpose, deduction }) => {
  // 推演会话**不在这里建 SessionManager**：`createProjectRuntime` 按 `purpose` 把它落到
  // `<项目根>/sessions/deduction`（子目录名与「不递归发现」的理由见 docs/design/70-deduction.md §3.1）；
  // 这里注入一份只会把目录盖回聊天目录。推演从不续聊 ⇒ 不会有带 sessionFile 的推演请求。
  const useDeductionSessionsDir = purpose === "deduction" && sessionFile === undefined;
  const input: ProjectRuntimeInput = {
    projectRoot: target.root,
    kind: target.kind,
    ...(purpose === undefined ? {} : { purpose }),
    toolContext: {
      db: target.db,
      outlineDir: target.root,
      projectId: target.projectId,
      webSearch: createDeepSeekWebSearch(), // 联网检索：凭据与 HTTP 都在 server（tools 只持 port）
      fetchPage: createDeepSeekFetch(), // 网页抓取：同一份 DeepSeek 凭据，只读、无缓存
      ...(deduction === undefined ? {} : { deduction }),
    },
    ...(useDeductionSessionsDir ? {} : { sessionManager: openProjectSessionManager(target.root, sessionFile) }),
    // 内核提示词覆盖：**每次装配读一次**（装配后到释放前恒定；改文件由 PUT 端点释放运行时触发重建）。
    // 推演每轮重新装配，但读到的是同一份稳定文件 ⇒ 前缀仍逐字节稳定（20-context.md §1.1）。
    promptOverrides: readPromptOverrides(),
    modelRuntime: await getModelRuntime(),
    settingsManager: getSettingsManager(),
  };
  return createProjectRuntime(input);
};

interface ActiveRuntime {
  projectRoot: string;
  sessionFile: string | undefined;
  /** 复用键的一部分：聊天运行时绝不能被当成推演运行时复用（内核提示词与工具面都不同） */
  purpose: SessionPurpose;
  runtime: ProjectRuntime;
}

let active: ActiveRuntime | null = null;

/** 装配选项（推演生成才传；缺省 = 聊天） */
export interface ProjectRuntimeOptions {
  purpose?: SessionPurpose;
  deduction?: DeductionToolContext;
}

/**
 * 取当前项目的运行时：同项目同会话同用途复用，否则释放旧的再建。
 * 抛出（如 NoModelConfiguredError）时调用方在开流前转 HTTP 错误。
 *
 * **推演每轮一个新会话文件**：推演请求恒不传 `sessionFile` ⇒ 复用键里的 `sameSession` 恒假 ⇒ 必然
 * `disposeProjectRuntime()` + 新建 SessionManager（pi `SessionManager.create` → `newSession()` 生成新的
 * `sessionId` 与 `<会话目录>/<时间戳>_<id>.jsonl` 路径）。会话目录随 `purpose` 换成 `sessions/deduction`。
 */
export async function acquireProjectRuntime(
  target: ChatProjectTarget,
  sessionFile: string | undefined,
  factory: RuntimeFactory = defaultRuntimeFactory,
  options: ProjectRuntimeOptions = {},
): Promise<ProjectRuntime> {
  const purpose = options.purpose ?? DEFAULT_SESSION_PURPOSE;
  if (active !== null) {
    const sameProject = active.projectRoot === target.root;
    const sameSession = sessionFile !== undefined && active.sessionFile === sessionFile;
    if (sameProject && sameSession && active.purpose === purpose) {
      // 复用前同步一次激活模型/思考强度：设置页的变更只影响新请求，但必须对**下一个**请求生效
      // （否则 ChatPanel 已乐观显示新模型、对话仍用旧模型）
      await applyActiveSettings(active.runtime);
      return active.runtime;
    }
    disposeProjectRuntime(); // 换项目/换会话：旧运行时连同其在途流一起退休
  }
  const runtime = await factory({
    target,
    sessionFile,
    ...(options.purpose === undefined ? {} : { purpose: options.purpose }),
    ...(options.deduction === undefined ? {} : { deduction: options.deduction }),
  });
  active = { projectRoot: target.root, sessionFile: runtime.session.sessionFile, purpose, runtime };
  return runtime;
}

/**
 * 释放运行时：中止在途流 → dispose 会话订阅 → 清空提案仓。
 * 项目切换/关闭时由 project-context.ts 的 setCurrentProject 单点调用。
 */
export function disposeProjectRuntime(): void {
  abortActiveChats();
  const previous = active;
  active = null;
  previous?.runtime.dispose();
  // 未确认提案随项目/会话切换作废（docs/design/30-agent-loop.md §2）
  defaultProposalStore.clear();
}

// ============ 在途流登记（单项目单流 + 项目切换可中止） ============

interface ActiveChat {
  projectRoot: string;
  abort: (() => void) | null;
}

const activeChats = new Set<ActiveChat>();

export interface ActiveChatHandle {
  /** 运行时就绪后登记中止回调（`() => session.abort()`） */
  setAbort(abort: () => void): void;
  /** 流结束（任何退出路径）时释放占位 */
  release(): void;
}

/** 该项目的在途流是否已存在（重复进入 → 409 CHAT_BUSY） */
export function hasActiveChat(projectRoot: string): boolean {
  for (const chat of activeChats) {
    if (chat.projectRoot === projectRoot) return true;
  }
  return false;
}

/** 占用「本项目在途流」名额（**同步**：与 hasActiveChat 相邻调用即可避免竞态窗口） */
export function beginActiveChat(projectRoot: string): ActiveChatHandle {
  const chat: ActiveChat = { projectRoot, abort: null };
  activeChats.add(chat);
  return {
    setAbort: (abort) => {
      chat.abort = abort;
    },
    release: () => {
      activeChats.delete(chat);
    },
  };
}

/** 中止全部在途流（项目切换/关闭时；未就绪的占位跳过） */
export function abortActiveChats(): void {
  for (const chat of [...activeChats]) chat.abort?.();
}

// ============ 会话级在途登记（DELETE 的并发防线） ============

const inFlightSessions = new Map<string, number>();

/** 登记会话在途（同一会话并发流可重复登记） */
export function enterInFlightSession(sessionId: string): void {
  inFlightSessions.set(sessionId, (inFlightSessions.get(sessionId) ?? 0) + 1);
}

/** 注销会话在途（归零即删条目） */
export function leaveInFlightSession(sessionId: string): void {
  const next = (inFlightSessions.get(sessionId) ?? 1) - 1;
  if (next <= 0) inFlightSessions.delete(sessionId);
  else inFlightSessions.set(sessionId, next);
}

/** 该会话是否有在途流（删除端点用：拒删在途会话，防流把文件原地重建） */
export function isSessionInFlight(sessionId: string): boolean {
  return (inFlightSessions.get(sessionId) ?? 0) > 0;
}
