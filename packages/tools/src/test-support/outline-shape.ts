import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import { outlineTree, type OutlineSeedNode } from "./outline.js";

export type OutlineChapterShape = number | null;
export type OutlineShape = readonly (readonly OutlineChapterShape[] | OutlineChapterShape)[];

export function outlineShape(t0: string, shape: OutlineShape): OutlineFileTree {
  let chapter = 0;
  let scene = 0;
  let volume = 0;
  const buildChapter = (spec: OutlineChapterShape): OutlineSeedNode => {
    chapter += 1;
    const node: OutlineSeedNode = { id: `ch-${chapter}`, type: "chapter" };
    if (spec === null) return node;
    const children: OutlineSeedNode[] = [];
    for (let i = 0; i < spec; i += 1) {
      scene += 1;
      children.push({ id: `sc-${scene}`, type: "scene" });
    }
    return { ...node, children };
  };
  const roots = shape.map((entry): OutlineSeedNode => {
    if (!Array.isArray(entry)) return buildChapter(entry as OutlineChapterShape);
    volume += 1;
    const node: OutlineSeedNode = { id: `vol-${volume}`, type: "volume" };
    return { ...node, children: (entry as readonly OutlineChapterShape[]).map(buildChapter) };
  });
  return outlineTree(t0, roots);
}
