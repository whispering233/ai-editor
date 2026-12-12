import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Hono } from "hono";
import { unzipSync, zipSync } from "fflate";
import type { OutlineFileTree, ProjectFileConfig } from "@whispering233/ai-editor-shared";
import {
  closeDatabase,
  DATA_DB_FILE_NAME,
  getUserVersion,
  openDatabase,
  OUTLINE_FILE_NAME,
  PROJECT_FILE_NAME,
  SCHEMA_VERSION,
  setUserVersion,
} from "@whispering233/ai-editor-db";
import { PROJECT_EXPORT_FILE_NAMES } from "@whispering233/ai-editor-shared/schemas";
import {
  AGENTS_FILE_NAME,
  readAgentsFile,
  readOutlineFile,
  readProjectFile,
  writeAgentsFile,
  writeOutlineFile,
  writeProjectFile,
} from "@whispering233/ai-editor-db";
import { closeProject, detectProject, getCurrentProject } from "../project-context.js";
import { readLastProject } from "../last-project.js";
import { projectRoutes } from "./project.js";
import { createTestApp, HOST_HEADERS, JSON_HEADERS, projectCycle, sandboxHome, tempDirs } from "../test-support/index.js";
import { CASE_DIR, expectHttpError, type HttpErrorCase } from "../test-support/http-error-table.js";
import { setProjectRoot } from "../workspace.js";
import { beginActiveStream, beginActiveChat } from "../chat-runtime.js";
import { BUILTIN_PROMPTS } from "@whispering233/ai-editor-agent";
import {
  AUTHOR_IDS,
  MAX_PROJECT_LOGLINE_CHARS,
  MAX_PROJECT_PREMISE_CHARS,
  MAX_PROJECT_STORY_CONCEPT_CHARS,
  MAX_PROMPT_OVERRIDE_CHARS,
} from "@whispering233/ai-editor-shared";

vi.mock("../cloud/auto-push.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../cloud/auto-push.js")>();
  return { ...actual, maybeAutoPush: vi.fn(), autoPushOnClose: vi.fn(), autoPushAfterManualBackup: vi.fn() };
});

import {
  autoPushAfterManualBackup as mockAutoPushAfterManualBackup,
  autoPushOnClose as mockAutoPushOnClose,
} from "../cloud/auto-push.js";

const T0 = "2026-08-01T10:00:00Z";

sandboxHome();
projectCycle();

const app = createTestApp({ path: "/api/v1/project", routes: projectRoutes });

const dirs = tempDirs();

function makeTmpDir(): string {
  return dirs.make("proj-");
}

function postJson(path: string, body?: unknown): Promise<Response> {
  return app.request(path, {
    method: "POST",
    headers: JSON_HEADERS,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function putJson(path: string, body: unknown): Promise<Response> {
  return app.request(path, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(body) });
}

function trySymlink(target: string, path: string): boolean {
  try {
    symlinkSync(target, path);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EACCES") return false;
    throw err;
  }
}

function fileSha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function makeConfig(id: string, name: string): ProjectFileConfig {
  return {
    id,
    name,
    language: "zh",
    schema_version: SCHEMA_VERSION,
    current_position: null,
    created_at: T0,
    updated_at: T0,
  };
}

function seedOldProject(dir: string): void {
  mkdirSync(dir, { recursive: true });
  writeProjectFile(dir, makeConfig("proj-old", "旧项目"));
  writeOutlineFile(dir, {
    id: "root",
    type: "root",
    schema_version: 1,
    children: [{ id: "vol-1", type: "volume", title: "第一卷", updated_at: T0, children: [] }],
  });
  const db = openDatabase(join(dir, "data.db"));
  db.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
    "char-1", "character", "旧角色", T0, T0,
  );
  closeDatabase(db);
}

function makeOutlineTree(): OutlineFileTree {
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
        children: [
          {
            id: "ch-1",
            type: "chapter",
            title: "第一章",
            updated_at: T0,
            children: [{ id: "sc-1", type: "scene", title: "场景一", updated_at: T0 }],
          },
          { id: "ch-2", type: "chapter", title: "已删章", updated_at: T0, deleted: true, deleted_at: T0 },
        ],
      },
    ],
  };
}

function initProjectDir(dir: string, config: ProjectFileConfig, outline: OutlineFileTree = makeOutlineTree()): void {
  mkdirSync(dir, { recursive: true });
  writeProjectFile(dir, config);
  writeOutlineFile(dir, outline);
  const db = openDatabase(join(dir, "data.db"));
  setUserVersion(db, SCHEMA_VERSION);
  closeDatabase(db);
}

function seedMigratableProject(dir: string): void {
  mkdirSync(dir, { recursive: true });
  const legacy = 6;
  writeProjectFile(dir, { ...makeConfig("proj-mig", "旧库"), schema_version: legacy });
  writeOutlineFile(dir, { id: "root", type: "root", schema_version: legacy, children: [] });
  const db = openDatabase(join(dir, "data.db"));
  setUserVersion(db, legacy);
  db.prepare("INSERT INTO entities (id, type, name, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    "char-1",
    "character",
    "张三",
    JSON.stringify({ role: "主角", abilities: ["剑术", "炼丹"] }),
    T0,
    T0,
  );
  closeDatabase(db);
}

function readCharacterData(db: ReturnType<typeof openDatabase>): Record<string, unknown> {
  const row = db.prepare("SELECT data FROM entities WHERE id = 'char-1'").get() as { data: string };
  return JSON.parse(row.data) as Record<string, unknown>;
}

beforeEach(() => {
  setProjectRoot(null);
});

afterEach(() => {
  setProjectRoot(null);
});

describe("POST /project/create", () => {
  it("新目录初始化三文件：proj- 前缀 id、schema_version 同步写 project.json/outline.json/data.db", async () => {
    const dir = makeTmpDir();
    const res = await postJson("/api/v1/project/create", { path: dir });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: { id: expect.stringMatching(/^proj-/), path: dir, created: true },
    });
    const config = JSON.parse(readFileSync(join(dir, "project.json"), "utf8"));
    expect(config.id).toMatch(/^proj-/);
    expect(config.schema_version).toBe(SCHEMA_VERSION);
    expect(config.backup_frequency_minutes).toBe(10);
    expect(readOutlineFile(dir)).toEqual({ id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] });
    const db = openDatabase(join(dir, "data.db"));
    try {
      expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
    } finally {
      closeDatabase(db);
    }
  });

  it("目录不存在时自动创建（mkdir recursive）后初始化", async () => {
    const dir = join(makeTmpDir(), "nested", "new-project");
    const res = await postJson("/api/v1/project/create", { path: dir });
    expect(res.status).toBe(200);
    expect(readProjectFile(dir)?.id).toMatch(/^proj-/);
  });

  it("config 覆盖参数生效：name/language 写入 project.json 且 updated_at 刷新", async () => {
    const dir = makeTmpDir();
    const res = await postJson("/api/v1/project/create", { path: dir, config: { name: "指定名", language: "en" } });
    expect(res.status).toBe(200);
    const config = readProjectFile(dir);
    expect(config?.name).toBe("指定名");
    expect(config?.language).toBe("en");
    expect(Object.hasOwn(config ?? {}, "prompt")).toBe(false);
    expect(config?.updated_at).not.toBe(T0);
  });

  it.each([
    { name: "create config 传 prompt → 400 VALIDATION_ERROR（prompt 已移除，strict schema 拒绝）", method: "POST", path: "/api/v1/project/create", body: { path: `${CASE_DIR}/book`, config: { prompt: "力量体系" } }, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
    { name: "create config 传非法 kind → 400 VALIDATION_ERROR（枚举限 novel / practice）", method: "POST", path: "/api/v1/project/create", body: { path: `${CASE_DIR}/book`, config: { kind: "x" } }, status: 400, code: "VALIDATION_ERROR", message: /^/, fields: ["config.kind"] },
    { name: "相对路径 → 400 INVALID_PROJECT_PATH（要求绝对路径，拒绝 cwd 折叠歧义）", method: "POST", path: "/api/v1/project/create", body: { path: "../escape" }, status: 400, code: "INVALID_PROJECT_PATH", message: /绝对路径/, fields: null },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    await expectHttpError(app, row);
  });

  it("工作区类型（kind）：不传 → project.json 显式写 novel；GET /config 读回 novel", async () => {
    const dir = makeTmpDir();
    const res = await postJson("/api/v1/project/create", { path: dir });
    expect(res.status).toBe(200);
    expect(JSON.parse(readFileSync(join(dir, "project.json"), "utf8")).kind).toBe("novel");

    await postJson("/api/v1/project/open", { path: dir });
    const cfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await cfg.json()).data.kind).toBe("novel");
  });

  it("工作区类型（kind）：config.kind = practice → project.json 写 practice；GET /config 读回 practice", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const dir = join(root, "practice", "仿写练习");
    const res = await postJson("/api/v1/project/create", { path: dir, config: { name: "仿写练习", kind: "practice" } });
    expect(res.status).toBe(200);
    expect(readProjectFile(dir)?.kind).toBe("practice");

    const openRes = await postJson("/api/v1/project/open", { path: dir });
    expect((await openRes.json()).data.config.kind).toBe("practice");
    const cfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await cfg.json()).data.kind).toBe("practice");
  });

  it("author_id：kind = practice 时落 project.json；GET /config 回 authorId（懒创建练习工作区的唯一写入口）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const dir = join(root, "practice", "江南");
    const res = await postJson("/api/v1/project/create", { path: dir, config: { name: "江南", kind: "practice", author_id: "jiangnan" } });
    expect(res.status).toBe(200);
    expect(readProjectFile(dir)?.author_id).toBe("jiangnan");

    const openRes = await postJson("/api/v1/project/open", { path: dir });
    expect((await openRes.json()).data.config.authorId).toBe("jiangnan");
    const cfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await cfg.json()).data.authorId).toBe("jiangnan");

    const list = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect((await list.json()).data.books).toEqual([
      expect.objectContaining({ kind: "practice", authorId: "jiangnan" }),
    ]);
  });

  it("author_id：kind = novel 传入 → 400 VALIDATION_ERROR（不静默丢弃）；project.json 不落该键", async () => {
    const dir = makeTmpDir();
    const res = await postJson("/api/v1/project/create", { path: dir, config: { kind: "novel", author_id: "jiangnan" } });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toContain("author_id");
    expect(readProjectFile(dir)).toBeNull();
  });

  it("author_id：值不在预置作家清单 → 400 VALIDATION_ERROR；缺省 = 不写该键", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const rejected = await postJson("/api/v1/project/create", {
        path: join(root, "practice", "未知作家"),
        config: { kind: "practice", author_id: "汪曾祺" },
      });
    expect(rejected.status).toBe(400);
    expect((await rejected.json()).error.code).toBe("VALIDATION_ERROR");

    const dir = join(root, "practice", "未关联");
    expect(
      (await app.request("/api/v1/project/create", {
        method: "POST",
        headers: HOST_HEADERS,
        body: JSON.stringify({ path: dir, config: { kind: "practice" } }),
      })).status,
    ).toBe(200);
    expect(readProjectFile(dir)).not.toHaveProperty("author_id");
  });

  it("目录已是项目（含 project.json）→ 409 PROJECT_ALREADY_EXISTS（create 不幂等复用）", async () => {
    const dir = makeTmpDir();
    writeProjectFile(dir, makeConfig("proj-1", "已有"));
    const res = await postJson("/api/v1/project/create", { path: dir });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "PROJECT_ALREADY_EXISTS", message: expect.stringContaining("已是项目") },
    });
  });

  it("符号链接指向项目目录之外 → 400 INVALID_PROJECT_PATH（防越权）", async (ctx) => {
    const outside = makeTmpDir();
    const linkDir = join(makeTmpDir(), "link-out");
    if (!trySymlink(outside, linkDir)) return ctx.skip();
    const res = await postJson("/api/v1/project/create", { path: linkDir });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "INVALID_PROJECT_PATH", message: expect.stringContaining("符号链接") },
    });
  });

  it("create 不打开项目：currentProject 保持 null", async () => {
    const dir = makeTmpDir();
    await postJson("/api/v1/project/create", { path: dir });
    expect(getCurrentProject()).toBeNull();
  });
});

