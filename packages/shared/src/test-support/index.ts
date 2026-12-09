// shared 测试装配基座（唯一入口）
//
// 约定与边界见 `docs/design/build.md`「测试装配（test-support）」：只搬 fixture **构造样板**
// （大纲树的根信封 + 判别键 `type` + 版本戳），节点的 id / title / 软删标记 / data 等**取值**
// 留在用例里（DAMP，不是 DRY：改字段名时该红的地方仍会红）。每个导出最多 2 个参数
// （版本戳由工厂绑定，属于「传数据不传开关」）。

import type {
  OutlineFileChapter,
  OutlineFileScene,
  OutlineFileTree,
  OutlineFileVolume,
  OutlineNode,
  OutlineTree,
} from "../types/outline.js";

type OutlineFileNode = OutlineFileVolume | OutlineFileChapter | OutlineFileScene;

/** API 形态大纲节点构造器（camelCase 信封） */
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

/** outline.json 存储形态构造器（snake_case 信封） */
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
