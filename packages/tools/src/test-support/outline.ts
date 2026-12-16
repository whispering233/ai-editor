import { expect } from "vitest";
import type { OutlineFileNode, OutlineFileTree } from "@whispering233/ai-editor-shared";
import { findOutlineNode, readOutlineFile, writeOutlineFile } from "@whispering233/ai-editor-db";

export interface OutlineSeedNode {
  id: string;
  type: "volume" | "chapter" | "scene";
  title?: string;
  summary?: string;
  deleted?: boolean;
  children?: readonly OutlineSeedNode[];
}

const CN_NUMERALS = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

function defaultTitle(id: string, type: OutlineSeedNode["type"]): string {
  const n = Number(id.split("-")[1]);
  if (!Number.isInteger(n) || n < 1 || n >= CN_NUMERALS.length) return id;
  const label = CN_NUMERALS[n];
  return type === "volume" ? `第${label}卷` : type === "chapter" ? `第${label}章` : `场景${label}`;
}

export function outlineTree(t0: string, roots: readonly OutlineSeedNode[]): OutlineFileTree {
  const build = (node: OutlineSeedNode): OutlineFileNode => ({
    id: node.id,
    type: node.type,
    title: node.title ?? defaultTitle(node.id, node.type),
    updated_at: t0,
    ...(node.summary === undefined ? {} : { summary: node.summary }),
    ...(node.deleted ? { deleted: true } : {}),
    ...(node.children === undefined ? {} : { children: node.children.map(build) }),
  } as OutlineFileNode);
  return { id: "root", type: "root", schema_version: 1, children: roots.map(build) } as OutlineFileTree;
}

export function seedOutlineTree(t0: string): OutlineFileTree {
  return outlineTree(t0, [
    {
      id: "vol-1",
      type: "volume",
      children: [
        {
          id: "ch-1",
          type: "chapter",
          children: [
            { id: "sc-1", type: "scene" },
            { id: "sc-2", type: "scene" },
          ],
        },
      ],
    },
  ]);
}

export function seedOutlineTreeSingleScene(t0: string): OutlineFileTree {
  return outlineTree(t0, [
    {
      id: "vol-1",
      type: "volume",
      children: [{ id: "ch-1", type: "chapter", children: [{ id: "sc-1", type: "scene" }] }],
    },
  ]);
}

export function softDeleteNode(input: { dir: string; nodeId: string; now: string }): void {
  const tree = readOutlineFile(input.dir);
  const node = findOutlineNode(tree, input.nodeId);
  expect(node).toBeDefined();
  node!.deleted = true;
  node!.deleted_at = input.now;
  writeOutlineFile(input.dir, tree);
}
