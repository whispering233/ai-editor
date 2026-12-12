import type { Db } from "@whispering233/ai-editor-db";
import type { DeductionParams } from "@whispering233/ai-editor-shared";
import type { FetchPagePort } from "./schemas/fetch.js";
import type { WebSearchPort } from "./schemas/web-search.js";

export interface DeductionToolContext {
  sessionId: string;
  parentCandidateId?: string;
  replaceRoundId?: string;
  params: DeductionParams;
}
export interface ToolContext {
  db: Db;
  outlineDir: string;
  projectId: string;
  webSearch?: WebSearchPort;
  fetchPage?: FetchPagePort;
  deduction?: DeductionToolContext;
  annotationReview?: AnnotationReviewToolContext;
}

export interface AnnotationReviewToolContext {
  chapterId: string;
  chapterText: string;
}
