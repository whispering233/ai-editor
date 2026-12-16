import { expect } from "vitest";
import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import type { Db } from "@whispering233/ai-editor-db";
import type { ServerHandle } from "../index.js";
import { createTestBook } from "./book.js";
import { outlineSeed } from "./outline-seed.js";
import { bootTestServer } from "./server.js";

export function standardOutline(): OutlineFileTree {
  return outlineSeed("2026-08-01T10:00:00Z", [
    {
      id: "vol-1",
      type: "volume",
      title: "第一卷",
      children: [
        {
          id: "ch-1",
          type: "chapter",
          title: "第一章",
          children: [{ id: "sc-1", type: "scene", title: "场景一" }],
        },
      ],
    },
  ]);
}

export async function startNovelWorkspace(outline: OutlineFileTree): Promise<ServerHandle> {
  const handle = await bootTestServer(createTestBook({ kind: "novel", outline: outline }));
  expect(handle.project?.config.kind, "前置：服务已打开该小说工作区").toBe("novel");
  return handle;
}

export function dbOf(handle: ServerHandle): Db {
  const project = handle.project;
  if (project === null) throw new Error("前置失败：没有打开的当前工作区");
  return project.db;
}
