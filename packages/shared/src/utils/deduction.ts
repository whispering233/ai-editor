export interface DeductionTreeNode {
  id: string;
  type: string;
  title: string;
  deleted?: boolean;
  children?: DeductionTreeNode[];
}

export interface DeductionPremiseAnchor {
  kind: string;
  chapter_id?: string;
  draft_id?: string;
  volume_id?: string;
}

export interface DeductionTreeLike {
  children: DeductionTreeNode[];
}

function visibleChapters(tree: DeductionTreeLike | null): { id: string; title: string }[] {
  const out: { id: string; title: string }[] = [];
  const visit = (nodes: DeductionTreeNode[]): void => {
    for (const node of nodes) {
      if (node.deleted === true) continue;
      if (node.type === "chapter") out.push({ id: node.id, title: node.title });
      if (node.children) visit(node.children);
    }
  };
  visit(tree?.children ?? []);
  return out;
}

export function orderVisibleChapters(tree: DeductionTreeLike | null): string[] {
  return visibleChapters(tree).map((chapter) => chapter.id);
}

export type DeductionMarkRole = "single" | "start" | "node" | "end";

export interface DeductionMark {
  nodeId: string;
  index: number;
  role: DeductionMarkRole;
  label: string;
  chapterNumber: number;
  title: string;
}

function visibleVolumeOf(tree: DeductionTreeLike | null, volumeId: string): DeductionTreeNode | undefined {
  const volume = tree?.children.find((node) => node.id === volumeId);
  if (volume === undefined || volume.deleted === true || volume.type !== "volume") return undefined;
  return volume;
}

export function volumeHasVisibleChapter(tree: DeductionTreeLike | null, volumeId: string): boolean {
  const volume = visibleVolumeOf(tree, volumeId);
  if (volume === undefined) return false;
  return (volume.children ?? []).some((child) => child.deleted !== true && child.type === "chapter");
}

export function deductionPremiseApplies(
  tree: DeductionTreeLike | null,
  anchor: DeductionPremiseAnchor | null,
  parentCandidateId: string | null | undefined,
): boolean {
  if (parentCandidateId !== null && parentCandidateId !== undefined) return false;
  if (anchor === null || anchor.kind !== "volume" || anchor.volume_id === undefined) return false;
  const volume = visibleVolumeOf(tree, anchor.volume_id);
  if (volume === undefined) return false;
  return !(volume.children ?? []).some((child) => child.deleted !== true && child.type === "chapter");
}

export function buildDeductionMarks(
  tree: DeductionTreeLike | null,
  nodeIds: readonly string[],
): DeductionMark[] {
  const wanted = new Set(Array.isArray(nodeIds) ? nodeIds : []);
  const marked = visibleChapters(tree)
    .map((chapter, i) => ({ ...chapter, chapterNumber: i + 1 }))
    .filter((chapter) => wanted.has(chapter.id));
  const total = marked.length;
  return marked.map((chapter, i) => {
    const index = i + 1;
    const role: DeductionMarkRole =
      total === 1 ? "single" : i === 0 ? "start" : i === total - 1 ? "end" : "node";
    const label =
      role === "single"
        ? "推演边界"
        : role === "start"
          ? "边界起点"
          : role === "end"
            ? "边界终点"
            : `边界 ${index}`;
    return {
      nodeId: chapter.id,
      index,
      role,
      label,
      chapterNumber: chapter.chapterNumber,
      title: chapter.title,
    };
  });
}
