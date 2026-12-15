import { expect } from "vitest";
import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import { SCHEMA_VERSION, type Db } from "@whispering233/ai-editor-db";
import type { ServerHandle } from "../index.js";
import { createTestBook } from "./book.js";
import { bootTestServer } from "./server.js";

export function standardOutline(): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "第一卷",
        updated_at: "2026-08-01T10:00:00Z",
        children: [
          {
            id: "ch-1",
            type: "chapter",
            title: "第一章",
            updated_at: "2026-08-01T10:00:00Z",
            children: [{ id: "sc-1", type: "scene", title: "场景一", updated_at: "2026-08-01T10:00:00Z" }],
          },
        ],
      },
    ],
  };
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