describe("POST /project/open", () => {
  it("正常打开：返回 id/name/language/config 全量（currentPosition 映射 current_position）", async () => {
    const dir = makeTmpDir();
    const project = { ...makeConfig("proj-9", "我的小说"), current_position: "sc-1" };
    initProjectDir(dir, project);

    const res = await postJson("/api/v1/project/open", { path: dir });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.id).toBe("proj-9");
    expect(body.data.name).toBe("我的小说");
    expect(body.data.language).toBe("zh");
    expect(body.data.config).toEqual({
      id: "proj-9",
      name: "我的小说",
      language: "zh",
      kind: "novel",
      authorId: null,
      schemaVersion: SCHEMA_VERSION,
      currentPosition: "sc-1",
      deductionNodes: [],
      backupFrequencyMinutes: 10,
      premise: "",
      storyConcept: "",
      logline: "",
      createdAt: T0,
      updatedAt: T0,
    });
    expect(body.data.rebuilt).toBeUndefined();
    expect(getCurrentProject()?.root).toBe(dir);
  });

  it("成功后把目标目录记入创作根 config.json 的 lastProject（合并写，保留手编 debug 段）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    mkdirSync(join(root, ".ai-editor"), { recursive: true });
    writeFileSync(
      join(root, ".ai-editor", "config.json"),
      JSON.stringify({ debug: { enabled: true } }),
      "utf8",
    );
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-last", "上次的书"));

    const res = await postJson("/api/v1/project/open", { path: dir });
    expect(res.status).toBe(200);
    const raw = JSON.parse(readFileSync(join(root, ".ai-editor", "config.json"), "utf8"));
    expect(raw.lastProject).toBe(dir);
    expect(raw.debug).toEqual({ enabled: true });
  });

  it("版本不匹配（user_version=0 旧库）→ 删库重建：rebuilt 提示 + 备份文件 + 数据清空 + outline 重置", async () => {
    const dir = makeTmpDir();
    seedOldProject(dir);

    const res = await postJson("/api/v1/project/open", { path: dir });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.rebuilt).toBe(true);
    expect(body.data.fromVersion).toBe(0);
    expect(readFileSync(join(dir, "data.db.v0.bak")).subarray(0, 15).toString("utf8")).toBe("SQLite format 3");
    const oldOutline = JSON.parse(readFileSync(join(dir, "outline.json.v0.bak"), "utf8"));
    expect(oldOutline.children).toHaveLength(1);
    const active = getCurrentProject();
    expect(active?.db !== undefined).toBe(true);
    const count = active!.db.prepare("SELECT COUNT(*) AS c FROM entities").get() as { c: number };
    expect(count.c).toBe(0);
    expect(readOutlineFile(dir)).toEqual({ id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] });
  });

  it("v1 旧库（有迁移路径 002）→ open 前向迁移：migrated 提示 + 数据保全 + v2 结构生效（event 可用，C2）", async () => {
    const dir = makeTmpDir();
    mkdirSync(dir, { recursive: true });
    writeProjectFile(dir, makeConfig("proj-v1", "v1项目"));
    writeOutlineFile(dir, { id: "root", type: "root", schema_version: 1, children: [] });
    const db = openDatabase(join(dir, "data.db"));
    db.exec("DROP TABLE entities");
    db.exec(`CREATE TABLE entities (
      id          TEXT PRIMARY KEY,
      type        TEXT NOT NULL CHECK(type IN ('character', 'setting', 'location', 'hook')),
      name        TEXT NOT NULL,
      data        TEXT NOT NULL DEFAULT '{}',
      created_at  TEXT NOT NULL,
      updated_at  TEXT NOT NULL,
      deleted_at  TEXT
    )`);
    db.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
      "char-1", "character", "旧角色", T0, T0,
    );
    setUserVersion(db, 1);
    closeDatabase(db);

    const res = await postJson("/api/v1/project/open", { path: dir });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.migrated).toBe(true);
    expect(body.data.fromVersion).toBe(1);
    expect(body.data.rebuilt).toBeUndefined();
    const active = getCurrentProject()!;
    expect(getUserVersion(active.db)).toBe(SCHEMA_VERSION);
    const count = active.db.prepare("SELECT COUNT(*) AS c FROM entities").get() as { c: number };
    expect(count.c).toBe(1);
    const cols = active.db.prepare("PRAGMA table_info(entities)").all() as Array<{ name: string }>;
    expect(cols.some((c) => c.name === "sort_order")).toBe(true);
    expect(() =>
      active.db
        .prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, 'event', ?, ?, ?)")
        .run("ev-1", "玉佩事件", T0, T0),
    ).not.toThrow();
  });

  it("开机直达与显式 open 的版本对齐结果一致（卡 2.8）——两条路径同源旧库产出相同版本与迁移产物", async () => {
    const dirStartup = makeTmpDir();
    const dirOpen = makeTmpDir();
    seedMigratableProject(dirStartup);
    seedMigratableProject(dirOpen);

    const startup = detectProject(dirStartup);
    expect(startup).not.toBeNull();
    const startupVersion = getUserVersion(startup!.db);
    const startupData = readCharacterData(startup!.db);
    closeProject(startup!);

    const res = await postJson("/api/v1/project/open", { path: dirOpen });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.migrated).toBe(true);

    const active = getCurrentProject()!;
    expect(startupVersion).toBe(SCHEMA_VERSION);
    expect(getUserVersion(active.db)).toBe(SCHEMA_VERSION);
    expect(readCharacterData(active.db)).toEqual(startupData);
    expect(startupData.ability_panel).toEqual([{ name: "能力", children: [{ name: "剑术" }, { name: "炼丹" }] }]);
  });

  it.each([
    { name: "目录不含 project.json → 400 INVALID_PROJECT_PATH", method: "POST", path: "/api/v1/project/open", body: { path: CASE_DIR }, status: 400, code: "INVALID_PROJECT_PATH", message: /project\.json/, fields: null },
    { name: "目录不存在 → 400 INVALID_PROJECT_PATH", method: "POST", path: "/api/v1/project/open", body: { path: `${CASE_DIR}/no-such-dir` }, status: 400, code: "INVALID_PROJECT_PATH", message: /不存在/, fields: null },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    await expectHttpError(app, row);
  });

  it("open 切换语义：旧项目连接被释放，新项目成为 currentProject", async () => {
    const dirA = makeTmpDir();
    initProjectDir(dirA, makeConfig("proj-a", "项目A"));
    const dirB = makeTmpDir();
    initProjectDir(dirB, makeConfig("proj-b", "项目B"));

    await app.request("/api/v1/project/open", { method: "POST", headers: HOST_HEADERS, body: JSON.stringify({ path: dirA }) });
    const first = getCurrentProject();
    const firstDbOpen = first!.db.open;

    await app.request("/api/v1/project/open", { method: "POST", headers: HOST_HEADERS, body: JSON.stringify({ path: dirB }) });
    const second = getCurrentProject();

    expect(firstDbOpen).toBe(true);
    expect(first!.db.open).toBe(false);
    expect(second?.root).toBe(dirB);
  });

  it("未来版本（user_version > SCHEMA_VERSION）→ 409 PROJECT_VERSION_NEWER：拒绝打开、数据未动、无备份生成（堵降级数据丢失）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-future", "未来项目"));
    const db = openDatabase(join(dir, "data.db"));
    setUserVersion(db, SCHEMA_VERSION + 1);
    closeDatabase(db);
    const outlineBefore = readFileSync(join(dir, "outline.json"), "utf8");

    const res = await postJson("/api/v1/project/open", { path: dir });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "PROJECT_VERSION_NEWER", message: expect.stringContaining("高于当前程序版本") },
    });
    expect(getCurrentProject()).toBeNull();
    expect(readFileSync(join(dir, "outline.json"), "utf8")).toBe(outlineBefore);
    expect(existsSync(join(dir, "data.db.v0.bak"))).toBe(false);
    expect(existsSync(join(dir, "outline.json.v0.bak"))).toBe(false);
    const reopened = openDatabase(join(dir, "data.db"));
    try {
      expect(getUserVersion(reopened)).toBe(SCHEMA_VERSION + 1);
    } finally {
      closeDatabase(reopened);
    }
  });

  it("open 失败（重建中途备份失败）不影响当前项目：单例保持旧项目且连接有效（oracle 建议 1）", async () => {
    const dirA = makeTmpDir();
    initProjectDir(dirA, makeConfig("proj-a", "项目A"));
    await app.request("/api/v1/project/open", { method: "POST", headers: HOST_HEADERS, body: JSON.stringify({ path: dirA }) });
    expect(getCurrentProject()?.root).toBe(dirA);

    const dirB = makeTmpDir();
    seedOldProject(dirB);
    mkdirSync(join(dirB, "data.db.v0.bak"), { recursive: true });

    const res = await app.request("/api/v1/project/open", { method: "POST", headers: HOST_HEADERS, body: JSON.stringify({ path: dirB }) });
    expect(res.status).toBe(500);

    expect(getCurrentProject()?.root).toBe(dirA);
    expect(getCurrentProject()?.db.open).toBe(true);
    const cfgRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect(cfgRes.status).toBe(200);
    expect((await cfgRes.json()).data.id).toBe("proj-a");
  });

  it("open 失败后单例干净：无当前项目时 open 失败 → 单例保持 null（不悬挂）", async () => {
    const dir = makeTmpDir();
    seedOldProject(dir);
    mkdirSync(join(dir, "data.db.v0.bak"), { recursive: true });

    const res = await postJson("/api/v1/project/open", { path: dir });
    expect(res.status).toBe(500);
    expect(getCurrentProject()).toBeNull();
  });

  it("open 失败（openDatabase 阶段：data.db 为目录）也不影响当前项目", async () => {
    const dirA = makeTmpDir();
    initProjectDir(dirA, makeConfig("proj-a", "项目A"));
    await app.request("/api/v1/project/open", { method: "POST", headers: HOST_HEADERS, body: JSON.stringify({ path: dirA }) });

    const dirB = makeTmpDir();
    initProjectDir(dirB, makeConfig("proj-b", "项目B"));
    rmSync(join(dirB, "data.db"), { force: true });
    mkdirSync(join(dirB, "data.db"));

    const res = await app.request("/api/v1/project/open", { method: "POST", headers: HOST_HEADERS, body: JSON.stringify({ path: dirB }) });
    expect(res.status).toBe(500);
    expect(getCurrentProject()?.root).toBe(dirA);
    expect(getCurrentProject()?.db.open).toBe(true);
  });
});

describe("POST /project/close", () => {
  it("关闭后 currentProject 清空、连接释放；重复 close 幂等返回 saved:true", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-c", "项目"));
    await app.request("/api/v1/project/open", { method: "POST", headers: HOST_HEADERS, body: JSON.stringify({ path: dir }) });
    const opened = getCurrentProject()!;
    expect(opened.db.open).toBe(true);

    const res = await app.request("/api/v1/project/close", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { saved: true } });
    expect(getCurrentProject()).toBeNull();
    expect(opened.db.open).toBe(false);

    const res2 = await app.request("/api/v1/project/close", { method: "POST", headers: HOST_HEADERS });
    expect(res2.status).toBe(200);
    expect(await res2.json()).toEqual({ success: true, data: { saved: true } });
  });
});

