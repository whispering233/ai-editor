import type {
  OutlineFileChapter,
  OutlineFileScene,
  OutlineFileTree,
  OutlineFileVolume,
  OutlineNode,
  OutlineTree,
} from "../types/outline.js";

type OutlineFileNode = OutlineFileVolume | OutlineFileChapter | OutlineFileScene;

export function outlineNodes(updatedAt: string) {
  return {
    tree: (children: OutlineTree["children"]): OutlineTree => ({
      id: "root",
      type: "root",
      schemaVersion: 1,
      children,
    }),
    node: <Type extends OutlineNode["type"]>(
      type: Type,
      props: Omit<Extract<OutlineNode, { type: Type }>, "type" | "updatedAt"> & { updatedAt?: string },
    ): Extract<OutlineNode, { type: Type }> => ({ type, updatedAt, ...props }) as Extract<OutlineNode, { type: Type }>,
  };
}

export function outlineFileNodes(updated_at: string) {
  return {
    tree: (children: OutlineFileTree["children"]): OutlineFileTree => ({
      id: "root",
      type: "root",
      schema_version: 1,
      children,
    }),
    node: <Type extends OutlineFileNode["type"]>(
      type: Type,
      props: Omit<Extract<OutlineFileNode, { type: Type }>, "type" | "updated_at"> & { updated_at?: string },
    ): Extract<OutlineFileNode, { type: Type }> =>
      ({ type, updated_at, ...props }) as Extract<OutlineFileNode, { type: Type }>,
  };
}
