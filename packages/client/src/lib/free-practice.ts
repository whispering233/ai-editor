import type { PracticePieceSummary } from "@whispering233/ai-editor-shared";
import { updatePracticePieceDraft } from "./api";
import {
  saveDraftCore,
  shouldRefreshForSignal,
  signalIdOfFrame,
  type DraftSaveFailure,
  type DraftSaveParams,
} from "./practice";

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

export type FreeSaveFailure = DraftSaveFailure;

export interface FreeSaveDeps extends DraftSaveParams {
  pieceId: string;
}

export async function saveFreeDraft(deps: FreeSaveDeps): Promise<boolean> {
  return saveDraftCore(updatePracticePieceDraft, deps.pieceId, deps);
}

export function freePracticeSignalPieceId(
  frame: { tool: string; args?: unknown } | null,
): string | null {
  return signalIdOfFrame(frame, "piece_id");
}

export function shouldRefreshFreePiece(args: {
  seq: number | null;
  seqConsumed: number | null;
  signalPieceId: string | null;
  pieceId: string;
}): boolean {
  return shouldRefreshForSignal({
    seq: args.seq,
    consumedSeq: args.seqConsumed,
    signalId: args.signalPieceId,
    id: args.pieceId,
  });
}