describe("GET/PUT /project/config", () => {
  async function openProject(dir: string): Promise<Hono> {
    initProjectDir(dir, makeConfig("proj-cfg", "配置项目"));
    const res = await postJson("/api/v1/project/open", { path: dir });
    expect(res.status).toBe(200);
    return app;
  }

  it.each([
    { name: "无当前项目时 GET /config → 409 NO_PROJECT_OPEN", method: "GET", path: "/api/v1/project/config", body: undefined, status: 409, code: "NO_PROJECT_OPEN", message: /open/, fields: null },
    { name: "无当前项目时 PUT /config → 409 NO_PROJECT_OPEN", method: "PUT", path: "/api/v1/project/config", body: { name: "x" }, status: 409, code: "NO_PROJECT_OPEN", message: null, fields: null },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    await expectHttpError(app, row);
  });

  it("GET 读回全量配置（camelCase 映射：schemaVersion/currentPosition/deductionNodes/backupFrequencyMinutes/createdAt/updatedAt）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: {
        id: "proj-cfg",
        name: "配置项目",
        language: "zh",
        kind: "novel",
        authorId: null,
        schemaVersion: SCHEMA_VERSION,
        currentPosition: null,
        deductionNodes: [],
        backupFrequencyMinutes: 10,
        premise: "",
        storyConcept: "",
        logline: "",
        createdAt: T0,
        updatedAt: T0,
      },
    });
  });

  it("kind 读侧兜底：存量文件缺 kind → novel；非法值（\"x\" / 数字）同样 novel；PUT 无关字段不把 kind 写盘", async () => {
    const cases: Array<{ label: string; raw?: unknown }> = [
      { label: "缺 kind（旧文件）" },
      { label: "kind 未知值", raw: "x" },
      { label: "kind 非字符串", raw: 42 },
    ];
    for (const c of cases) {
      const dir = makeTmpDir();
      initProjectDir(dir, makeConfig("proj-kind-fb", "兜底项目"));
      writeFileSync(
        join(dir, PROJECT_FILE_NAME),
        JSON.stringify({ ...makeConfig("proj-kind-fb", "兜底项目"), ...(c.raw === undefined ? {} : { kind: c.raw }) }),
        "utf8",
      );
      const opened = await postJson("/api/v1/project/open", { path: dir });
      expect(opened.status).toBe(200);
      expect((await opened.json()).data.config.kind, c.label).toBe("novel");
      const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
      expect((await getRes.json()).data.kind, c.label).toBe("novel");
      const putRes = await putJson("/api/v1/project/config", { name: "改名不动 kind" });
      expect(putRes.status).toBe(200);
      const file = readProjectFile(dir);
      expect(file?.name, c.label).toBe("改名不动 kind");
      expect(file, c.label).not.toHaveProperty("kind");
    }
  });

  it("书级故事三字段：PUT 写入 → GET 读回；空串清空；越界 400；练习工作区 400 KIND_MISMATCH", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);

    const initial = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await initial.json()) as { data: Record<string, unknown> }).toMatchObject({
      data: { storyConcept: "", premise: "", logline: "" },
    });

    const put = await putJson("/api/v1/project/config", {
        story_concept: "一个铸剑师的三十年",
        premise: "一个铸剑师的故事",
        logline: "铸剑师找回了师门",
      });
    expect(put.status).toBe(200);
    const got = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await got.json()) as { data: Record<string, unknown> }).toMatchObject({
      data: {
        storyConcept: "一个铸剑师的三十年",
        premise: "一个铸剑师的故事",
        logline: "铸剑师找回了师门",
      },
    });
    expect(readProjectFile(dir)?.story_concept).toBe("一个铸剑师的三十年");
    expect(readProjectFile(dir)?.logline).toBe("铸剑师找回了师门");
    expect(readProjectFile(dir)?.premise).toBe("一个铸剑师的故事");

    await putJson("/api/v1/project/config", { premise: "" });
    const cleared = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect(((await cleared.json()) as { data: { premise: string } }).data.premise).toBe("");

    const stream = beginActiveStream(dir, "chat");
    try {
      const busy = await putJson("/api/v1/project/config", { premise: "改到一半的对话" });
      expect(busy.status).toBe(409);
      expect(((await busy.json()) as { error: { code: string } }).error.code).toBe("CHAT_BUSY");
      expect(readProjectFile(dir)?.premise).toBe("");
    } finally {
      stream.release();
    }

    const overflows: Array<{ key: string; body: Record<string, string> }> = [
      { key: "story_concept", body: { story_concept: "甲".repeat(MAX_PROJECT_STORY_CONCEPT_CHARS + 1) } },
      { key: "premise", body: { premise: "甲".repeat(MAX_PROJECT_PREMISE_CHARS + 1) } },
      { key: "logline", body: { logline: "甲".repeat(MAX_PROJECT_LOGLINE_CHARS + 1) } },
    ];
    for (const c of overflows) {
      const tooLong = await putJson("/api/v1/project/config", c.body);
      expect(tooLong.status, c.key).toBe(400);
      expect(((await tooLong.json()) as { error: { code: string } }).error.code, c.key).toBe("VALIDATION_ERROR");
    }

    const practiceDir = makeTmpDir();
    initProjectDir(practiceDir, { ...makeConfig("proj-practice", "练习区"), kind: "practice" });
    const opened = await postJson("/api/v1/project/open", { path: practiceDir });
    expect(opened.status).toBe(200);
    const practiceBodies: Array<Record<string, string>> = [
      { premise: "练习区不该有前提" },
      { story_concept: "练习区不该有构思" },
      { logline: "练习区不该有主线" },
      { logline: "" },
    ];
    for (const body of practiceBodies) {
      const practice = await putJson("/api/v1/project/config", body);
      expect(practice.status, JSON.stringify(body)).toBe(400);
      expect(((await practice.json()) as { error: { code: string } }).error.code).toBe("KIND_MISMATCH");
    }
  });

  it("在途对话：logline / premise 值变化 → 409 且不落盘；仅改 storyConcept 或传回等值 → 200", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const put = (body: Record<string, string>) =>
      app.request("/api/v1/project/config", { method: "PUT", headers: HOST_HEADERS, body: JSON.stringify(body) });

    expect((await put({ premise: "既有前提", logline: "既有主线" })).status).toBe(200);

    const stream = beginActiveStream(dir, "chat");
    try {
      const loglineBusy = await put({ logline: "改到一半的主线" });
      expect(loglineBusy.status).toBe(409);
      expect(((await loglineBusy.json()) as { error: { code: string } }).error.code).toBe("CHAT_BUSY");
      const premiseBusy = await put({ premise: "改到一半的前提" });
      expect(premiseBusy.status).toBe(409);
      expect(readProjectFile(dir)?.logline).toBe("既有主线");
      expect(readProjectFile(dir)?.premise).toBe("既有前提");

      const conceptOnly = await put({ story_concept: "在途期间写下的构思" });
      expect(conceptOnly.status).toBe(200);
      expect(readProjectFile(dir)?.story_concept).toBe("在途期间写下的构思");

      const unchanged = await put({ logline: "既有主线", premise: "既有前提" });
      expect(unchanged.status).toBe(200);
    } finally {
      stream.release();
    }
  });

  it("值变化后释放运行时：无在途流时 PUT 新主线 → 200 且落盘（下一次装配用新前缀）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await putJson("/api/v1/project/config", { logline: "铸剑师找回了师门" });
    expect(res.status).toBe(200);
    expect(readProjectFile(dir)?.logline).toBe("铸剑师找回了师门");
    const got = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect(((await got.json()) as { data: { logline: string } }).data.logline).toBe("铸剑师找回了师门");
  });

  it("PUT /config 传 kind → 400 VALIDATION_ERROR（strict 拒绝：改 kind 会破坏目录语义）", async () => {
    const dir = makeTmpDir();
    await openProject(dir);
    const res = await putJson("/api/v1/project/config", { kind: "practice" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "VALIDATION_ERROR", message: expect.stringContaining("kind"), fields: expect.any(Array) },
    });
    expect(readProjectFile(dir)).not.toHaveProperty("kind");
  });

  it("PUT /config 传 author_id → 400 VALIDATION_ERROR（strict 拒绝：作家只在懒创建时写入）", async () => {
    const dir = makeTmpDir();
    await openProject(dir);
    const res = await putJson("/api/v1/project/config", { author_id: "jiangnan" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "VALIDATION_ERROR", message: expect.stringContaining("author_id"), fields: expect.any(Array) },
    });
    expect(readProjectFile(dir)).not.toHaveProperty("author_id");
  });

  it("PUT 更新 name/language → updated:true，GET 读回新值，project.json updated_at 刷新", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);

    const res = await putJson("/api/v1/project/config", { name: "新名字", language: "en" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { updated: true } });

    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    const body = await getRes.json();
    expect(body.data.name).toBe("新名字");
    expect(body.data.language).toBe("en");
    expect(body.data.updatedAt).not.toBe(T0);
    expect(readProjectFile(dir)?.name).toBe("新名字");
  });

  it.each([
    { name: "PUT 传 prompt → 400 VALIDATION_ERROR（prompt 已移除，strict schema 拒绝）", method: "PUT", path: "/api/v1/project/config", body: { prompt: "新提示词" }, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
    { name: "PUT current_position 指向场景节点 → 400 VALIDATION_ERROR（章级收窄，卡片 1.1）", method: "PUT", path: "/api/v1/project/config", body: { current_position: "sc-1" }, status: 400, code: "VALIDATION_ERROR", message: /须指向章节点/, fields: null },
    { name: "PUT current_position 指向卷节点 → 400 VALIDATION_ERROR（章级收窄，卡片 1.1）", method: "PUT", path: "/api/v1/project/config", body: { current_position: "vol-1" }, status: 400, code: "VALIDATION_ERROR", message: null, fields: null },
    { name: "PUT current_position 指向不存在的节点 → 400 OUTLINE_NODE_NOT_FOUND", method: "PUT", path: "/api/v1/project/config", body: { current_position: "sc-999" }, status: 400, code: "OUTLINE_NODE_NOT_FOUND", message: /sc-999/, fields: null },
    { name: "PUT current_position 指向软删节点（makeOutlineTree 中 ch-2 deleted）→ 400 OUTLINE_NODE_NOT_FOUND", method: "PUT", path: "/api/v1/project/config", body: { current_position: "ch-2" }, status: 400, code: "OUTLINE_NODE_NOT_FOUND", message: /软删/, fields: null },
    { name: "PUT backup_frequency_minutes 非枚举 0 → 400 VALIDATION_ERROR（0 仅读侧兼容旧数据，写侧用 null 关闭）", method: "PUT", path: "/api/v1/project/config", body: { backup_frequency_minutes: 0 }, status: 400, code: "VALIDATION_ERROR", message: /^/, fields: ["backup_frequency_minutes"] },
    { name: "PUT backup_frequency_minutes 非枚举 7 → 400 VALIDATION_ERROR（0 仅读侧兼容旧数据，写侧用 null 关闭）", method: "PUT", path: "/api/v1/project/config", body: { backup_frequency_minutes: 7 }, status: 400, code: "VALIDATION_ERROR", message: /^/, fields: ["backup_frequency_minutes"] },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    await openProject(makeTmpDir());
    await expectHttpError(app, row);
  });

  it("PUT current_position 指向存在的非软删**章**节点 → 更新成功", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await putJson("/api/v1/project/config", { current_position: "ch-1" });
    expect(res.status).toBe(200);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.currentPosition).toBe("ch-1");
  });

  it("PUT current_position: null 允许（清除当前位置）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    await putJson("/api/v1/project/config", { current_position: "ch-1" });
    const res = await putJson("/api/v1/project/config", { current_position: null });
    expect(res.status).toBe(200);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.currentPosition).toBeNull();
  });

  it("PUT backup_frequency_minutes 枚举值 30 → updated:true，GET 读回 30，project.json 写入 30", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await putJson("/api/v1/project/config", { backup_frequency_minutes: 30 });
    expect(res.status).toBe(200);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.backupFrequencyMinutes).toBe(30);
    expect(readProjectFile(dir)?.backup_frequency_minutes).toBe(30);
  });

  it("PUT backup_frequency_minutes 1（新增档位）→ updated:true，GET 读回 1", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await putJson("/api/v1/project/config", { backup_frequency_minutes: 1 });
    expect(res.status).toBe(200);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.backupFrequencyMinutes).toBe(1);
    expect(readProjectFile(dir)?.backup_frequency_minutes).toBe(1);
  });

  it("PUT backup_frequency_minutes: null → 关闭（写盘 null，GET 返回 null）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await putJson("/api/v1/project/config", { backup_frequency_minutes: null });
    expect(res.status).toBe(200);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.backupFrequencyMinutes).toBeNull();
    expect(readProjectFile(dir)?.backup_frequency_minutes).toBeNull();
  });

  it("project.json 显式 null/0（旧数据）→ GET 返回 null（关闭）；读侧不兜底为缺省", async () => {
    for (const raw of [null, 0]) {
      const dir = makeTmpDir();
      initProjectDir(dir, { ...makeConfig("proj-null", "关闭备份"), backup_frequency_minutes: raw });
      const openRes = await postJson("/api/v1/project/open", { path: dir });
      expect(openRes.status).toBe(200);
      const res = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
      expect((await res.json()).data.backupFrequencyMinutes).toBeNull();
    }
  });

  it("旧项目文件缺字段：GET 兜底 10；PUT 无关字段不把 10 写盘（写只写显式）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.backupFrequencyMinutes).toBe(10);
    const res = await putJson("/api/v1/project/config", { name: "改名不改备份" });
    expect(res.status).toBe(200);
    const file = readProjectFile(dir);
    expect(file?.name).toBe("改名不改备份");
    expect(file).not.toHaveProperty("backup_frequency_minutes");
  });

  function deductionTree(): OutlineFileTree {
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
          children: [
            {
              id: "ch-1",
              type: "chapter",
              title: "第一章",
              updated_at: T0,
              children: [{ id: "sc-1", type: "scene", title: "场景一", updated_at: T0 }],
            },
            { id: "ch-2", type: "chapter", title: "第二章", updated_at: T0 },
          ],
        },
        {
          id: "vol-2",
          type: "volume",
          title: "第二卷",
          updated_at: T0,
          children: [{ id: "ch-3", type: "chapter", title: "第三章", updated_at: T0 }],
        },
        { id: "ch-9", type: "chapter", title: "已删章", updated_at: T0, deleted: true, deleted_at: T0 },
        {
          id: "vol-3",
          type: "volume",
          title: "软删卷",
          updated_at: T0,
          deleted: true,
          deleted_at: T0,
          children: [{ id: "ch-4", type: "chapter", title: "第四章", updated_at: T0 }],
        },
      ],
    };
  }

  async function openDeductionProject(dir: string): Promise<Hono> {
    initProjectDir(dir, makeConfig("proj-ded", "推演项目"), deductionTree());
    const res = await postJson("/api/v1/project/open", { path: dir });
    expect(res.status).toBe(200);
    return app;
  }

  it("PUT deduction_nodes 乱序 + 重复 → 去重并按可见章先序归一（GET 与盘上一致）", async () => {
    const dir = makeTmpDir();
    const app = await openDeductionProject(dir);
    const res = await putJson("/api/v1/project/config", { deduction_nodes: ["ch-3", "ch-1", "ch-1"] });
    expect(res.status).toBe(200);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.deductionNodes).toEqual(["ch-1", "ch-3"]);
    expect(readProjectFile(dir)?.deduction_nodes).toEqual(["ch-1", "ch-3"]);
  });

  it("PUT deduction_nodes: [] → 清空全部标记（盘上写空数组）", async () => {
    const dir = makeTmpDir();
    const app = await openDeductionProject(dir);
    await putJson("/api/v1/project/config", { deduction_nodes: ["ch-1", "ch-2"] });
    const res = await putJson("/api/v1/project/config", { deduction_nodes: [] });
    expect(res.status).toBe(200);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.deductionNodes).toEqual([]);
    expect(readProjectFile(dir)?.deduction_nodes).toEqual([]);
  });

  it("省略 deduction_nodes → 不动现有标记（PUT 其他字段后仍在）", async () => {
    const dir = makeTmpDir();
    const app = await openDeductionProject(dir);
    await putJson("/api/v1/project/config", { deduction_nodes: ["ch-2"] });
    const res = await putJson("/api/v1/project/config", { name: "改名不动标记" });
    expect(res.status).toBe(200);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.deductionNodes).toEqual(["ch-2"]);
  });

  it("PUT deduction_nodes 含不存在 id → 400 OUTLINE_NODE_NOT_FOUND", async () => {
    const dir = makeTmpDir();
    await openDeductionProject(dir);
    const res = await putJson("/api/v1/project/config", { deduction_nodes: ["ch-1", "ch-999"] });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "OUTLINE_NODE_NOT_FOUND", message: expect.stringContaining("ch-999") },
    });
    expect(readProjectFile(dir)?.deduction_nodes).toBeUndefined();
  });

  it.each([
    { name: "PUT deduction_nodes 含已软删章（根级软删章）→ 400 OUTLINE_NODE_NOT_FOUND", method: "PUT", path: "/api/v1/project/config", body: { deduction_nodes: ["ch-9"] }, status: 400, code: "OUTLINE_NODE_NOT_FOUND", message: /软删/, fields: null },
    { name: "PUT deduction_nodes 含已软删章（软删卷内章）→ 400 OUTLINE_NODE_NOT_FOUND", method: "PUT", path: "/api/v1/project/config", body: { deduction_nodes: ["ch-4"] }, status: 400, code: "OUTLINE_NODE_NOT_FOUND", message: /软删/, fields: null },
    { name: "PUT deduction_nodes 含非章（卷）→ 400 VALIDATION_ERROR", method: "PUT", path: "/api/v1/project/config", body: { deduction_nodes: ["vol-1"] }, status: 400, code: "VALIDATION_ERROR", message: /须指向章节点/, fields: null },
    { name: "PUT deduction_nodes 含非章（场景）→ 400 VALIDATION_ERROR", method: "PUT", path: "/api/v1/project/config", body: { deduction_nodes: ["sc-1"] }, status: 400, code: "VALIDATION_ERROR", message: /须指向章节点/, fields: null },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    await openDeductionProject(makeTmpDir());
    await expectHttpError(app, row);
  });

  it("旧 project.json 缺 deduction_nodes → GET 兜底 []，且 PUT 无关字段不把空数组写盘（写只写显式）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.deductionNodes).toEqual([]);
    await putJson("/api/v1/project/config", { name: "改名不写标记" });
    expect(readProjectFile(dir)).not.toHaveProperty("deduction_nodes");
  });

  it("读侧原样返回（不过滤失效 id）：盘上带软删章 id → GET 仍返回（过滤在渲染/注入/工具三处）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, { ...makeConfig("proj-ded", "推演项目"), deduction_nodes: ["ch-9", "ch-1"] }, deductionTree());
    const openRes = await postJson("/api/v1/project/open", { path: dir });
    expect(openRes.status).toBe(200);
    const res = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await res.json()).data.deductionNodes).toEqual(["ch-9", "ch-1"]);
  });
});

