import type { OutlineFileTree } from "@whispering233/ai-editor-shared";

export function seedOutlineTreeSingleSceneCompact(t0: string): OutlineFileTree {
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
            ],
          },
        ],
      },
    ],
  };
}
