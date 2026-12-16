import {
  PRACTICE_OTHER_WORK_LABEL,
  TOOL_DETAILS_TO_CLIENT,
  type AuthorEntry,
  type PracticeFeedbackCard,
  type PracticeSampleSummary,
} from "@whispering233/ai-editor-shared";
import { ApiError, CLIENT_NETWORK_ERROR, updatePracticeSampleDraft } from "./api";

export type PracticeSampleStatus = "未写稿" | "待点评" | "已点评";

export function practiceSampleStatus(
  sample: Pick<PracticeSampleSummary, "hasDraft" | "hasFeedback">,
): PracticeSampleStatus {
  if (sample.hasFeedback) return "已点评";
  if (sample.hasDraft) return "待点评";
  return "未写稿";
}

export function practiceWorkLabel(author: AuthorEntry | null, workId: string | null): string {
  if (workId === null || author === null) return PRACTICE_OTHER_WORK_LABEL;
  return author.works.find((work) => work.id === workId)?.name ?? PRACTICE_OTHER_WORK_LABEL;
}

export interface PracticeSampleGroup {
  workId: string | null;
  name: string;
  samples: PracticeSampleSummary[];
}

export function practiceSampleGroups(
  author: AuthorEntry | null,
  samples: PracticeSampleSummary[],
): PracticeSampleGroup[] {
  const groups: PracticeSampleGroup[] = (author?.works ?? []).map((work) => ({
    workId: work.id,
    name: work.name,
    samples: [],
  }));
  const other: PracticeSampleGroup = {
    workId: null,
    name: PRACTICE_OTHER_WORK_LABEL,
    samples: [],
  };
  for (const sample of samples) {
    const group = groups.find((candidate) => candidate.workId === sample.workId) ?? other;
    group.samples.push(sample);
  }
  return [...groups, other]
    .filter((group) => group.samples.length > 0)
    .map((group) => ({
      ...group,
      samples: [...group.samples].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    }));
}

export interface PracticeFeedbackDimension {
  name: string;
  sample_trait: string;
  draft_trait: string;
  sample_quotes: string[];
  draft_quotes: string[];
  advice: string;
}

export interface PracticeFeedbackView {
  summary: string | null;
  dimensions: PracticeFeedbackDimension[];
}

function cardText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function cardQuotes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((quote): quote is string => typeof quote === "string" && quote.trim() !== "");
}

function feedbackDimension(raw: unknown): PracticeFeedbackDimension | null {
  const record = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const dimension: PracticeFeedbackDimension = {
    name: cardText(record.name),
    sample_trait: cardText(record.sample_trait),
    draft_trait: cardText(record.draft_trait),
    sample_quotes: cardQuotes(record.sample_quotes),
    draft_quotes: cardQuotes(record.draft_quotes),
    advice: cardText(record.advice),
  };
  const fields = [dimension.name, dimension.sample_trait, dimension.draft_trait, dimension.advice];
  const hasContent =
    fields.some((text) => text !== "") ||
    dimension.sample_quotes.length > 0 ||
    dimension.draft_quotes.length > 0;
  return hasContent ? dimension : null;
}

export function practiceFeedbackView(
  feedback: PracticeFeedbackCard | null,
): PracticeFeedbackView | null {
  if (feedback === null || typeof feedback !== "object" || Array.isArray(feedback)) return null;
  // SAFETY: 上面的非 null 对象判定后，卡体是「合法 JSON 对象但形状未知」（写入侧校验、读取侧透传）
  const record = feedback as unknown as Record<string, unknown>;
  const rawDimensions = Array.isArray(record.dimensions) ? record.dimensions : [];
  const dimensions = rawDimensions
    .map(feedbackDimension)
    .filter((dimension): dimension is PracticeFeedbackDimension => dimension !== null);
  const summary = cardText(record.summary);
  if (dimensions.length === 0 && summary === "") return null;
  return { summary: summary === "" ? null : summary, dimensions };
}

export interface DraftSaveFailure {
  code: string;
  message: string;
}

export interface DraftSaveParams {
  draft: string;
  onSaved: (updatedAt: string) => void;
  onFailed: (failure: DraftSaveFailure) => void;
}

export async function saveDraftCore(
  update: (id: string, draft: string) => Promise<{ updatedAt: string }>,
  id: string,
  deps: DraftSaveParams,
): Promise<boolean> {
  try {
    const res = await update(id, deps.draft);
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

export type PracticeSaveFailure = DraftSaveFailure;

export interface PracticeSaveDeps extends DraftSaveParams {
  sampleId: string;
}

export async function savePracticeDraft(deps: PracticeSaveDeps): Promise<boolean> {
  return saveDraftCore(updatePracticeSampleDraft, deps.sampleId, deps);
}

export const PRACTICE_REVIEW_MESSAGE = "请点评我的仿写稿";

export function canRequestPracticeReview(
  detail: { draft: string },
  draft: string,
): boolean {
  return detail.draft.trim() !== "" && draft === detail.draft;
}

export function signalIdOfFrame(
  frame: { tool: string; args?: unknown } | null,
  key: "sample_id" | "piece_id",
): string | null {
  if (frame === null) return null;
  if (!(TOOL_DETAILS_TO_CLIENT as readonly string[]).includes(frame.tool)) return null;
  const args = frame.args;
  if (typeof args !== "object" || args === null) return null;
  const id = (args as Record<string, unknown>)[key];
  return typeof id === "string" ? id : null;
}

export function shouldRefreshForSignal(args: {
  seq: number | null;
  consumedSeq: number | null;
  signalId: string | null;
  id: string;
}): boolean {
  if (args.seq === null || args.seq === args.consumedSeq) return false;
  return args.signalId !== null && args.signalId === args.id;
}

export function practiceFeedbackSignalSampleId(
  frame: { tool: string; args?: unknown } | null,
): string | null {
  return signalIdOfFrame(frame, "sample_id");
}

export function shouldRefreshPracticeCard(args: {
  seq: number | null;
  consumedSeq: number | null;
  signalSampleId: string | null;
  sampleId: string;
}): boolean {
  return shouldRefreshForSignal({
    seq: args.seq,
    consumedSeq: args.consumedSeq,
    signalId: args.signalSampleId,
    id: args.sampleId,
  });
}
