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
import type { AnnotationReviewToolContext, DeductionToolContext } from "@whispering233/ai-editor-tools";
import { applyActiveSettings, getModelRuntime, getSettingsManager } from "./model-runtime.js";
import { readBookPromptOverrides } from "./prompts-config.js";
import { createDeepSeekWebSearch } from "./web-search.js";
import { createDeepSeekFetch } from "./fetch.js";

export interface ChatProjectTarget {
  root: string;
  projectId: string;
  db: Db;
  kind: WorkspaceKind;
  premise: string;
  logline: string;
}

interface RuntimeRequest {
  target: ChatProjectTarget;
  sessionFile?: string;
  purpose?: SessionPurpose;
  deduction?: DeductionToolContext;
  annotationReview?: AnnotationReviewToolContext;
}

export type RuntimeFactory = (request: RuntimeRequest) => Promise<ProjectRuntime>;

export const defaultRuntimeFactory: RuntimeFactory = async ({
  target,
  sessionFile,
  purpose,
  deduction,
  annotationReview,
}) => {
  const usePurposeSessionsDir = purpose !== undefined && purpose !== "chat" && sessionFile === undefined;
  const input: ProjectRuntimeInput = {
    projectRoot: target.root,
    kind: target.kind,
    ...(purpose === undefined ? {} : { purpose }),
    toolContext: {
      db: target.db,
      outlineDir: target.root,
      projectId: target.projectId,
      webSearch: createDeepSeekWebSearch(),
      fetchPage: createDeepSeekFetch(),
      ...(deduction === undefined ? {} : { deduction }),
      ...(annotationReview === undefined ? {} : { annotationReview }),
    },
    ...(usePurposeSessionsDir ? {} : { sessionManager: openProjectSessionManager(target.root, sessionFile) }),
    promptOverrides: readBookPromptOverrides(target.root, target.kind),
    ...(target.kind === "novel" ? { logline: target.logline, premise: target.premise } : {}),
    modelRuntime: await getModelRuntime(),
    settingsManager: getSettingsManager(),
  };
  return createProjectRuntime(input);
};

interface ActiveRuntime {
  projectRoot: string;
  sessionFile: string | undefined;
  purpose: SessionPurpose;
  annotationGateKey: string | undefined;
  runtime: ProjectRuntime;
}

const STREAM_KIND_BY_PURPOSE: Record<SessionPurpose, ActiveStreamKind> = {
  chat: "chat",
  deduction: "chat",
  completion: "completion",
};

const runtimeSlots = new Map<SessionPurpose, ActiveRuntime>();

export interface ProjectRuntimeOptions {
  purpose?: SessionPurpose;
  deduction?: DeductionToolContext;
  annotationReview?: AnnotationReviewToolContext;
}

function annotationGateKeyOf(review: AnnotationReviewToolContext | undefined): string | undefined {
  return review === undefined ? undefined : `${review.chapterId}\u0000${review.chapterText}`;
}

export async function acquireProjectRuntime(
  target: ChatProjectTarget,
  sessionFile: string | undefined,
  factory: RuntimeFactory = defaultRuntimeFactory,
  options: ProjectRuntimeOptions = {},
): Promise<ProjectRuntime> {
  const purpose = options.purpose ?? DEFAULT_SESSION_PURPOSE;
  const existing = runtimeSlots.get(purpose);
  if (existing !== undefined) {
    const sameGate = existing.annotationGateKey === annotationGateKeyOf(options.annotationReview);
    if (
      existing.projectRoot === target.root &&
      sessionFile !== undefined &&
      existing.sessionFile === sessionFile &&
      sameGate
    ) {
      await applyActiveSettings(existing.runtime);
      return existing.runtime;
    }
    abortActiveStreams(existing.projectRoot, STREAM_KIND_BY_PURPOSE[purpose]);
    existing.runtime.dispose();
    runtimeSlots.delete(purpose);
  }
  const runtime = await factory({
    target,
    ...(sessionFile === undefined ? {} : { sessionFile }),
    ...(options.purpose === undefined ? {} : { purpose: options.purpose }),
    ...(options.deduction === undefined ? {} : { deduction: options.deduction }),
    ...(options.annotationReview === undefined ? {} : { annotationReview: options.annotationReview }),
  });
  runtimeSlots.set(purpose, {
    projectRoot: target.root,
    sessionFile: runtime.session.sessionFile,
    purpose,
    annotationGateKey: annotationGateKeyOf(options.annotationReview),
    runtime,
  });
  return runtime;
}

export function disposeProjectRuntime(): void {
  abortActiveStreams();
  for (const slot of runtimeSlots.values()) slot.runtime.dispose();
  runtimeSlots.clear();
  defaultProposalStore.clear();
}

export type ActiveStreamKind = "chat" | "completion";

interface ActiveStream {
  projectRoot: string;
  kind: ActiveStreamKind;
  abort: (() => void) | null;
}

const activeStreams = new Set<ActiveStream>();

export interface ActiveStreamHandle {
  setAbort(abort: () => void): void;
  release(): void;
}

export function hasActiveChat(projectRoot: string): boolean {
  return hasActiveStream(projectRoot, "chat");
}

export function hasActiveStream(projectRoot: string, kind?: ActiveStreamKind): boolean {
  for (const stream of activeStreams) {
    if (stream.projectRoot !== projectRoot) continue;
    if (kind === undefined || stream.kind === kind) return true;
  }
  return false;
}

export function beginActiveStream(projectRoot: string, kind: ActiveStreamKind): ActiveStreamHandle {
  const stream: ActiveStream = { projectRoot, kind, abort: null };
  activeStreams.add(stream);
  return {
    setAbort: (abort) => {
      stream.abort = abort;
    },
    release: () => {
      activeStreams.delete(stream);
    },
  };
}

export function beginActiveChat(projectRoot: string): ActiveStreamHandle {
  return beginActiveStream(projectRoot, "chat");
}

export function abortActiveStreams(projectRoot?: string, kind?: ActiveStreamKind): void {
  for (const stream of [...activeStreams]) {
    if (projectRoot !== undefined && stream.projectRoot !== projectRoot) continue;
    if (kind !== undefined && stream.kind !== kind) continue;
    stream.abort?.();
  }
}

const inFlightSessions = new Map<string, number>();

export function enterInFlightSession(sessionId: string): void {
  inFlightSessions.set(sessionId, (inFlightSessions.get(sessionId) ?? 0) + 1);
}

export function leaveInFlightSession(sessionId: string): void {
  const next = (inFlightSessions.get(sessionId) ?? 1) - 1;
  if (next <= 0) inFlightSessions.delete(sessionId);
  else inFlightSessions.set(sessionId, next);
}

export function isSessionInFlight(sessionId: string): boolean {
  return (inFlightSessions.get(sessionId) ?? 0) > 0;
}