describe("GET/PUT /project/agents", () => {
  async function openProject(dir: string): Promise<Hono> {
    initProjectDir(dir, makeConfig("proj-agents", "规则项目"));
    const res = await postJson("/api/v1/project/open", { path: dir });
    expect(res.status).toBe(200);
    return app;
  }

  it.each([
    { name: "无当前项目时 GET /agents → 409 NO_PROJECT_OPEN（与 /config 一致）", method: "GET", path: "/api/v1/project/agents", body: undefined, status: 409, code: "NO_PROJECT_OPEN", message: null, fields: null },
    { name: "无当前项目时 PUT /agents → 409 NO_PROJECT_OPEN", method: "PUT", path: "/api/v1/project/agents", body: { content: "x" }, status: 409, code: "NO_PROJECT_OPEN", message: null, fields: null },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    await expectHttpError(app, row);
  });

  it("文件不存在 → 200 { content: '', exists: false, updatedAt: null }（不报错，前端展示空编辑区）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/agents", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: { content: "", exists: false, updatedAt: null },
    });
  });

  it("文件存在 → 200 返回内容 + exists:true + mtime（ISO 8601）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    writeAgentsFile(dir, "力量体系：练气→筑基→金丹");
    const res = await app.request("/api/v1/project/agents", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.content).toBe("力量体系：练气→筑基→金丹");
    expect(body.data.exists).toBe(true);
    expect(body.data.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("PUT 整体替换 → 200 { saved:true, updatedAt }；GET 读回新内容；mtime 更新", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await putJson("/api/v1/project/agents", { content: "新规则：主角必须成长" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.saved).toBe(true);
    expect(body.data.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(readAgentsFile(dir)).toBe("新规则：主角必须成长");
    expect(existsSync(join(dir, `.${AGENTS_FILE_NAME}.tmp`))).toBe(false);
    const getRes = await app.request("/api/v1/project/agents", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.content).toBe("新规则：主角必须成长");
  });

  it("PUT 空串 = 清空规则（保留空文件不删除，exists 语义稳定）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    writeAgentsFile(dir, "旧规则");
    const res = await putJson("/api/v1/project/agents", { content: "" });
    expect(res.status).toBe(200);
    expect(readAgentsFile(dir)).toBe("");
    expect(existsSync(join(dir, AGENTS_FILE_NAME))).toBe(true);
    const getRes = await app.request("/api/v1/project/agents", { headers: HOST_HEADERS });
    const body = await getRes.json();
    expect(body.data.content).toBe("");
    expect(body.data.exists).toBe(true);
  });

  it.each([
    { name: "PUT 请求体缺 content → 400 VALIDATION_ERROR", method: "PUT", path: "/api/v1/project/agents", body: {}, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
    { name: "PUT 请求体 content 非字符串 → 400 VALIDATION_ERROR", method: "PUT", path: "/api/v1/project/agents", body: { content: 123 }, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
    { name: "PUT 请求体 null → 400 VALIDATION_ERROR", method: "PUT", path: "/api/v1/project/agents", body: null, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    await openProject(makeTmpDir());
    await expectHttpError(app, row);
  });

});

describe("GET/PUT /project/prompts", () => {
  async function openProject(dir: string, kind: "novel" | "practice" = "novel"): Promise<Hono> {
    const config =
      kind === "practice"
        ? { ...makeConfig("proj-prompts-practice", "练习提示词"), kind, author_id: AUTHOR_IDS[0]! }
        : makeConfig("proj-prompts", "提示词项目");
    initProjectDir(dir, config);
    const res = await postJson("/api/v1/project/open", { path: dir });
    expect(res.status).toBe(200);
    return app;
  }

  it.each([
    { name: "无当前项目 → GET 409 NO_PROJECT_OPEN（提示词属于书）", method: "GET", path: "/api/v1/project/prompts", body: undefined, status: 409, code: "NO_PROJECT_OPEN", message: null, fields: null },
    { name: "无当前项目 → PUT 409 NO_PROJECT_OPEN（提示词属于书）", method: "PUT", path: "/api/v1/project/prompts", body: { enabled: true, prompts: { novel: "x" } }, status: 409, code: "NO_PROJECT_OPEN", message: null, fields: null },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    await expectHttpError(app, row);
  });

  it("小说书：文件缺失 → missing + 三份适用键 + 四份内置原文 + 上限下发", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/prompts", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const data = (await res.json()).data;
    expect(data.fileStatus).toBe("missing");
    expect(data.enabled).toBe(true);
    expect(data.prompts).toEqual({});
    expect(data.keys).toEqual(["novel", "deduction", "completion"]);
    expect(Object.keys(data.builtin).sort()).toEqual(["completion", "deduction", "novel", "practice"]);
    expect(data.builtin.novel).toBe(BUILTIN_PROMPTS.novel);
    expect(data.maxChars).toBe(MAX_PROMPT_OVERRIDE_CHARS);
  });

  it("写入即落盘（version + enabled + prompts），响应回读归一后的覆盖项", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const put = await putJson("/api/v1/project/prompts", { enabled: true, prompts: { novel: "  自定义小说  " } });
    expect(put.status).toBe(200);
    expect((await put.json()).data.prompts).toEqual({ novel: "自定义小说" });
    expect(JSON.parse(readFileSync(join(dir, "prompts.json"), "utf8"))).toEqual({
      version: 1,
      enabled: true,
      prompts: { novel: "自定义小说" },
    });
    const get = await app.request("/api/v1/project/prompts", { headers: HOST_HEADERS });
    expect((await get.json()).data.prompts).toEqual({ novel: "自定义小说" });
  });

  it("归一后一份覆盖也不剩 → 删掉文件（fileStatus 回 missing）", async () => {
    const dir = makeTmpDir();
    await openProject(dir);
    await putJson("/api/v1/project/prompts", { enabled: true, prompts: { novel: "先写一份" } });
    expect(existsSync(join(dir, "prompts.json"))).toBe(true);
    const put = await putJson("/api/v1/project/prompts", { enabled: true, prompts: { novel: `  ${BUILTIN_PROMPTS.novel}  ` } });
    expect(put.status).toBe(200);
    expect((await put.json()).data.fileStatus).toBe("missing");
    expect(existsSync(join(dir, "prompts.json"))).toBe(false);
  });

  it("越界键（小说书写 practice）→ 400 且不落盘；练习书反向同理，且 keys 只有一份", async () => {
    const dir = makeTmpDir();
    await openProject(dir);
    const stray = await putJson("/api/v1/project/prompts", { enabled: true, prompts: { practice: "越界" } });
    expect(stray.status).toBe(400);
    expect((await stray.json()).error.code).toBe("VALIDATION_ERROR");
    expect(existsSync(join(dir, "prompts.json"))).toBe(false);

    const practiceDir = makeTmpDir();
    const practiceApp = await openProject(practiceDir, "practice");
    const getPractice = await practiceApp.request("/api/v1/project/prompts", { headers: HOST_HEADERS });
    expect((await getPractice.json()).data.keys).toEqual(["practice"]);
    const practiceStray = await putJson("/api/v1/project/prompts", { enabled: true, prompts: { novel: "越界" } });
    expect(practiceStray.status).toBe(400);
  });

  it("超限 / 未知键 → 400 VALIDATION_ERROR，且不落盘", async () => {
    const dir = makeTmpDir();
    await openProject(dir);
    const over = await putJson("/api/v1/project/prompts", { enabled: true, prompts: { novel: "a".repeat(MAX_PROMPT_OVERRIDE_CHARS + 1) } });
    expect(over.status).toBe(400);
    const unknown = await putJson("/api/v1/project/prompts", { enabled: true, prompts: { novel: "x", nope: "y" } });
    expect(unknown.status).toBe(400);
    expect(existsSync(join(dir, "prompts.json"))).toBe(false);
  });

  it("坏文件 → GET 报 invalid（整份忽略，不影响开书），保存即整份覆写修复", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    writeFileSync(join(dir, "prompts.json"), "{ 不是 JSON", "utf8");
    const broken = await app.request("/api/v1/project/prompts", { headers: HOST_HEADERS });
    const brokenData = (await broken.json()).data;
    expect(brokenData.fileStatus).toBe("invalid");
    expect(brokenData.error).toBeTruthy();
    expect(brokenData.prompts).toEqual({});
    const fixed = await putJson("/api/v1/project/prompts", { enabled: true, prompts: { deduction: "修好了" } });
    expect((await fixed.json()).data.fileStatus).toBe("ok");
  });

  it("有在途对话 → 409 CHAT_BUSY（释放运行时会中止在途流）", async () => {
    const dir = makeTmpDir();
    await openProject(dir);
    const chat = beginActiveChat(dir);
    try {
      const res = await putJson("/api/v1/project/prompts", { enabled: true, prompts: { novel: "不该写进去" } });
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("CHAT_BUSY");
      expect(existsSync(join(dir, "prompts.json"))).toBe(false);
    } finally {
      chat.release();
    }
  });
});

