import { describe, expect, it } from "vitest";
import type { DiagnosticsHealthRes, OutlineFileTree, WorkspaceKind } from "@whispering233/ai-editor-shared";
import { SCHEMA_VERSION, createEntity, createRelation } from "@whispering233/ai-editor-db";
import type { ServerHandle } from "../index.js";
import { getCurrentProject } from "../project-context.js";
import {
  bootTestServer,
  createTestBook,
  HOST_HEADERS,
  projectCycle,
  sandboxHome,
  tempDirs,
} from "../test-support/index.js";

const T0 = "2026-12-01T10:00:00Z";

sandboxHome();
projectCycle();

function outlineWithChapter(): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "第一卷",
        updated_at: T0,
        children: [{ id: "ch-1", type: "chapter", title: "第一章", updated_at: T0, children: [] }],
      },
    ],
  };
}

async function seedWorkspace(kind: WorkspaceKind, seed: boolean): Promise<ServerHandle> {
  const outline = seed ? outlineWithChapter() : { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] };
  const handle = await bootTestServer(createTestBook({ kind, outline }));
  if (seed) {
    const db = getCurrentProject()!.db;
    const a = createEntity(db, { type: "character", name: "甲", data: { personality: ["勇敢", "怯懦"] } }).id;
    const b = createEntity(db, { type: "character", name: "乙" }).id;
    createEntity(db, { type: "character", name: "丙", data: { age: -1 } });
    createEntity(db, { type: "hook", name: "密信", data: { status: "planted" } });
    createRelation(
      db,
      { sourceType: "character", sourceId: a, targetType: "character", targetId: b, relationType: "ally" },
      handle.project!.root,
    );
  }
  return handle;
}

async function getHealth(handle: ServerHandle): Promise<{ status: number; body: unknown }> {
  const res = await handle.app.request("http://127.0.0.1/api/v1/diagnostics/health", { headers: HOST_HEADERS });
  return { status: res.status, body: await res.json() };
}

describe("GET /api/v1/diagnostics/health", () => {
  it("带数据：四组命中 + scanned / counts 与行数一致", async () => {
    const handle = await seedWorkspace("novel", true);
    expect(handle.project).not.toBeNull();
    const { status, body } = await getHealth(handle);
    expect(status).toBe(200);
    const data = (body as { data: DiagnosticsHealthRes }).data;
    expect(data.scanned).toEqual({ entities: 4, relations: 1, chapters: 1, hooks: 1 });
    expect(data.truncated).toBe(false);

    const groups = data.groups;
    expect(groups.entityIssues).toHaveLength(2);
    expect(groups.entityIssues[0]).toMatchObject({ entityType: "character", severity: "error", field: "age" });
    expect(groups.entityIssues[1]).toMatchObject({ entityType: "character", severity: "warning", field: "personality" });
    expect(groups.relationConflicts).toHaveLength(1);
    expect(groups.relationConflicts[0]).toMatchObject({
      rule: "symmetric_missing",
      severity: "error",
      field: "relations",
    });
    expect(groups.orphans.unusedCharacters).toHaveLength(3);
    expect(groups.orphans.unusedCharacters.every((item) => item.severity === "warning")).toBe(true);
    expect(groups.hookHealth.activeCount).toBe(1);
    expect(data.counts).toEqual({ error: 2, warning: 4, total: 6 });
  });

  it("空书：200 + 各组空数组 + scanned 计数为 0", async () => {
    const handle = await seedWorkspace("novel", false);
    const { status, body } = await getHealth(handle);
    expect(status).toBe(200);
    const data = (body as { data: DiagnosticsHealthRes }).data;
    expect(data.scanned).toEqual({ entities: 0, relations: 0, chapters: 0, hooks: 0 });
    expect(data.counts).toEqual({ error: 0, warning: 0, total: 0 });
    expect(data.groups.entityIssues).toEqual([]);
    expect(data.groups.relationConflicts).toEqual([]);
    expect(Object.values(data.groups.orphans).every((rows) => rows.length === 0)).toBe(true);
    expect(data.groups.hookHealth.activeCount).toBe(0);
  });

  it("未打开项目 → 409 NO_PROJECT_OPEN", async () => {
    const handle = await bootTestServer({ root: tempDirs().make("ai-editor-diagnostics-empty-") });
    expect(handle.project).toBeNull();
    const { status, body } = await getHealth(handle);
    expect(status).toBe(409);
    expect((body as { error: { code: string } }).error.code).toBe("NO_PROJECT_OPEN");
  });

  it("练习工作区 → 400 KIND_MISMATCH（真实挂载守卫）", async () => {
    const handle = await seedWorkspace("practice", false);
    const { status, body } = await getHealth(handle);
    expect(status).toBe(400);
    expect((body as { error: { code: string } }).error.code).toBe("KIND_MISMATCH");
  });
});
