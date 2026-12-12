import type { DeductionPromoteRes, OutlineTree } from "@whispering233/ai-editor-shared";
import { ApiError } from "./api";
import { findNode, numberOutline } from "./outline-tree";

export interface PromoteResultChapter {
  id: string;
  label: string | null;
  title: string;
}

export interface PromoteResultSegment {
  draftId: string;
  name: string;
  chapterCount: number;
  chapters: PromoteResultChapter[];
}

export interface PromoteResultView {
  segments: PromoteResultSegment[];
  volumeTitle: string | null;
  chapters: PromoteResultChapter[];
}

function chapterTitleOf(
  nodeTitles: ReadonlyMap<string, string>,
  tree: OutlineTree | null,
  id: string,
): string {
  const fromResponse = nodeTitles.get(id);
  if (fromResponse !== undefined) return fromResponse;
  return findNode(tree?.children ?? [], id)?.title ?? "";
}

export function promoteResultView(
  res: DeductionPromoteRes,
  tree: OutlineTree | null,
): PromoteResultView {
  const nodeTitles = new Map(res.nodes.map((node) => [node.id, node.title]));
  const labels = numberOutline(tree).labels;
  const chapterOf = (id: string): PromoteResultChapter => ({
    id,
    label: labels.get(id) ?? null,
    title: chapterTitleOf(nodeTitles, tree, id),
  });
  const segments: PromoteResultSegment[] = res.promoted.map((entry) => {
    const chapters = entry.createdNodeIds.map(chapterOf);
    return {
      draftId: entry.draftId,
      name: entry.name,
      chapterCount: chapters.length,
      chapters,
    };
  });
  const volumeId = res.promoted[0]?.volumeId ?? "";
  return {
    segments,
    volumeTitle:
      volumeId === "" ? null : (findNode(tree?.children ?? [], volumeId)?.title ?? null),
    chapters: segments.flatMap((segment) => segment.chapters),
  };
}

export interface PromoteFailure {
  kind: "anchor" | "ancestor" | "other";
  message: string;
}

export function promoteFailure(err: unknown): PromoteFailure {
  if (err instanceof ApiError) {
    if (err.code === "DEDUCTION_ANCHOR_BROKEN") {
      return { kind: "anchor", message: "起点已失效：副大纲或起点章 / 卷已被彻底删除" };
    }
    if (err.code === "OUTLINE_ANCESTOR_DELETED") {
      return { kind: "ancestor", message: "起点所在卷已在回收站" };
    }
    return { kind: "other", message: err.message };
  }
  return { kind: "other", message: "提升失败，请重试" };
}

export const PROMOTE_CONFIRM = {
  title: "提升为主大纲？",
  description:
    "会从起点之后追加这份副大纲的章，不删除任何既有章节；提升后这份副大纲冻结为只读。",
} as const;

export function promoteBlockedReason(input: {
  loaded: boolean;
  promoted: boolean;
  anchorBroken: boolean;
}): string | null {
  if (!input.loaded) return "副大纲还没加载完";
  if (input.promoted) return "已提升，内容已冻结";
  if (input.anchorBroken) return "起点已失效，无法提升";
  return null;
}