describe("GET /project/list（书架：创作根各工作区目录扫描）", () => {
  function seedWorkspace(
    root: string,
    dirName: string,
    name: string,
    updatedAt: string,
    kind?: ProjectFileConfig["kind"],
    authorId?: string,
  ): string {
    const dir = join(root, dirName, name);
    mkdirSync(dir, { recursive: true });
    writeProjectFile(dir, {
      ...makeConfig(`proj-${name}`, name),
      ...(kind === undefined ? {} : { kind }),
      ...(authorId === undefined ? {} : { author_id: authorId }),
      updated_at: updatedAt,
    });
    return dir;
  }

  function seedBook(root: string, name: string, updatedAt: string): string {
    return seedWorkspace(root, "books", name, updatedAt);
  }

  it("books/ 下两本书 → 返回两条（id/name/path/kind/updatedAt），按 updatedAt 倒序", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    seedBook(root, "第一本", "2026-08-01T10:00:00Z");
    seedBook(root, "第二本", "2026-08-02T10:00:00Z");

    const res = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.rootPath).toBe(root);
    expect(body.data.books).toEqual([
      {
        id: "proj-第二本",
        name: "第二本",
        path: join(root, "books", "第二本"),
        kind: "novel",
        authorId: null,
        updatedAt: "2026-08-02T10:00:00Z",
      },
      {
        id: "proj-第一本",
        name: "第一本",
        path: join(root, "books", "第一本"),
        kind: "novel",
        authorId: null,
        updatedAt: "2026-08-01T10:00:00Z",
      },
    ]);
  });

  it("两个工作区目录各一个 → 都列出且各带 kind，跨目录按 updatedAt 统一倒序", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    seedWorkspace(root, "books", "旧小说", "2026-08-01T10:00:00Z");
    seedWorkspace(root, "practice", "仿写练习", "2026-08-03T10:00:00Z", "practice", "jiangnan");

    const res = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect((await res.json()).data.books).toEqual([
      {
        id: "proj-仿写练习",
        name: "仿写练习",
        path: join(root, "practice", "仿写练习"),
        kind: "practice",
        authorId: "jiangnan",
        updatedAt: "2026-08-03T10:00:00Z",
      },
      {
        id: "proj-旧小说",
        name: "旧小说",
        path: join(root, "books", "旧小说"),
        kind: "novel",
        authorId: null,
        updatedAt: "2026-08-01T10:00:00Z",
      },
    ]);
  });

  it("practice/ 下存量文件缺 kind → 服务端兜底按 novel 输出（读侧口径）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    seedWorkspace(root, "practice", "无 kind 练习", "2026-08-01T10:00:00Z");

    const res = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect((await res.json()).data.books[0]).toEqual({
      id: "proj-无 kind 练习",
      name: "无 kind 练习",
      path: join(root, "practice", "无 kind 练习"),
      kind: "novel",
      authorId: null,
      updatedAt: "2026-08-01T10:00:00Z",
    });
  });

  it("旧文件缺 updated_at / created_at → updatedAt 回落 project.json 的 mtime（不再整表 500）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const dir = join(root, "books", "旧书");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, PROJECT_FILE_NAME),
      JSON.stringify({ id: "proj-旧书", name: "旧书", language: "zh", schema_version: SCHEMA_VERSION }),
      "utf8",
    );

    const res = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const book = (await res.json()).data.books[0];
    expect(book).toMatchObject({ id: "proj-旧书", name: "旧书", path: dir, kind: "novel" });
    expect(book.updatedAt).toBe(statSync(join(dir, PROJECT_FILE_NAME)).mtime.toISOString());
  });

  it("两目录均不存在 → 空数组（不报错），rootPath 仍返回创作根", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const res = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { rootPath: root, books: [], unreadable: [] } });
  });

  it("坏 project.json → 不列出但记入 unreadable，其余书照常返回（两种 kind 同表）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    seedBook(root, "好书", "2026-08-01T10:00:00Z");
    const brokenJson = join(root, "books", "坏书");
    mkdirSync(brokenJson, { recursive: true });
    writeFileSync(join(brokenJson, PROJECT_FILE_NAME), "{ 这不是 JSON", "utf8");
    const brokenShape = join(root, "books", "结构坏");
    mkdirSync(brokenShape, { recursive: true });
    writeFileSync(join(brokenShape, PROJECT_FILE_NAME), JSON.stringify({ name: "缺 id" }), "utf8");
    const brokenPractice = join(root, "practice", "坏练习");
    mkdirSync(brokenPractice, { recursive: true });
    writeFileSync(join(brokenPractice, PROJECT_FILE_NAME), "{ 坏", "utf8");

    const res = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.books.map((b: { name: string }) => b.name)).toEqual(["好书"]);
    const unreadable = body.data.unreadable as Array<{ name: string; path: string; reason: string }>;
    expect(unreadable.map((u) => u.name).sort()).toEqual(["坏书", "坏练习", "结构坏"]);
    expect(unreadable.find((u) => u.name === "坏书")?.path).toBe(brokenJson);
    expect(unreadable.find((u) => u.name === "坏练习")?.path).toBe(brokenPractice);
    expect(unreadable.every((u) => u.reason.length > 0)).toBe(true);
  });

  it("非工作区目录（无 project.json）与普通文件被过滤（两个目录同口径）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    seedBook(root, "真书", "2026-08-01T10:00:00Z");
    mkdirSync(join(root, "books", "草稿箱"), { recursive: true });
    writeFileSync(join(root, "books", "笔记.txt"), "不是书", "utf8");
    mkdirSync(join(root, "practice", "空练习区"), { recursive: true });

    const res = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    const body = await res.json();
    expect(body.data.books).toEqual([
      {
        id: "proj-真书",
        name: "真书",
        path: join(root, "books", "真书"),
        kind: "novel",
        authorId: null,
        updatedAt: "2026-08-01T10:00:00Z",
      },
    ]);
  });

  it("无当前项目（待命态）时 list 可用，不 409——书架模式核心语义", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    seedBook(root, "书", "2026-08-01T10:00:00Z");
    const res = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect((await res.json()).data.books).toHaveLength(1);
  });

  it("创作根自身有 project.json 时，list 仍只列工作区目录（根自身不是工作区，兼容旧语义）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    writeProjectFile(root, makeConfig("proj-root", "根项目"));
    seedBook(root, "书架上的书", "2026-08-01T10:00:00Z");

    const res = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    const body = await res.json();
    expect(body.data.books).toEqual([
      {
        id: "proj-书架上的书",
        name: "书架上的书",
        path: join(root, "books", "书架上的书"),
        kind: "novel",
        authorId: null,
        updatedAt: "2026-08-01T10:00:00Z",
      },
    ]);
  });

  it("创作根未注入（setProjectRoot 未调用）→ 500 INTERNAL_ERROR（防御）", async () => {
    const res = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe("INTERNAL_ERROR");
  });

  it("端到端联动：POST /project/create 创建书到 创作根/books/<书名>/ → list 扫到该书（书架主链路）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);

    const bookDir = join(root, "books", "联动书");
    const createRes = await postJson("/api/v1/project/create", { path: bookDir, config: { name: "联动书" } });
    expect(createRes.status).toBe(200);
    expect(readProjectFile(bookDir)?.name).toBe("联动书");

    const listRes = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect(listRes.status).toBe(200);
    const body = await listRes.json();
    expect(body.data.rootPath).toBe(root);
    expect(body.data.books).toEqual([
      {
        id: readProjectFile(bookDir)?.id,
        name: "联动书",
        path: bookDir,
        kind: "novel",
        authorId: null,
        updatedAt: readProjectFile(bookDir)?.updated_at,
      },
    ]);

    const bookDir2 = join(root, "books", "第二本联动");
    await postJson("/api/v1/project/create", { path: bookDir2 });
    const listRes2 = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect((await listRes2.json()).data.books).toHaveLength(2);
  });
});

async function openSeededProject(
  dir: string,
  id = "proj-exp",
  name = "导出项目",
  charId = "char-exp",
  charName = "导出角色",
): Promise<Hono> {
  initProjectDir(dir, makeConfig(id, name));
  const db = openDatabase(join(dir, "data.db"));
  try {
    db.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
      charId, "character", charName, T0, T0,
    );
  } finally {
    closeDatabase(db);
  }
  const res = await postJson("/api/v1/project/open", { path: dir });
  expect(res.status).toBe(200);
  return app;
}

describe("GET /project/export（zip 导出三文件）", () => {
  it("导出成功：application/zip + attachment；解包三文件齐全且与源文件一致", async () => {
    const dir = makeTmpDir();
    const app = await openSeededProject(dir);

    const res = await app.request("/api/v1/project/export", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    const disposition = res.headers.get("content-disposition") ?? "";
    expect(disposition).toContain("attachment");
    expect(disposition).toContain("filename*=UTF-8''");
    expect(decodeURIComponent(disposition)).toContain("导出项目.zip");

    const unzipped = unzipSync(new Uint8Array(await res.arrayBuffer()));
    expect(Object.keys(unzipped).sort()).toEqual(["data.db", "outline.json", "project.json"]);
    expect(Buffer.from(unzipped["project.json"]).equals(readFileSync(join(dir, "project.json")))).toBe(true);
    expect(Buffer.from(unzipped["outline.json"]).equals(readFileSync(join(dir, "outline.json")))).toBe(true);
    expect(Buffer.from(unzipped["data.db"]).equals(readFileSync(join(dir, "data.db")))).toBe(true);
  });

  it("zip 内 data.db 为完整快照：已打开连接上的写入（仅存于 WAL）经 checkpoint 合并入包（ora-4 真实验证）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-wal", "WAL 项目"));
    await postJson("/api/v1/project/open", { path: dir });
    const active = getCurrentProject()!;
    active.db.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
      "char-wal", "character", "WAL角色", T0, T0,
    );
    expect(readFileSync(join(dir, "data.db")).includes(Buffer.from("WAL角色"))).toBe(false);

    const res = await app.request("/api/v1/project/export", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const unzipped = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const snapshotPath = join(makeTmpDir(), "snapshot.db");
    writeFileSync(snapshotPath, Buffer.from(unzipped["data.db"]));
    const db = openDatabase(snapshotPath);
    try {
      const row = db.prepare("SELECT name FROM entities WHERE id = ?").get("char-wal") as { name: string } | undefined;
      expect(row?.name).toBe("WAL角色");
    } finally {
      closeDatabase(db);
    }
  });

  it("zip 不含任何 key 内容（key 存用户级配置，天然不入包）", async () => {
    const dir = makeTmpDir();
    const app = await openSeededProject(dir);
    const res = await app.request("/api/v1/project/export", { headers: HOST_HEADERS });
    const unzipped = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const text = [unzipped["project.json"], unzipped["outline.json"]]
      .map((b) => Buffer.from(b).toString("utf8"))
      .join("\n");
    expect(text).not.toContain("api_key");
    expect(text).not.toContain("sk-");
  });

  it.each([
    { name: "无当前项目 → 409 NO_PROJECT_OPEN（与 /config 一致）", method: "GET", path: "/api/v1/project/export", body: undefined, status: 409, code: "NO_PROJECT_OPEN", message: /open/, fields: null },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    await expectHttpError(app, row);
  });

  it("练习工作区：/export 照常出三文件包；/export-novel → 400 KIND_MISMATCH（小说语义）", async () => {
    const dir = join(makeTmpDir(), "practice", "仿写练习");
    initProjectDir(
      dir,
      { ...makeConfig("proj-exp-practice", "仿写练习"), kind: "practice" },
      { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] },
    );
    const openRes = await postJson("/api/v1/project/open", { path: dir });
    expect(openRes.status).toBe(200);

    const res = await app.request("/api/v1/project/export", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    const unzipped = unzipSync(new Uint8Array(await res.arrayBuffer()));
    expect(Object.keys(unzipped).sort()).toEqual(["data.db", "outline.json", "project.json"]);

    const novelRes = await app.request("/api/v1/project/export-novel", { headers: HOST_HEADERS });
    expect(novelRes.status).toBe(400);
    expect((await novelRes.json()).error.code).toBe("KIND_MISMATCH");
  });

  it("data.db 缺失（损坏）→ 500 INTERNAL_ERROR，不导出半成品包", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-exp2", "损坏项目"));
    await postJson("/api/v1/project/open", { path: dir });
    const opened = getCurrentProject();
    if (opened !== null) closeProject(opened);
    rmSync(join(dir, "data.db"), { force: true });

    const res = await app.request("/api/v1/project/export", { headers: HOST_HEADERS });
    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe("INTERNAL_ERROR");
  });
});

