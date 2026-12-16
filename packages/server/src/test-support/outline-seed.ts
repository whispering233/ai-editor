import type { OutlineFileNode, OutlineFileTree } from "@whispering233/ai-editor-shared";
import { SCHEMA_VERSION } from "@whispering233/ai-editor-db";

export interface OutlineSeedNode {
  id: string;
  type: "volume" | "chapter" | "scene";
  title: string;
  updatedAt?: string;
  deleted?: boolean;
  deletedAt?: string;
  summary?: string;
  data?: Record<string, unknown>;
  extra?: Record<string, unknown>;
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
    ...(node.summary === undefined ? {} : { summary: node.summary }),
    ...(node.data === undefined ? {} : { data: node.data }),
    ...(node.extra ?? {}),
    ...(node.children === undefined ? {} : { children: node.children.map((child) => buildOutlineNode(t0, child)) }),
  } as OutlineFileNode;
}

export function outlineSeed(t0: string, roots: OutlineSeedNode[]): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: roots.map((node) => buildOutlineNode(t0, node)) as OutlineFileTree["children"],
  };
}

export function outlineTree(children: OutlineFileNode[]): OutlineFileTree {
  return { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: children as OutlineFileTree["children"] };
}

export function emptyOutline(): OutlineFileTree {
  return outlineSeed("", []);
}
