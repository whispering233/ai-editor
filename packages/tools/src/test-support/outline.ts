import { expect } from "vitest";
import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import { findOutlineNode, readOutlineFile, writeOutlineFile } from "@whispering233/ai-editor-db";

export function seedOutlineTree(t0: string): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: 1,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "第一卷",
        updated_at: t0,
        children: [
          {
            id: "ch-1",
            type: "chapter",
            title: "第一章",
            updated_at: t0,
            children: [
              { id: "sc-1", type: "scene", title: "场景一", updated_at: t0 },
              { id: "sc-2", type: "scene", title: "场景二", updated_at: t0 },
            ],
          },
        ],
      },
    ],
  };
}

export function seedOutlineTreeSingleScene(t0: string): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: 1,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "第一卷",
        updated_at: t0,
        children: [
          {
            id: "ch-1",
            type: "chapter",
            title: "第一章",
            updated_at: t0,
            children: [{ id: "sc-1", type: "scene", title: "场景一", updated_at: t0 }],
          },
        ],
      },
    ],
  };
}

export function softDeleteNode(input: { dir: string; nodeId: string; now: string }): void {
  const tree = readOutlineFile(input.dir);
  const node = findOutlineNode(tree, input.nodeId);
  expect(node).toBeDefined();
  node!.deleted = true;
  node!.deleted_at = input.now;
  writeOutlineFile(input.dir, tree);
}