describe("POST /project/import（zip 导入新书）", () => {
  function importForm(zipBytes: Uint8Array, name: string): FormData {
    const form = new FormData();
    form.append("file", new File([new Uint8Array(zipBytes)], "backup.zip", { type: "application/zip" }));
    form.append("name", name);
    return form;
  }

  async function exportZip(app: Hono): Promise<Uint8Array> {
    const res = await app.request("/api/v1/project/export", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    return new Uint8Array(await res.arrayBuffer());
  }

  function bookZip(dir: string): Uint8Array {
    return zipSync({
      "project.json": readFileSync(join(dir, "project.json")),
      "outline.json": readFileSync(join(dir, "outline.json")),
      "data.db": readFileSync(join(dir, "data.db")),
    });
  }

  function diskState(dir: string): Record<string, string> {
    const backupsDir = join(dir, ".backups");
    return {
      projectJson: fileSha256(join(dir, "project.json")),
      outlineJson: fileSha256(join(dir, "outline.json")),
      dataDb: fileSha256(join(dir, "data.db")),
      backups: (existsSync(backupsDir) ? readdirSync(backupsDir).sort() : []).join(","),
    };
  }

  it("roundtrip：导出 → import 新书名 → 200 + 三文件生成 + 打开新书数据完整（与源一致）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const srcDir = makeTmpDir();
    const app = await openSeededProject(srcDir, "proj-src", "源书", "char-src", "源角色");
    const srcCfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await srcCfg.json()).data.id).toBe("proj-src");
    const srcOutline = readOutlineFile(srcDir);
    const srcDb = openDatabase(join(srcDir, "data.db"));
    const srcEntities = srcDb.prepare("SELECT id, type, name FROM entities ORDER BY id").all();
    closeDatabase(srcDb);

    const impRes = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(await exportZip(app), "导入的新书"),
    });
    expect(impRes.status).toBe(200);
    const data = (await impRes.json()).data;
    expect(data).toEqual({
      imported: true,
      id: "proj-src",
      path: join(root, "books", "导入的新书"),
      name: "导入的新书",
      mode: "new",
    });
    const bookDir = join(root, "books", "导入的新书");
    expect(readProjectFile(bookDir)?.id).toBe("proj-src");
    expect(readProjectFile(bookDir)?.name).toBe("导入的新书");
    expect(readOutlineFile(bookDir)).toEqual(srcOutline);
    expect(getCurrentProject()?.root).toBe(srcDir);

    const openRes = await postJson("/api/v1/project/open", { path: bookDir });
    expect(openRes.status).toBe(200);
    const cfgRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await cfgRes.json()).data.id).toBe("proj-src");
    const active = getCurrentProject();
    expect(active?.db.prepare("SELECT id, type, name FROM entities ORDER BY id").all()).toEqual(srcEntities);
  });

  it("缺文件 zip（只含 project.json）→ 400 VALIDATION_ERROR（非完整备份）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const badZip = zipSync({ "project.json": new TextEncoder().encode("{}") });
    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(badZip, "缺文件书"),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "VALIDATION_ERROR", message: expect.stringContaining("缺少文件") },
    });
  });

  it("非 zip 内容 → 400 VALIDATION_ERROR（不是有效的项目备份包）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(new TextEncoder().encode("这不是一个 zip 文件"), "坏包书"),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "VALIDATION_ERROR", message: expect.stringContaining("不是有效的项目备份包") },
    });
  });

  it("zip 含未知条目 → 400 VALIDATION_ERROR（白名单严格拒绝，防路径穿越）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-x", "x"));
    const evilZip = zipSync({
      "project.json": readFileSync(join(dir, "project.json")),
      "outline.json": readFileSync(join(dir, "outline.json")),
      "data.db": readFileSync(join(dir, "data.db")),
      "../../evil.txt": new TextEncoder().encode("pwned"),
    });
    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(evilZip, "白名单书"),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toContain("未知条目");
  });

  it("project.json 非合法 JSON → 400 VALIDATION_ERROR", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const badZip = zipSync({
      "project.json": new TextEncoder().encode("{ 这不是 JSON"),
      "outline.json": new TextEncoder().encode(JSON.stringify({ id: "root", type: "root", schema_version: 1, children: [] })),
      "data.db": new Uint8Array(),
    });
    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(badZip, "坏JSON书"),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toContain("project.json");
  });

  it("user_version 不匹配（SCHEMA_VERSION+1）→ 409 SCHEMA_VERSION_MISMATCH（拒绝导入不静默重建）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-v", "未来版"));
    const db = openDatabase(join(dir, "data.db"));
    setUserVersion(db, SCHEMA_VERSION + 1);
    closeDatabase(db);
    const futureZip = zipSync({
      "project.json": readFileSync(join(dir, "project.json")),
      "outline.json": readFileSync(join(dir, "outline.json")),
      "data.db": readFileSync(join(dir, "data.db")),
    });

    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(futureZip, "未来版书"),
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "SCHEMA_VERSION_MISMATCH", message: expect.stringContaining("更高版本程序") },
    });
    expect(existsSync(join(root, "books", "未来版书"))).toBe(false);
  });

  it("旧版本备份（user_version < SCHEMA_VERSION）→ 409 文案提示「旧版本程序且无可用迁移路径」（当前 MIGRATIONS 为空无路径，仍拒绝）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-old", "旧版"));
    const oldDb = openDatabase(join(dir, "data.db"));
    setUserVersion(oldDb, 0);
    closeDatabase(oldDb);
    const oldZip = zipSync({
      "project.json": readFileSync(join(dir, "project.json")),
      "outline.json": readFileSync(join(dir, "outline.json")),
      "data.db": readFileSync(join(dir, "data.db")),
    });

    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(oldZip, "旧版书"),
    });
    expect(res.status).toBe(409);
    const msg = (await res.json()).error.message as string;
    expect(msg).toContain("旧版本程序");
    expect(msg).toContain("无可用迁移路径");
    expect(existsSync(join(root, "books", "旧版书"))).toBe(false);
  });

  it("data.db 为空文件（0 字节）→ 400 VALIDATION_ERROR（坏包，而非 409 版本不匹配——ora-4 顺序修复）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-empty", "空库"));
    const badZip = zipSync({
      "project.json": readFileSync(join(dir, "project.json")),
      "outline.json": readFileSync(join(dir, "outline.json")),
      "data.db": new Uint8Array(),
    });
    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(badZip, "空库书"),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toContain("空文件");
  });

  it("同名不再 409：id 不匹配 → 新书目录自动去重 books/<name> (2)/，project.json name 同步", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const srcDirA = makeTmpDir();
    initProjectDir(srcDirA, makeConfig("proj-dup-a", "源书A"));
    const srcDirB = makeTmpDir();
    initProjectDir(srcDirB, makeConfig("proj-dup-b", "源书B"));
    const srcDirC = makeTmpDir();
    initProjectDir(srcDirC, makeConfig("proj-dup-c", "源书C"));

    const okRes = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(bookZip(srcDirA), "同名书"),
    });
    expect(okRes.status).toBe(200);
    expect((await okRes.json()).data).toMatchObject({ mode: "new", path: join(root, "books", "同名书") });

    const dupRes = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(bookZip(srcDirB), "同名书"),
    });
    expect(dupRes.status).toBe(200);
    const dupData = (await dupRes.json()).data;
    expect(dupData).toEqual({
      imported: true,
      id: "proj-dup-b",
      path: join(root, "books", "同名书 (2)"),
      name: "同名书 (2)",
      mode: "new",
    });
    expect(readProjectFile(join(root, "books", "同名书"))?.name).toBe("同名书");
    expect(readProjectFile(join(root, "books", "同名书 (2)"))?.name).toBe("同名书 (2)");

    const thirdRes = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(bookZip(srcDirC), "同名书"),
    });
    expect(thirdRes.status).toBe(200);
    expect((await thirdRes.json()).data.path).toBe(join(root, "books", "同名书 (3)"));
    expect(readProjectFile(join(root, "books", "同名书 (3)"))?.name).toBe("同名书 (3)");
  });

  it("书名含路径分隔符（../escape）→ 400 VALIDATION_ERROR（防 books/ 逃逸）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-esc", "esc"));
    const zip = zipSync({
      "project.json": readFileSync(join(dir, "project.json")),
      "outline.json": readFileSync(join(dir, "outline.json")),
      "data.db": readFileSync(join(dir, "data.db")),
    });
    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(zip, "../escape"),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toContain("书名");
    expect(existsSync(join(root, "books", "..", "escape"))).toBe(false);
  });

  it("缺少 file → 400；**未传 name → 用备份内的书名**（name 可选，2026-09 起）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const noFile = new FormData();
    noFile.append("name", "无文件书");
    const res1 = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: noFile,
    });
    expect(res1.status).toBe(400);
    expect((await res1.json()).error.message).toContain("file");
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-n", "备份里的书名"));
    const noName = new FormData();
    noName.append("file", new File([bookZip(dir)], "backup.zip"));
    const res2 = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: noName,
    });
    expect(res2.status).toBe(200);
    const body2 = await res2.json();
    expect(body2.data.name).toBe("备份里的书名");
    expect(body2.data.mode).toBe("new");
    const target = join(root, "books", "备份里的书名", PROJECT_FILE_NAME);
    expect(existsSync(target)).toBe(true);
    expect(JSON.parse(readFileSync(target, "utf8")).name).toBe("备份里的书名");
  });

  it("备份内书名为空串/非法字符（手工改坏的包）→ 兜底「导入的书籍」", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-bad", "bad/name"));
    const form = new FormData();
    form.append("file", new File([bookZip(dir)], "backup.zip"));
    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: form,
    });
    expect(res.status).toBe(200);
    expect((await res.json()).data.name).toBe("导入的书籍");
    expect(existsSync(join(root, "books", "导入的书籍", PROJECT_FILE_NAME))).toBe(true);
  });

  it("显式传入非法书名 → 400（用户输入仍严格校验，不静默兑底）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-x", "合法名"));
    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(bookZip(dir), "../escape2"),
    });
    expect(res.status).toBe(400);
  });

  it("创作根未注入（setProjectRoot 未调用）→ 500 INTERNAL_ERROR（防御，同 list）", async () => {
    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(new Uint8Array(), "任意书"),
    });
    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe("INTERNAL_ERROR");
  });

  it("id 匹配当前打开的书 → 覆盖恢复（mode: restored）：name 归一为目录名 + 覆盖前快照 + db 重连 + 数据回滚", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const bookDir = join(root, "books", "书A");
    initProjectDir(bookDir, makeConfig("proj-imp-cur", "书A"));
    const openRes = await postJson("/api/v1/project/open", { path: bookDir });
    expect(openRes.status).toBe(200);
    const zip = await exportZip(app);
    writeProjectFile(bookDir, { ...makeConfig("proj-imp-cur", "书A"), language: "en" });
    writeOutlineFile(bookDir, { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] });

    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(zip, "随便什么名"),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()).data;
    expect(data).toEqual({
      imported: true,
      id: "proj-imp-cur",
      path: bookDir,
      name: "书A",
      mode: "restored",
    });
    expect(readProjectFile(bookDir)?.language).toBe("zh");
    expect(readFileSync(join(bookDir, "outline.json"), "utf8")).toContain("第一卷");
    expect(readdirSync(join(bookDir, ".backups")).length).toBeGreaterThan(0);
    const cfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect(cfg.status).toBe(200);
    expect(getCurrentProject()?.root).toBe(bookDir);
    expect(getCurrentProject()?.db.open).toBe(true);
  });

  it("id 匹配书架其他书（未打开）→ 覆盖恢复：目标按 id 定位、数据回滚、当前打开的书不受影响", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const dirA = join(root, "books", "书A");
    initProjectDir(dirA, makeConfig("proj-imp-oa", "书A"));
    const dirB = join(root, "books", "书B");
    initProjectDir(dirB, makeConfig("proj-imp-ob", "书B"));
    const openRes = await postJson("/api/v1/project/open", { path: dirA });
    expect(openRes.status).toBe(200);
    const zipB = bookZip(dirB);
    writeProjectFile(dirB, { ...makeConfig("proj-imp-ob", "书B"), language: "en" });
    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(zipB, "随便"),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      imported: true,
      id: "proj-imp-ob",
      path: dirB,
      name: "书B",
      mode: "restored",
    });
    expect(readProjectFile(dirB)?.language).toBe("zh");
    expect(readdirSync(join(dirB, ".backups")).length).toBeGreaterThan(0);
    const cfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await cfg.json()).data.name).toBe("书A");
    expect(getCurrentProject()?.root).toBe(dirA);
  });

  it("包内 kind = practice → 落 practice/<名>/（不落 books/）；缺 kind → 落 books/<名>/（旧包兜底）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);

    const practiceSrc = makeTmpDir();
    initProjectDir(practiceSrc, { ...makeConfig("proj-practice-src", "仿写练习源"), kind: "practice" });
    const practiceRes = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(bookZip(practiceSrc), "仿写练习"),
    });
    expect(practiceRes.status).toBe(200);
    expect((await practiceRes.json()).data).toEqual({
      imported: true,
      id: "proj-practice-src",
      path: join(root, "practice", "仿写练习"),
      name: "仿写练习",
      mode: "new",
    });
    expect(readProjectFile(join(root, "practice", "仿写练习"))?.kind).toBe("practice");
    expect(existsSync(join(root, "books", "仿写练习"))).toBe(false);

    const legacySrc = makeTmpDir();
    initProjectDir(legacySrc, makeConfig("proj-legacy-src", "旧包书"));
    expect(readProjectFile(legacySrc)?.kind).toBeUndefined();
    const legacyRes = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(bookZip(legacySrc), "旧包书"),
    });
    expect(legacyRes.status).toBe(200);
    expect((await legacyRes.json()).data.path).toBe(join(root, "books", "旧包书"));
    expect(existsSync(join(root, "practice", "旧包书"))).toBe(false);
  });

  it("练习包同名：去重在 practice/ 内递增（practice/<名> (2)/），与 books/ 同名互不影响", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    initProjectDir(join(root, "books", "同名区"), makeConfig("proj-novel-same", "同名区"));

    const srcA = makeTmpDir();
    initProjectDir(srcA, { ...makeConfig("proj-practice-dup-a", "源A"), kind: "practice" });
    const first = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(bookZip(srcA), "同名区"),
    });
    expect(first.status).toBe(200);
    expect((await first.json()).data.path).toBe(join(root, "practice", "同名区"));

    const srcB = makeTmpDir();
    initProjectDir(srcB, { ...makeConfig("proj-practice-dup-b", "源B"), kind: "practice" });
    const second = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(bookZip(srcB), "同名区"),
    });
    expect(second.status).toBe(200);
    expect((await second.json()).data).toEqual({
      imported: true,
      id: "proj-practice-dup-b",
      path: join(root, "practice", "同名区 (2)"),
      name: "同名区 (2)",
      mode: "new",
    });
    expect(readProjectFile(join(root, "books", "同名区"))?.id).toBe("proj-novel-same");
  });

  it("id 命中未打开的书：包内 kind = novel ≠ 目标 practice/ → 400 KIND_MISMATCH（不写任何文件、不留快照）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const practiceDir = join(root, "practice", "练习区");
    initProjectDir(practiceDir, { ...makeConfig("proj-imp-practice", "练习区"), kind: "practice" });
    const srcDir = makeTmpDir();
    initProjectDir(srcDir, { ...makeConfig("proj-imp-practice", "练习区"), kind: "novel", language: "en" });
    const before = diskState(practiceDir);

    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(bookZip(srcDir), "随便什么名"),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toEqual({
      code: "KIND_MISMATCH",
      message: "备份包的工作区类型（小说）与当前工作区（文风练习）不符",
    });
    expect(diskState(practiceDir)).toEqual(before);
    expect(readProjectFile(practiceDir)?.language).toBe("zh");
    expect(existsSync(join(root, "books", "练习区"))).toBe(false);
  });

  it("id 命中未打开的书 + kind 相等（practice）→ 照旧覆盖恢复；kind 保持目标目录侧，改名/删除均可用", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const practiceDir = join(root, "practice", "练习区");
    initProjectDir(practiceDir, { ...makeConfig("proj-imp-practice-eq", "练习区"), kind: "practice" });
    const srcDir = makeTmpDir();
    initProjectDir(srcDir, { ...makeConfig("proj-imp-practice-eq", "练习区"), kind: "practice", language: "en" });

    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(bookZip(srcDir), "随便什么名"),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      imported: true,
      id: "proj-imp-practice-eq",
      path: practiceDir,
      name: "练习区",
      mode: "restored",
    });
    expect(readProjectFile(practiceDir)?.language).toBe("en");
    expect(readProjectFile(practiceDir)?.kind).toBe("practice");
    expect(existsSync(join(root, "books", "练习区"))).toBe(false);

    const openRes = await postJson("/api/v1/project/open", { path: practiceDir });
    expect(openRes.status).toBe(200);
    const renamed = await postJson("/api/v1/project/rename", { name: "练习区改" });
    expect(renamed.status).toBe(200);
    const renamedDir = join(root, "practice", "练习区改");
    expect((await renamed.json()).data).toEqual({ renamed: true, path: renamedDir, name: "练习区改" });
    expect(readProjectFile(renamedDir)?.kind).toBe("practice");

    const deleted = await postJson("/api/v1/project/delete", { path: renamedDir });
    expect(deleted.status).toBe(200);
    expect((await deleted.json()).data).toMatchObject({ deleted: true, path: renamedDir });
    expect(existsSync(renamedDir)).toBe(false);
  });

  it("id 命中未打开的书 + kind 相符：包内 name ≠ 目标目录名 → 覆盖后盘上 name 归一为目录名（目录名 = 书名不变式）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const bookDir = join(root, "books", "目录名");
    initProjectDir(bookDir, makeConfig("proj-imp-name-norm", "目录名"));
    const srcDir = makeTmpDir();
    initProjectDir(srcDir, { ...makeConfig("proj-imp-name-norm", "包内旧名"), language: "en" });

    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(bookZip(srcDir), "随便什么名"),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      imported: true,
      id: "proj-imp-name-norm",
      path: bookDir,
      name: "目录名",
      mode: "restored",
    });
    expect(readProjectFile(bookDir)?.name).toBe("目录名");
    expect(readProjectFile(bookDir)?.language).toBe("en");
  });

  it("旧包（缺 kind）id 命中未打开的练习工作区 → 400 KIND_MISMATCH（缺字段即小说包）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const practiceDir = join(root, "practice", "旧包练习区");
    initProjectDir(practiceDir, { ...makeConfig("proj-imp-legacy-practice", "旧包练习区"), kind: "practice" });
    const srcDir = makeTmpDir();
    initProjectDir(srcDir, { ...makeConfig("proj-imp-legacy-practice", "旧包练习区"), language: "en" });
    expect(readProjectFile(srcDir)?.kind).toBeUndefined();
    const before = diskState(practiceDir);

    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(bookZip(srcDir), "随便什么名"),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toEqual({
      code: "KIND_MISMATCH",
      message: "备份包的工作区类型（小说）与当前工作区（文风练习）不符",
    });
    expect(diskState(practiceDir)).toEqual(before);
    expect(readProjectFile(practiceDir)?.language).toBe("zh");
  });

  it("id 命中当前打开的书：包内 kind = practice ≠ 目录侧 novel → 400 KIND_MISMATCH（不写任何文件，连接与内存 config 不变）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const bookDir = join(root, "books", "小说书");
    initProjectDir(bookDir, { ...makeConfig("proj-imp-kind-books", "小说书"), kind: "novel" });
    const openRes = await postJson("/api/v1/project/open", { path: bookDir });
    expect(openRes.status).toBe(200);
    const srcDir = makeTmpDir();
    initProjectDir(srcDir, { ...makeConfig("proj-imp-kind-books", "别的名字"), kind: "practice", language: "en" });
    const before = diskState(bookDir);

    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(bookZip(srcDir), "随便什么名"),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toEqual({
      code: "KIND_MISMATCH",
      message: "备份包的工作区类型（文风练习）与当前工作区（小说）不符",
    });
    expect(diskState(bookDir)).toEqual(before);
    expect(readProjectFile(bookDir)?.language).toBe("zh");
    expect(getCurrentProject()?.root).toBe(bookDir);
    expect(getCurrentProject()?.db.open).toBe(true);
    expect(getCurrentProject()?.config.language).toBe("zh");
    expect((await app.request("/api/v1/project/config", { headers: HOST_HEADERS })).status).toBe(200);
  });

  it("旧包（缺 kind）id 命中当前打开的小说书 → 覆盖恢复成功，盘上**补写** kind: \"novel\"", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const bookDir = join(root, "books", "旧包书");
    initProjectDir(bookDir, makeConfig("proj-imp-legacy-novel", "旧包书"));
    expect(readProjectFile(bookDir)?.kind).toBeUndefined();
    const openRes = await postJson("/api/v1/project/open", { path: bookDir });
    expect(openRes.status).toBe(200);
    const srcDir = makeTmpDir();
    initProjectDir(srcDir, { ...makeConfig("proj-imp-legacy-novel", "旧包书"), language: "en" });
    expect(readProjectFile(srcDir)?.kind).toBeUndefined();

    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(bookZip(srcDir), "随便什么名"),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      imported: true,
      id: "proj-imp-legacy-novel",
      path: bookDir,
      name: "旧包书",
      mode: "restored",
    });
    expect(readProjectFile(bookDir)?.language).toBe("en");
    expect(readProjectFile(bookDir)?.kind).toBe("novel");
    expect(readProjectFile(bookDir)?.id).toBe("proj-imp-legacy-novel");
    expect(getCurrentProject()?.config.kind).toBe("novel");
  });

  it("对照（id 不匹配的新建导入）：同一份 practice 包仍按包内 kind 落 practice/<名>/，不归一到已有 books/ 目录", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    initProjectDir(join(root, "books", "已有小说"), makeConfig("proj-imp-contrast-other", "已有小说"));
    const srcDir = makeTmpDir();
    initProjectDir(srcDir, { ...makeConfig("proj-imp-contrast-practice", "对照练习"), kind: "practice" });

    const res = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(bookZip(srcDir), "对照练习"),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      imported: true,
      id: "proj-imp-contrast-practice",
      path: join(root, "practice", "对照练习"),
      name: "对照练习",
      mode: "new",
    });
    expect(readProjectFile(join(root, "practice", "对照练习"))?.kind).toBe("practice");
    expect(existsSync(join(root, "books", "对照练习"))).toBe(false);
  });
});

