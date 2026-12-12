import {
  TOOL_DETAILS_TO_CLIENT,
  type PracticePieceSummary,
} from "@whispering233/ai-editor-shared";
import { ApiError, CLIENT_NETWORK_ERROR, updatePracticePieceDraft } from "./api";

export type FreePracticeStatus = "待出题" | "待写稿" | "待点评" | "已点评";

export function freePracticeTopicText(topic: unknown): string {
  return typeof topic === "string" ? topic.trim() : "";
}

export function freePracticeStatus(
  piece: Pick<PracticePieceSummary, "topic" | "hasDraft" | "hasFeedback">,
): FreePracticeStatus {
  if (freePracticeTopicText(piece.topic) === "") return "待出题";
  if (piece.hasFeedback) return "已点评";
  if (piece.hasDraft) return "待点评";
  return "待写稿";
}

export const FREE_TOPIC_TEXT = "待出题";

export function freePracticeTopicLabel(topic: unknown): string {
  const trimmed = freePracticeTopicText(topic);
  return trimmed === "" ? `（${FREE_TOPIC_TEXT}）` : trimmed;
}

export function freePracticeTopicTitle(topic: unknown): string {
  const trimmed = freePracticeTopicText(topic);
  return trimmed === "" ? FREE_TOPIC_TEXT : trimmed;
}

export const FREE_TOPIC_MESSAGE = "请出一道练习题目";

export const FREE_REVIEW_MESSAGE = "请点评我的自由练习稿";

export interface FreeSaveFailure {
  code: string;
  message: string;
}

export interface FreeSaveDeps {
  pieceId: string;
  draft: string;
  onSaved: (updatedAt: string) => void;
  onFailed: (failure: FreeSaveFailure) => void;
}

export async function saveFreeDraft(deps: FreeSaveDeps): Promise<boolean> {
  try {
    const res = await updatePracticePieceDraft(deps.pieceId, deps.draft);
    deps.onSaved(res.updatedAt);
    return true;
  } catch (err) {
    deps.onFailed({
      code: err instanceof ApiError ? err.code : CLIENT_NETWORK_ERROR,
      message: err instanceof ApiError ? err.message : "保存失败，请重试",
    });
    return false;
  }
}

export function freePracticeSignalPieceId(
  frame: { tool: string; args?: unknown } | null,
): string | null {
  if (frame === null) return null;
  if (!(TOOL_DETAILS_TO_CLIENT as readonly string[]).includes(frame.tool)) return null;
  const args = frame.args;
  if (typeof args !== "object" || args === null) return null;
  const pieceId = (args as { piece_id?: unknown }).piece_id;
  return typeof pieceId === "string" ? pieceId : null;
}

export function shouldRefreshFreePiece(args: {
  seq: number | null;
  seqConsumed: number | null;
  signalPieceId: string | null;
  pieceId: string;
}): boolean {
  if (args.seq === null || args.seq === args.seqConsumed) return false;
  return args.signalPieceId !== null && args.signalPieceId === args.pieceId;
}
