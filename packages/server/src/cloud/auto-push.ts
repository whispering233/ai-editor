import { AUTO_PUSH_THROTTLE_MS } from "@whispering233/ai-editor-shared";
import { hasFileChangesSince, hasUnbackedChanges } from "../backup.js";
import { HttpError } from "../middleware/error.js";
import type { ProjectContext } from "../project-context.js";
import { readAutoPush, readBookState, readWebdavConfig, writeBookState, type CloudBookState } from "./state.js";
import { pushBackup } from "./sync.js";

export interface AutoPushOptions {
  throttleMs?: number;
  now?: () => number;
}

function autoPushOff(): boolean {
  return readWebdavConfig() === null || !readAutoPush();
}

function safeWriteBookState(projectId: string, patch: CloudBookState): void {
  try {
    writeBookState(projectId, patch);
  } catch (err) {
    console.error("[cloud] 自动推送状态写入失败（忽略，下次重试）:", err);
  }
}

function recordFailure(project: ProjectContext, err: unknown, atMillis: number): void {
  const code = err instanceof HttpError ? err.code : "INTERNAL_ERROR";
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[cloud] 自动推送失败（只记状态，不阻塞）: ${code} ${message}`);
  safeWriteBookState(project.config.id, {
    lastAutoPushError: { code, message, at: new Date(atMillis).toISOString() },
  });
}

async function pushOnce(
  project: ProjectContext,
  options: { writeThrottle: boolean; atMillis: number },
): Promise<boolean> {
  try {
    await pushBackup(project);
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) return false;
    recordFailure(project, err, options.atMillis);
    return false;
  }
  safeWriteBookState(project.config.id, {
    ...(options.writeThrottle ? { lastAutoPushAt: new Date(options.atMillis).toISOString() } : {}),
  });
  return true;
}

export async function maybeAutoPush(project: ProjectContext, options: AutoPushOptions = {}): Promise<boolean> {
  if (autoPushOff()) return false;
  const now = options.now ?? Date.now;
  const throttleMs = options.throttleMs ?? AUTO_PUSH_THROTTLE_MS;
  const state = readBookState(project.config.id);

  const lastAutoPushAt = state?.lastAutoPushAt;
  if (typeof lastAutoPushAt === "string") {
    const last = Date.parse(lastAutoPushAt);
    if (!Number.isNaN(last) && now() - last < throttleMs) return false;
  }

  if (hasUnbackedChanges(project)) return false;

  const lastSyncAt = state?.lastSyncAt;
  const changed =
    typeof lastSyncAt !== "string" ||
    Number.isNaN(Date.parse(lastSyncAt)) ||
    hasFileChangesSince(project, new Date(lastSyncAt));
  if (!changed) return false;

  return pushOnce(project, { writeThrottle: true, atMillis: now() });
}

export async function autoPushOnClose(project: ProjectContext): Promise<void> {
  if (autoPushOff()) return;
  if (hasUnbackedChanges(project)) return;
  const lastSyncAt = readBookState(project.config.id)?.lastSyncAt;
  const changed =
    typeof lastSyncAt !== "string" ||
    Number.isNaN(Date.parse(lastSyncAt)) ||
    hasFileChangesSince(project, new Date(lastSyncAt));
  if (!changed) return;
  await pushOnce(project, { writeThrottle: false, atMillis: Date.now() });
}

export async function autoPushAfterManualBackup(project: ProjectContext): Promise<void> {
  if (autoPushOff()) return;
  await pushOnce(project, { writeThrottle: false, atMillis: Date.now() });
}