describe("POST /project/rename（重命名当前书籍）", () => {
  async function openBookInRoot(root: string, name: string, id = "proj-rn"): Promise<Hono> {
    const dir = join(root, "books", name);
    initProjectDir(dir, makeConfig(id, name));
    const res = await postJson("/api/v1/project/open", { path: dir });
    expect(res.status).toBe(200);
    return app;
  }

  it("成功：目录原子移动 + project.json name 更新 + 当前项目引用同步 + .backups/ 随目录携带", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const app = await openBookInRoot(root, "旧名字");
    const oldDir = join(root, "books", "旧名字");
    const bk = await app.request("/api/v1/project/backup", { method: "POST", headers: HOST_HEADERS });
    expect(bk.status).toBe(200);
    const backupName = (await bk.json()).data.backup.fileName;

    const res = await postJson("/api/v1/project/rename", { name: "新名字" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: { renamed: true, path: join(root, "books", "新名字"), name: "新名字" },
    });
    expect(existsSync(oldDir)).toBe(false);
    const newDir = join(root, "books", "新名字");
    expect(existsSync(newDir)).toBe(true);
    expect(readProjectFile(newDir)?.name).toBe("新名字");
    expect(existsSync(join(newDir, ".backups", backupName))).toBe(true);
    const cfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await cfg.json()).data.name).toBe("新名字");
    const cur = getCurrentProject();
    expect(cur?.db.open).toBe(true);
    expect(cur?.db.name).toBe(join(newDir, "data.db"));
    expect(getCurrentProject()?.root).toBe(newDir);
    const bk2 = await app.request("/api/v1/project/backup", { method: "POST", headers: HOST_HEADERS });
    expect(bk2.status).toBe(200);
    const bk2Name = (await bk2.json()).data.backup.fileName;
    expect(existsSync(join(newDir, ".backups", bk2Name))).toBe(true);
    const list = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect((await list.json()).data.books.map((b: { name: string }) => b.name)).toContain("新名字");
  });

  it("lastProject 跟随新目录：重命名后重启恢复指向新路径（不是已消失的旧目录）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    await openBookInRoot(root, "旧名字");
    expect(readLastProject(root)).toBe(join(root, "books", "旧名字"));

    const res = await postJson("/api/v1/project/rename", { name: "新名字" });
    expect(res.status).toBe(200);
    expect(readLastProject(root)).toBe(join(root, "books", "新名字"));
    expect(existsSync(join(root, "books", "旧名字"))).toBe(false);
  });

  it("目标目录已被其他书占用 → 409 PROJECT_ALREADY_EXISTS，当前书不动", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    await openBookInRoot(root, "旧名字");
    initProjectDir(join(root, "books", "新名字"), makeConfig("proj-other", "新名字"));
    const res = await postJson("/api/v1/project/rename", { name: "新名字" });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "PROJECT_ALREADY_EXISTS", message: expect.stringContaining("同名") },
    });
    expect(existsSync(join(root, "books", "旧名字"))).toBe(true);
    expect(readProjectFile(join(root, "books", "旧名字"))?.name).toBe("旧名字");
    expect(readLastProject(root)).toBe(join(root, "books", "旧名字"));
  });

  it.each([
    { name: "校验：非法书名（路径分隔符 /）→ 400 VALIDATION_ERROR", method: "POST", path: "/api/v1/project/rename", body: { name: "a/b" }, status: 400, code: "VALIDATION_ERROR", message: null, fields: null },
    { name: "校验：非法书名（路径分隔符 \\）→ 400 VALIDATION_ERROR", method: "POST", path: "/api/v1/project/rename", body: { name: "a\\b" }, status: 400, code: "VALIDATION_ERROR", message: null, fields: null },
    { name: "校验：非法书名（纯点 ..）→ 400 VALIDATION_ERROR", method: "POST", path: "/api/v1/project/rename", body: { name: ".." }, status: 400, code: "VALIDATION_ERROR", message: null, fields: null },
    { name: "校验：非法书名（纯点 .）→ 400 VALIDATION_ERROR", method: "POST", path: "/api/v1/project/rename", body: { name: "." }, status: 400, code: "VALIDATION_ERROR", message: null, fields: null },
    { name: "校验：非法书名（空串）→ 400 VALIDATION_ERROR", method: "POST", path: "/api/v1/project/rename", body: { name: "" }, status: 400, code: "VALIDATION_ERROR", message: null, fields: null },
    { name: "校验：非法书名（纯空白）→ 400 VALIDATION_ERROR", method: "POST", path: "/api/v1/project/rename", body: { name: "  " }, status: 400, code: "VALIDATION_ERROR", message: null, fields: null },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    const root = makeTmpDir();
    setProjectRoot(root);
    await openBookInRoot(root, "旧名字");
    await expectHttpError(app, row);
  });

  it.each([
    { name: "无当前项目 → 409 NO_PROJECT_OPEN", method: "POST", path: "/api/v1/project/rename", body: { name: "任意名" }, status: 409, code: "NO_PROJECT_OPEN", message: null, fields: null },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    await expectHttpError(app, row);
  });

  it("目录名未变（自身）→ 幂等成功，无副作用", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    await openBookInRoot(root, "旧名字");
    const res = await postJson("/api/v1/project/rename", { name: "旧名字" });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ renamed: true, path: join(root, "books", "旧名字"), name: "旧名字" });
    expect(existsSync(join(root, "books", "旧名字"))).toBe(true);
    expect(readProjectFile(join(root, "books", "旧名字"))?.name).toBe("旧名字");
  });

  it("练习工作区：practice/<旧> → practice/<新>（目录移动 + project.json name 同步 + kind 不变）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const oldDir = join(root, "practice", "旧练习区");
    initProjectDir(oldDir, { ...makeConfig("proj-rn-practice", "旧练习区"), kind: "practice" });
    const openRes = await postJson("/api/v1/project/open", { path: oldDir });
    expect(openRes.status).toBe(200);

    const res = await postJson("/api/v1/project/rename", { name: "新练习区" });
    expect(res.status).toBe(200);
    const newDir = join(root, "practice", "新练习区");
    expect((await res.json()).data).toEqual({ renamed: true, path: newDir, name: "新练习区" });
    expect(existsSync(oldDir)).toBe(false);
    expect(existsSync(newDir)).toBe(true);
    expect(existsSync(join(root, "books", "新练习区"))).toBe(false);
    expect(readProjectFile(newDir)?.name).toBe("新练习区");
    expect(readProjectFile(newDir)?.kind).toBe("practice");
    expect(getCurrentProject()?.root).toBe(newDir);
    const cfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await cfg.json()).data).toEqual(expect.objectContaining({ name: "新练习区", kind: "practice" }));
  });

  it("kind 与目录不一致（practice 文件放在 books/ 下）→ 400 VALIDATION_ERROR（目录约束按 kind）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const misplaced = join(root, "books", "错位练习区");
    initProjectDir(misplaced, { ...makeConfig("proj-rn-misplaced", "错位练习区"), kind: "practice" });
    const openRes = await postJson("/api/v1/project/open", { path: misplaced });
    expect(openRes.status).toBe(200);

    const res = await postJson("/api/v1/project/rename", { name: "改名" });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
    expect(existsSync(misplaced)).toBe(true);
  });
});

