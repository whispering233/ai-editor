import type { OutlineFileNode, OutlineFileTree } from "@whispering233/ai-editor-shared";
import { findOutlineNode, readOutlineFile, writeOutlineFile } from "../storage/outline.js";

export interface OutlineSeedNode {
  id: string;
  type: "volume" | "chapter" | "scene";
  title: string;
  updatedAt?: string;
  deleted?: boolean;
  deletedAt?: string;
  children?: OutlineSeedNode[];
}

function buildOutlineNode(t0: string, node: OutlineSeedNode): OutlineFileNode {
  return {
    id: node.id,
    type: node.type,
    title: node.title,
    updated_at: node.updatedAt ?? t0,
    ...(node.deleted === true ? { deleted: true } : {}),
    ...(node.deletedAt === undefined ? {} : { deleted_at: node.deletedAt }),
    ...(node.children !== undefined ? { children: node.children.map((child) => buildOutlineNode(t0, child)) } : {}),
  } as OutlineFileNode;
}

export function outlineSeed(t0: string, roots: OutlineSeedNode[]): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: 1,
    children: roots.map((node) => buildOutlineNode(t0, node)) as OutlineFileTree["children"],
  };
}

export function softDeleteOutlineNode(input: { dir: string; nodeId: string; now: string }): void {
  const tree = readOutlineFile(input.dir);
  const node = findOutlineNode(tree, input.nodeId)!;
  node.deleted = true;
  node.deleted_at = input.now;
  writeOutlineFile(input.dir, tree);
}
