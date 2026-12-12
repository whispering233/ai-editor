import type {
  DeductionAnchor,
  DeductionCandidate,
  DeductionRound,
  OutlineTree,
} from "@whispering233/ai-editor-shared";
import { findNode, numberOutline } from "./outline-tree";

export interface DeductionPathLevel {
  round: DeductionRound;
  selected: DeductionCandidate | null;
}

export interface DeductionPath {
  levels: DeductionPathLevel[];
  leafRoundId: string | null;
}

function levelOf(round: DeductionRound): DeductionPathLevel {
  const selected =
    round.selectedCandidateId === null
      ? null
      : (round.candidates.find((candidate) => candidate.id === round.selectedCandidateId) ?? null);
  return { round, selected };
}

export function buildDeductionPath(rounds: readonly DeductionRound[]): DeductionPath {
  if (rounds.length === 0) return { levels: [], leafRoundId: null };
  const childOf = new Map<string, DeductionRound>();
  for (const round of rounds) {
    if (round.parentCandidateId !== null) childOf.set(round.parentCandidateId, round);
  }
  const visited = new Set<string>();
  const levels: DeductionPathLevel[] = [];
  let current: DeductionRound | undefined =
    rounds.find((round) => round.parentCandidateId === null) ?? rounds[0];
  while (current !== undefined && !visited.has(current.id)) {
    visited.add(current.id);
    const level = levelOf(current);
    levels.push(level);
    current = level.selected === null ? undefined : childOf.get(level.selected.id);
  }
  for (const round of rounds) {
    if (visited.has(round.id)) continue;
    visited.add(round.id);
    levels.push(levelOf(round));
  }
  return { levels, leafRoundId: levels[levels.length - 1]?.round.id ?? null };
}

export function viewedPathLevel(
  path: DeductionPath,
  roundId: string | null,
): DeductionPathLevel | null {
  if (roundId !== null) {
    const hit = path.levels.find((level) => level.round.id === roundId);
    if (hit !== undefined) return hit;
  }
  return path.levels[path.levels.length - 1] ?? null;
}

export interface DeductionAnchorMeta {
  text: string;
  broken: boolean;
}

export function deductionAnchorMeta(
  anchor: DeductionAnchor,
  outline: OutlineTree | null,
): DeductionAnchorMeta {
  if (anchor.kind === "draft") return { text: "起点 · 副大纲生成章", broken: false };
  if (anchor.kind === "volume") {
    const node = findNode(outline?.children ?? [], anchor.volume_id);
    const label = numberOutline(outline).labels.get(anchor.volume_id);
    if (node === null || node.type !== "volume" || label === undefined) {
      return { text: "起点已失效", broken: true };
    }
    const hasChapter = (node.children ?? []).some((chapter) => chapter.deleted !== true);
    return { text: `起点 · ${label} ${hasChapter ? "卷末" : "卷首（暂无章）"}`, broken: false };
  }
  const node = findNode(outline?.children ?? [], anchor.chapter_id);
  const label = numberOutline(outline).labels.get(anchor.chapter_id);
  if (node === null || label === undefined) return { text: "起点已失效", broken: true };
  return { text: `起点 · ${label} ${node.title}`, broken: false };
}