describe("POST /project/backup/rename", () => {
  async function openProject(dir: string): Promise<Hono> {
    const res = await postJson("/api/v1/project/open", { path: dir });
    expect(res.status).toBe(200);
    return app;
  }

  it("成功改名：manual 备份只改名称段（时间戳与 kind 保持）、文件确实改名、GET /backups 反映新名与 kind", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-ren-ep", "端点改名"));
    const app = await openProject(dir);
    const bk = await postJson("/api/v1/project/backup", { name: "旧名" });
    expect(bk.status).toBe(200);
    const oldName = (await bk.json()).data.backup.fileName;
    expect(oldName).toMatch(/-旧名-人物\d+-设定\d+-章\d+\.zip$/);

    const res = await postJson("/api/v1/project/backup/rename", { fileName: oldName, name: "新名" });
    expect(res.status).toBe(200);
    const backup = (await res.json()).data.backup;
    expect(backup.fileName).toBe(oldName.replace("-旧名-人物", "-新名-人物"));
    expect(backup.kind).toBe("manual");
    expect(backup.name).toBe("新名");
    expect(existsSync(join(dir, ".backups", oldName))).toBe(false);
    expect(existsSync(join(dir, ".backups", backup.fileName))).toBe(true);

    const listRes = await app.request("/api/v1/project/backups", { headers: HOST_HEADERS });
    const backups = (await listRes.json()).data.backups;
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatchObject({ fileName: backup.fileName, kind: "manual", name: "新名" });
  });

  it("auto 备份改名：类型/设备/统计段保持（kind 不随重命名改变）；name 空串清除标签段", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-ren-auto", "自动备份改名"));
    await openProject(dir);
    const backupsDir = join(dir, ".backups");
    mkdirSync(backupsDir, { recursive: true });
    writeFileSync(join(backupsDir, "20260813-101500123-自动-设备-旧名-人物1-设定2-章3.zip"), "auto");

    const res = await postJson("/api/v1/project/backup/rename", { fileName: "20260813-101500123-自动-设备-旧名-人物1-设定2-章3.zip", name: "新名" });
    expect(res.status).toBe(200);
    const backup = (await res.json()).data.backup;
    expect(backup.fileName).toBe("20260813-101500123-自动-设备-新名-人物1-设定2-章3.zip");
    expect(backup.kind).toBe("auto");
    expect(backup.name).toBe("新名");
    expect(existsSync(join(backupsDir, "20260813-101500123-自动-设备-旧名-人物1-设定2-章3.zip"))).toBe(false);
    expect(existsSync(join(backupsDir, backup.fileName))).toBe(true);

    const clearRes = await postJson("/api/v1/project/backup/rename", { fileName: backup.fileName, name: "" });
    expect(clearRes.status).toBe(200);
    const cleared = (await clearRes.json()).data.backup;
    expect(cleared.fileName).toBe("20260813-101500123-自动-设备-人物1-设定2-章3.zip");
    expect(cleared.kind).toBe("auto");
    expect(cleared).not.toHaveProperty("name");
  });

  it("幂等：重命名为相同名称 → 200 返回当前条目（不报错、文件不动）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-ren-idem", "幂等改名"));
    await openProject(dir);
    const bk = await postJson("/api/v1/project/backup", { name: "同名" });
    const oldName = (await bk.json()).data.backup.fileName;
    const res = await postJson("/api/v1/project/backup/rename", { fileName: oldName, name: "同名" });
    expect(res.status).toBe(200);
    const backup = (await res.json()).data.backup;
    expect(backup.fileName).toBe(oldName);
    expect(backup.kind).toBe("manual");
    expect(existsSync(join(dir, ".backups", oldName))).toBe(true);
  });

  it("新名称非法（路径分隔符/超长/纯点）→ 400 VALIDATION_ERROR，原文件不动", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-ren-badname", "非法名"));
    await openProject(dir);
    const bk = await postJson("/api/v1/project/backup", { name: "旧名" });
    const oldName = (await bk.json()).data.backup.fileName;
    for (const bad of ["a/b", "a\\b", "..", "a".repeat(31)]) {
      const res = await postJson("/api/v1/project/backup/rename", { fileName: oldName, name: bad });
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
    }
    expect(existsSync(join(dir, ".backups", oldName))).toBe(true);
  });

  it.each([
    { name: "文件名格式非法（路径分隔符 ../）→ 400 VALIDATION_ERROR", method: "POST", path: "/api/v1/project/backup/rename", body: { fileName: "../20260813-101500.zip", name: "新名" }, status: 400, code: "VALIDATION_ERROR", message: null, fields: null },
    { name: "文件名格式非法（路径分隔符 子目录/）→ 400 VALIDATION_ERROR", method: "POST", path: "/api/v1/project/backup/rename", body: { fileName: "a/20260813-101500.zip", name: "新名" }, status: 400, code: "VALIDATION_ERROR", message: null, fields: null },
    { name: "文件名格式非法（路径分隔符 尾 /..）→ 400 VALIDATION_ERROR", method: "POST", path: "/api/v1/project/backup/rename", body: { fileName: "20260813-101500.zip/..", name: "新名" }, status: 400, code: "VALIDATION_ERROR", message: null, fields: null },
    { name: "文件名格式非法（非时间戳 notes.txt）→ 400 VALIDATION_ERROR", method: "POST", path: "/api/v1/project/backup/rename", body: { fileName: "notes.txt", name: "新名" }, status: 400, code: "VALIDATION_ERROR", message: null, fields: null },
    { name: "文件名格式非法（空串）→ 400 VALIDATION_ERROR", method: "POST", path: "/api/v1/project/backup/rename", body: { fileName: "", name: "新名" }, status: 400, code: "VALIDATION_ERROR", message: null, fields: null },
    { name: "合法格式但 .backups/ 内不存在 → 404", method: "POST", path: "/api/v1/project/backup/rename", body: { fileName: "20260813-101500000-手动-设备-人物0-设定0-章0.zip", name: "新名" }, status: 404, code: "VALIDATION_ERROR", message: /备份不存在/, fields: null },
    { name: "请求体缺 fileName → 400 VALIDATION_ERROR（含 fields）", method: "POST", path: "/api/v1/project/backup/rename", body: { name: "新名" }, status: 400, code: "VALIDATION_ERROR", message: null, fields: ["fileName"] },
    { name: "请求体多余字段（.strict）→ 400 VALIDATION_ERROR", method: "POST", path: "/api/v1/project/backup/rename", body: { fileName: "x.zip", name: "新名", extra: 1 }, status: 400, code: "VALIDATION_ERROR", message: null, fields: "any" },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-ren-badfn", "非法文件"));
    await openProject(dir);
    await expectHttpError(app, row);
  });

  it("目标文件名已存在 → 409 BACKUP_TARGET_EXISTS（oracle P1-1：同毫秒双 manual 清标签后撞名）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-ren-conflict", "目标冲突"));
    await openProject(dir);
    const backupsDir = join(dir, ".backups");
    mkdirSync(backupsDir, { recursive: true });
    writeFileSync(join(backupsDir, "20260813-101500000-手动-设备-来源-人物0-设定0-章0.zip"), "src");
    writeFileSync(join(backupsDir, "20260813-101500000-手动-设备-人物0-设定0-章0.zip"), "target");

    const res = await postJson("/api/v1/project/backup/rename", { fileName: "20260813-101500000-手动-设备-来源-人物0-设定0-章0.zip", name: "" });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe("BACKUP_TARGET_EXISTS");
    expect(body.error.message).toContain("目标备份文件名已存在");
    expect(existsSync(join(backupsDir, "20260813-101500000-手动-设备-来源-人物0-设定0-章0.zip"))).toBe(true);
    expect(readFileSync(join(backupsDir, "20260813-101500000-手动-设备-人物0-设定0-章0.zip"), "utf8")).toBe("target");
  });

  it.each([
    { name: "无当前项目 → 409 NO_PROJECT_OPEN", method: "POST", path: "/api/v1/project/backup/rename", body: { fileName: "20260813-101500123.zip", name: "新名" }, status: 409, code: "NO_PROJECT_OPEN", message: null, fields: null },
  ] satisfies HttpErrorCase[])("$name", async (row) => {
    await expectHttpError(app, row);
  });
});

describe("导出/导入 zip 条目（ora-4）", () => {
  it("shared PROJECT_EXPORT_FILE_NAMES 与 db 包三常量相等（export 组装与 import 校验不漂移）", () => {
    expect([...PROJECT_EXPORT_FILE_NAMES].sort()).toEqual(
      [PROJECT_FILE_NAME, OUTLINE_FILE_NAME, DATA_DB_FILE_NAME].sort(),
    );
  });
});

describe("卡 7 自动推送接线", () => {
  beforeEach(() => {
    vi.mocked(mockAutoPushOnClose).mockReset().mockResolvedValue(undefined);
    vi.mocked(mockAutoPushAfterManualBackup).mockReset().mockResolvedValue(undefined);
  });

  async function openBook(id: string): Promise<Hono> {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig(id, "推送接线"));
    const res = await postJson("/api/v1/project/open", { path: dir });
    expect(res.status).toBe(200);
    return app;
  }

  it("手动备份成功后触发一次自动推送（不改变 backup 响应）", async () => {
    const app = await openBook("proj-ap1");
    const res = await app.request("/api/v1/project/backup", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { success: boolean; data: { backup: { fileName: string } } };
    expect(body.success).toBe(true);
    await vi.waitFor(() => expect(vi.mocked(mockAutoPushAfterManualBackup)).toHaveBeenCalledTimes(1));
    expect(vi.mocked(mockAutoPushAfterManualBackup).mock.calls[0]?.[0]?.config.id).toBe("proj-ap1");
  });

  it("关闭项目时触发一次自动推送；即使推送 reject，close 响应仍为 saved:true（不阻塞）", async () => {
    const app = await openBook("proj-ap2");
    vi.mocked(mockAutoPushOnClose).mockRejectedValue(new Error("云盘不可达（模拟）"));
    const res = await app.request("/api/v1/project/close", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { saved: true } });
    await vi.waitFor(() => expect(vi.mocked(mockAutoPushOnClose)).toHaveBeenCalledTimes(1));
    expect(getCurrentProject()).toBeNull();
  });

  it("无项目时 close 不触发推送（幂等路径不误推）", async () => {
    const res = await app.request("/api/v1/project/close", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(vi.mocked(mockAutoPushOnClose)).not.toHaveBeenCalled();
  });
});

describe("POST /project/backup 的请求体口径（空 body / 坏 JSON）", () => {
  it("空 body 仍成功；坏 JSON → 400，且保留「备份请求体非法:」前缀（本端点不带 fields）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const dir = join(root, "books", "备份口径");
    initProjectDir(dir, makeConfig("proj-bk", "备份口径"));
    const open = await postJson("/api/v1/project/open", { path: dir });
    expect(open.status).toBe(200);

    const empty = await app.request("/api/v1/project/backup", { method: "POST", headers: HOST_HEADERS });
    expect(empty.status).toBe(200);

    const bad = await app.request("/api/v1/project/backup", {
      method: "POST",
      headers: JSON_HEADERS,
      body: "{",
    });
    expect(bad.status).toBe(400);
    const body = await bad.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toContain("备份请求体非法:");
    expect(body.error.message).toContain("请求体不是合法 JSON");
    expect(body.error.fields).toBeUndefined();
  });
});
