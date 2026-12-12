import { orderVisibleChapters } from "./deduction.js";
import type { DeductionTreeLike } from "./deduction.js";

export interface OutlineVolumeNumber {
  volumeId: string;
  volumeTitle: string;
  volumeLabel: string;
}

export interface OutlineChapterNumber {
  chapterId: string;
  chapterTitle: string;
  chapterNumber: number;
  chapterLabel: string;
  volumeId: string;
  volumeLabel: string;
  volumeTitle: string;
}

export interface VisibleOutlineNumbering {
  volumes: OutlineVolumeNumber[];
  chapters: OutlineChapterNumber[];
}

type ChapterOwner = Pick<
  OutlineChapterNumber,
  "chapterTitle" | "volumeId" | "volumeLabel" | "volumeTitle"
>;

export function numberVisibleOutline(tree: DeductionTreeLike | null): VisibleOutlineNumbering {
  const volumes: OutlineVolumeNumber[] = [];
  const owners = new Map<string, ChapterOwner>();
  for (const node of tree?.children ?? []) {
    if (node.deleted === true) continue;
    if (node.type === "chapter") {
      owners.set(node.id, {
        chapterTitle: node.title,
        volumeId: "",
        volumeLabel: "",
        volumeTitle: "",
      });
      continue;
    }
    if (node.type !== "volume") continue;
    const volumeLabel = `第${volumes.length + 1}卷`;
    volumes.push({ volumeId: node.id, volumeTitle: node.title, volumeLabel });
    for (const child of node.children ?? []) {
      if (child.deleted === true || child.type !== "chapter") continue;
      owners.set(child.id, {
        chapterTitle: child.title,
        volumeId: node.id,
        volumeLabel,
        volumeTitle: node.title,
      });
    }
  }
  const chapters: OutlineChapterNumber[] = [];
  orderVisibleChapters(tree).forEach((chapterId, i) => {
    const owner = owners.get(chapterId);
    if (owner === undefined) return;
    chapters.push({
      chapterId,
      chapterNumber: i + 1,
      chapterLabel: `第${i + 1}章`,
      chapterTitle: owner.chapterTitle,
      volumeId: owner.volumeId,
      volumeLabel: owner.volumeLabel,
      volumeTitle: owner.volumeTitle,
    });
  });
  return { volumes, chapters };
}
