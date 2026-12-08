// 项目路由测试（S1.2）：create / open（含 schema 删库重建）/ close / config GET/PUT
// 覆盖：三文件初始化与版本号写入、路径校验（相对路径/符号链接）、版本不匹配重建 + 备份、
// currentProject 单例切换与清空、current_position 章节点校验 + 非章（卷/场景）拒绝
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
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
import { errorHandler } from "../middleware/error.js";
import {
  closeProject,
  detectProject,
  getCurrentProject,
  setCurrentProject,
} from "../project-context.js";
import { originCheckMiddleware } from "../origin-check.js";
import { readLastProject } from "../last-project.js";
import { projectRoutes } from "./project.js";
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

// 卡 7：自动推送的两条**事件路径**在路由层被 fire-and-forget 接线（服务层语义见 `cloud/auto-push.test.ts`）。
// 这里 mock 三个出口，只断言「被调用」与「reject 不影响响应」；常量与其余导出保持真实实现。
vi.mock("../cloud/auto-push.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../cloud/auto-push.js")>();
  return { ...actual, maybeAutoPush: vi.fn(), autoPushOnClose: vi.fn(), autoPushAfterManualBackup: vi.fn() };
});

import {
  autoPushAfterManualBackup as mockAutoPushAfterManualBackup,
  autoPushOnClose as mockAutoPushOnClose,
} from "../cloud/auto-push.js";

const HOST_HEADERS = { host: "127.0.0.1:3456" }; // 来源校验 host 白名单
const JSON_HEADERS = { ...HOST_HEADERS, "content-type": "application/json" };
const T0 = "2026-08-01T10:00:00Z";

let tmpRoot: string;
const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = mkdtempSync(join(tmpRoot, "proj-"));
  tmpDirs.push(dir);
  return dir;
}

/**
 * 建符号链接；**无权限**（Windows 非特权进程需 SeCreateSymbolicLinkPrivilege）返回 false，
 * 让用例跳过而不是红——拿不到链接就没有可测的输入，Linux CI 照常覆盖。
 */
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

/** 组装带中间件的测试 app */
function buildApp(): Hono {
  const app = new Hono();
  app.onError(errorHandler());
  app.use("*", originCheckMiddleware());
  app.route("/api/v1/project", projectRoutes);
  return app;
}

/** 文件 sha256（「不写任何文件」判据的比对口径：逐文件字节指纹） */
function fileSha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/** 合法项目配置（手工构造，供 seed 旧版本项目用） */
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

/**
 * 构造「旧版本项目」：project.json + outline.json（含脏数据）+ data.db（user_version=0，旧版）
 * ——open 时应触发删库重建
 */
function seedOldProject(dir: string): void {
  mkdirSync(dir, { recursive: true });
  writeProjectFile(dir, makeConfig("proj-old", "旧项目"));
  writeOutlineFile(dir, {
    id: "root",
    type: "root",
    schema_version: 1,
    children: [{ id: "vol-1", type: "volume", title: "第一卷", updated_at: T0, children: [] }],
  });
  const db = openDatabase(join(dir, "data.db")); // 新库 user_version=0 = 旧版本
  db.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
    "char-1", "character", "旧角色", T0, T0,
  );
  closeDatabase(db);
}

/** 含非软删/软删节点的正常大纲（供 current_position 校验；卷 vol-1 / 章 ch-1 / 场景 sc-1 / 已软删章 ch-2） */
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

/**
 * 构造「正常（版本匹配）项目」：project.json + outline.json + data.db（user_version=SCHEMA_VERSION）
 * ——open 时不触发重建，可正常用于 config 等用例
 */
function initProjectDir(dir: string, config: ProjectFileConfig, outline: OutlineFileTree = makeOutlineTree()): void {
  mkdirSync(dir, { recursive: true });
  writeProjectFile(dir, config);
  writeOutlineFile(dir, outline);
  const db = openDatabase(join(dir, "data.db"));
  setUserVersion(db, SCHEMA_VERSION); // 版本匹配（以 user_version 为准）
  closeDatabase(db);
}

/** 造可迁移的旧版本项目（user_version = 6，最后一个数据型迁移 007 的前一版本；含旧 abilities 角色行）
 * ——供「开机路径 vs 显式 open」一致性用例（008 起为纯 DDL，不再改动数据） */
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

/** 读 char-1 的 data（JSON 解析后对象）——两条路径的迁移产物比对用 */
function readCharacterData(db: ReturnType<typeof openDatabase>): Record<string, unknown> {
  const row = db.prepare("SELECT data FROM entities WHERE id = 'char-1'").get() as { data: string };
  return JSON.parse(row.data) as Record<string, unknown>;
}

beforeEach(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), "ai-editor-project-"));
  setCurrentProject(null);
  setProjectRoot(null);
});

afterEach(() => {
 // 清理 currentProject 单例：仍开着的连接先释放
  const cur = getCurrentProject();
  if (cur !== null) {
    closeProject(cur);
    setCurrentProject(null);
  }
  setProjectRoot(null); // 清理创作根模块状态（S1.5），防跨测试泄漏
  for (const dir of tmpDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

// ============ POST /api/v1/project/create ============

describe("POST /project/create", () => {
  it("新目录初始化三文件：proj- 前缀 id、schema_version 同步写 project.json/outline.json/data.db", async () => {
    const dir = makeTmpDir(); // 目录已存在（空）；另外验证「目录不存在时自动创建」见下一用例
    const res = await buildApp().request("/api/v1/project/create", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: { id: expect.stringMatching(/^proj-/), path: dir, created: true },
    });
 // project.json：proj- 前缀 id + schema_version
    const config = JSON.parse(readFileSync(join(dir, "project.json"), "utf8"));
    expect(config.id).toMatch(/^proj-/);
    expect(config.schema_version).toBe(SCHEMA_VERSION);
 // 新项目默认开启自动备份（显式写入缺省 10）
    expect(config.backup_frequency_minutes).toBe(10);
 // outline.json：空树 + 同步 schema_version
    expect(readOutlineFile(dir)).toEqual({ id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] });
 // data.db：user_version 已写（S1.1 审核建议：避免 open 时无意义重建）
    const db = openDatabase(join(dir, "data.db"));
    try {
      expect(getUserVersion(db)).toBe(SCHEMA_VERSION);
    } finally {
      closeDatabase(db);
    }
  });

  it("目录不存在时自动创建（mkdir recursive）后初始化", async () => {
    const dir = join(makeTmpDir(), "nested", "new-project"); // 两级不存在
    const res = await buildApp().request("/api/v1/project/create", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(res.status).toBe(200);
    expect(readProjectFile(dir)?.id).toMatch(/^proj-/);
  });

  it("config 覆盖参数生效：name/language 写入 project.json 且 updated_at 刷新", async () => {
    const dir = makeTmpDir();
    const res = await buildApp().request("/api/v1/project/create", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir, config: { name: "指定名", language: "en" } }),
    });
    expect(res.status).toBe(200);
    const config = readProjectFile(dir);
    expect(config?.name).toBe("指定名");
    expect(config?.language).toBe("en");
    expect(Object.hasOwn(config ?? {}, "prompt")).toBe(false); // 新写入不产生 prompt 字段
    expect(config?.updated_at).not.toBe(T0);
  });

  it("create config 传 prompt → 400 VALIDATION_ERROR（prompt 已移除，strict schema 拒绝）", async () => {
    const dir = makeTmpDir();
    const res = await buildApp().request("/api/v1/project/create", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir, config: { prompt: "力量体系" } }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("工作区类型（kind）：不传 → project.json 显式写 novel；GET /config 读回 novel", async () => {
    const dir = makeTmpDir();
    const app = buildApp();
    const res = await app.request("/api/v1/project/create", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(res.status).toBe(200);
 // 新文件恒带 kind 键（创建时显式写入，不是读侧兜底落盘）
    expect(JSON.parse(readFileSync(join(dir, "project.json"), "utf8")).kind).toBe("novel");

    await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    const cfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await cfg.json()).data.kind).toBe("novel");
  });

  it("工作区类型（kind）：config.kind = practice → project.json 写 practice；GET /config 读回 practice", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const dir = join(root, "practice", "仿写练习");
    const app = buildApp();
    const res = await app.request("/api/v1/project/create", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir, config: { name: "仿写练习", kind: "practice" } }),
    });
    expect(res.status).toBe(200);
    expect(readProjectFile(dir)?.kind).toBe("practice");

    const openRes = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
 // open 响应内的 config 也带 kind
    expect((await openRes.json()).data.config.kind).toBe("practice");
    const cfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await cfg.json()).data.kind).toBe("practice");
  });

  it("author_id：kind = practice 时落 project.json；GET /config 回 authorId（懒创建练习工作区的唯一写入口）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const dir = join(root, "practice", "江南");
    const app = buildApp();
    const res = await app.request("/api/v1/project/create", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir, config: { name: "江南", kind: "practice", author_id: "jiangnan" } }),
    });
    expect(res.status).toBe(200);
    expect(readProjectFile(dir)?.author_id).toBe("jiangnan");

    const openRes = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect((await openRes.json()).data.config.authorId).toBe("jiangnan"); // open / config 同口径
    const cfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await cfg.json()).data.authorId).toBe("jiangnan");

 // list 同样回 authorId（根首页练习分区据此对应预置作家）
    const list = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect((await list.json()).data.books).toEqual([
      expect.objectContaining({ kind: "practice", authorId: "jiangnan" }),
    ]);
  });

  it("author_id：kind = novel 传入 → 400 VALIDATION_ERROR（不静默丢弃）；project.json 不落该键", async () => {
    const dir = makeTmpDir();
    const res = await buildApp().request("/api/v1/project/create", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir, config: { kind: "novel", author_id: "jiangnan" } }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toContain("author_id");
 // 拒绝的请求不留痕（三文件都没建）
    expect(readProjectFile(dir)).toBeNull();
  });

  it("author_id：值不在预置作家清单 → 400 VALIDATION_ERROR；缺省 = 不写该键", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const app = buildApp();
    const rejected = await app.request("/api/v1/project/create", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({
        path: join(root, "practice", "未知作家"),
        config: { kind: "practice", author_id: "汪曾祺" },
      }),
    });
    expect(rejected.status).toBe(400);
    expect((await rejected.json()).error.code).toBe("VALIDATION_ERROR");

 // 不传 author_id 的练习工作区：照常创建，project.json 不出现该键（存量 / 未关联形态）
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

  it("create config 传非法 kind → 400 VALIDATION_ERROR（枚举限 novel / practice）", async () => {
    const dir = makeTmpDir();
    const res = await buildApp().request("/api/v1/project/create", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir, config: { kind: "x" } }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "VALIDATION_ERROR", message: expect.any(String), fields: ["config.kind"] },
    });
  });

  it("目录已是项目（含 project.json）→ 409 PROJECT_ALREADY_EXISTS（create 不幂等复用）", async () => {
    const dir = makeTmpDir();
    writeProjectFile(dir, makeConfig("proj-1", "已有"));
    const res = await buildApp().request("/api/v1/project/create", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "PROJECT_ALREADY_EXISTS", message: expect.stringContaining("已是项目") },
    });
  });

  it("相对路径 → 400 INVALID_PROJECT_PATH（要求绝对路径，拒绝 cwd 折叠歧义）", async () => {
    const res = await buildApp().request("/api/v1/project/create", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: "../escape" }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "INVALID_PROJECT_PATH", message: expect.stringContaining("绝对路径") },
    });
  });

  it("符号链接指向项目目录之外 → 400 INVALID_PROJECT_PATH（防越权）", async (ctx) => {
    const outside = makeTmpDir();
    const linkDir = join(makeTmpDir(), "link-out");
    // Windows 非特权进程建不了符号链接（需 SeCreateSymbolicLinkPrivilege / 开发者模式）
    // → 拿不到链接就没有可测的输入，用例跳过（Linux CI 照常验证）
    if (!trySymlink(outside, linkDir)) return ctx.skip();
    const res = await buildApp().request("/api/v1/project/create", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: linkDir }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "INVALID_PROJECT_PATH", message: expect.stringContaining("符号链接") },
    });
  });

  it("create 不打开项目：currentProject 保持 null", async () => {
    const dir = makeTmpDir();
    await buildApp().request("/api/v1/project/create", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(getCurrentProject()).toBeNull();
  });
});

// ============ POST /api/v1/project/open ============

describe("POST /project/open", () => {
  it("正常打开：返回 id/name/language/config 全量（currentPosition 映射 current_position）", async () => {
    const dir = makeTmpDir();
    const project = { ...makeConfig("proj-9", "我的小说"), current_position: "sc-1" };
    initProjectDir(dir, project);

    const res = await buildApp().request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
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
      kind: "novel", // 旧文件缺 kind → 读侧兜底缺省
      authorId: null, // 小说工作区恒 null（仅练习工作区有值）
      schemaVersion: SCHEMA_VERSION,
      currentPosition: "sc-1",
      deductionNodes: [], // 旧文件缺字段 → 读侧兜底空数组
      backupFrequencyMinutes: 10, // 旧文件缺字段 → 读侧缺省兜底 10
      premise: "", // 旧文件缺字段 → 读侧兜底空串
      storyConcept: "", // 同上（不进系统提示）
      logline: "", // 同上（进系统提示，排在前提之前）
      createdAt: T0,
      updatedAt: T0,
    });
    expect(body.data.rebuilt).toBeUndefined();
 // currentProject 已切换为该项目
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

    const res = await buildApp().request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(res.status).toBe(200);
    const raw = JSON.parse(readFileSync(join(root, ".ai-editor", "config.json"), "utf8"));
    expect(raw.lastProject).toBe(dir);
    expect(raw.debug).toEqual({ enabled: true }); // 合并写：不 clobber 用户配置
  });

  it("版本不匹配（user_version=0 旧库）→ 删库重建：rebuilt 提示 + 备份文件 + 数据清空 + outline 重置", async () => {
    const dir = makeTmpDir();
    seedOldProject(dir); // data.db user_version=0 + 1 行实体 + 非空大纲

    const res = await buildApp().request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
 // 向客户端提示已重建（附加字段，shared openResSchema 未含）
    expect(body.data.rebuilt).toBe(true);
    expect(body.data.fromVersion).toBe(0);
 // 备份文件存在（data.db.v0.bak + outline.json.v0.bak）
    expect(readFileSync(join(dir, "data.db.v0.bak")).subarray(0, 15).toString("utf8")).toBe("SQLite format 3");
    const oldOutline = JSON.parse(readFileSync(join(dir, "outline.json.v0.bak"), "utf8"));
    expect(oldOutline.children).toHaveLength(1); // 旧大纲留档
 // 重建后：新库版本号正确、表空（回收站天然清空）、outline 重置为空树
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
 // 手工建 v1 结构库（旧 entities DDL：无 sort_order、CHECK 4 种）+ 数据 + user_version=1
    const db = openDatabase(join(dir, "data.db"));
    db.exec("DROP TABLE entities"); // 换成 v1 结构（其余表 v2 结构在迁移中不动，无碍）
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
    setUserVersion(db, 1); // v1 版本号
    closeDatabase(db);

    const res = await buildApp().request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
 // 有迁移路径（MIGRATIONS 002）的旧版本经前向迁移打开——migrated 附加提示，非删库重建
    expect(body.data.migrated).toBe(true);
    expect(body.data.fromVersion).toBe(1);
    expect(body.data.rebuilt).toBeUndefined();
 // 数据保全：旧角色仍在（迁移不丢数据）
    const active = getCurrentProject()!;
    expect(getUserVersion(active.db)).toBe(SCHEMA_VERSION);
    const count = active.db.prepare("SELECT COUNT(*) AS c FROM entities").get() as { c: number };
    expect(count.c).toBe(1);
 // v2 结构生效：sort_order 列存在 + event CHECK 放行（时间轴数据层可用）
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

 // 开机路径（detectProject = startServer 实际调用）
    const startup = detectProject(dirStartup);
    expect(startup).not.toBeNull();
    const startupVersion = getUserVersion(startup!.db);
    const startupData = readCharacterData(startup!.db);
    closeProject(startup!);

 // 显式 open 路径（同一旧库）
    const res = await buildApp().request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dirOpen }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.migrated).toBe(true);

    const active = getCurrentProject()!;
    expect(startupVersion).toBe(SCHEMA_VERSION);
    expect(getUserVersion(active.db)).toBe(SCHEMA_VERSION);
    expect(readCharacterData(active.db)).toEqual(startupData);
    expect(startupData.ability_panel).toEqual([{ name: "能力", children: [{ name: "剑术" }, { name: "炼丹" }] }]);
  });

  it("目录不含 project.json → 400 INVALID_PROJECT_PATH", async () => {
    const dir = makeTmpDir(); // 空目录
    const res = await buildApp().request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "INVALID_PROJECT_PATH", message: expect.stringContaining("project.json") },
    });
  });

  it("目录不存在 → 400 INVALID_PROJECT_PATH", async () => {
    const dir = join(makeTmpDir(), "no-such-dir");
    const res = await buildApp().request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "INVALID_PROJECT_PATH", message: expect.stringContaining("不存在") },
    });
  });

  it("open 切换语义：旧项目连接被释放，新项目成为 currentProject", async () => {
    const dirA = makeTmpDir();
    initProjectDir(dirA, makeConfig("proj-a", "项目A"));
    const dirB = makeTmpDir();
    initProjectDir(dirB, makeConfig("proj-b", "项目B"));

    const app = buildApp();
    await app.request("/api/v1/project/open", { method: "POST", headers: HOST_HEADERS, body: JSON.stringify({ path: dirA }) });
    const first = getCurrentProject();
    const firstDbOpen = first!.db.open;

    await app.request("/api/v1/project/open", { method: "POST", headers: HOST_HEADERS, body: JSON.stringify({ path: dirB }) });
    const second = getCurrentProject();

    expect(firstDbOpen).toBe(true); // 打开 A 时连接有效
    expect(first!.db.open).toBe(false); // 切到 B 后 A 连接已释放
    expect(second?.root).toBe(dirB);
  });

  it("未来版本（user_version > SCHEMA_VERSION）→ 409 PROJECT_VERSION_NEWER：拒绝打开、数据未动、无备份生成（堵降级数据丢失）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-future", "未来项目"));
 // 模拟更高版本程序创建的库：user_version = SCHEMA_VERSION + 1
    const db = openDatabase(join(dir, "data.db"));
    setUserVersion(db, SCHEMA_VERSION + 1);
    closeDatabase(db);
    const outlineBefore = readFileSync(join(dir, "outline.json"), "utf8");

    const res = await buildApp().request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "PROJECT_VERSION_NEWER", message: expect.stringContaining("高于当前程序版本") },
    });
 // open 失败 = 操作未生效：单例保持 null（无项目被打开）
    expect(getCurrentProject()).toBeNull();
 // 数据原封不动：outline.json 字节原样、无 .bak 备份、user_version 未被改动（未触发重建）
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
 // 正常项目 A 先打开
    const dirA = makeTmpDir();
    initProjectDir(dirA, makeConfig("proj-a", "项目A"));
    const app = buildApp();
    await app.request("/api/v1/project/open", { method: "POST", headers: HOST_HEADERS, body: JSON.stringify({ path: dirA }) });
    expect(getCurrentProject()?.root).toBe(dirA);

 // 失败项目 B：旧版本（user_version=0 触发重建），且把备份目标 data.db.v0.bak 预建为目录
 // → backupDbFile 的 copyFileSync 复制到目录抛 EISDIR → rebuildProjectStorage 中途失败
    const dirB = makeTmpDir();
    seedOldProject(dirB);
    mkdirSync(join(dirB, "data.db.v0.bak"), { recursive: true });

    const res = await app.request("/api/v1/project/open", { method: "POST", headers: HOST_HEADERS, body: JSON.stringify({ path: dirB }) });
    expect(res.status).toBe(500); // errorHandler → INTERNAL_ERROR

 // open 失败 = 操作未生效：单例仍指向 A，且连接保持有效（不悬挂关闭连接）
    expect(getCurrentProject()?.root).toBe(dirA);
    expect(getCurrentProject()?.db.open).toBe(true);
 // 业务请求仍可用
    const cfgRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect(cfgRes.status).toBe(200);
    expect((await cfgRes.json()).data.id).toBe("proj-a");
  });

  it("open 失败后单例干净：无当前项目时 open 失败 → 单例保持 null（不悬挂）", async () => {
    const dir = makeTmpDir();
    seedOldProject(dir);
    mkdirSync(join(dir, "data.db.v0.bak"), { recursive: true }); // 备份目标为目录 → 重建失败

    const res = await buildApp().request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(res.status).toBe(500);
    expect(getCurrentProject()).toBeNull(); // 无悬挂（旧代码此处会悬挂指向已关连接）
  });

  it("open 失败（openDatabase 阶段：data.db 为目录）也不影响当前项目", async () => {
    const dirA = makeTmpDir();
    initProjectDir(dirA, makeConfig("proj-a", "项目A"));
    const app = buildApp();
    await app.request("/api/v1/project/open", { method: "POST", headers: HOST_HEADERS, body: JSON.stringify({ path: dirA }) });

 // B：project.json 合法但 data.db 是目录 → openDatabase 抛 SQLITE_CANTOPEN
    const dirB = makeTmpDir();
    initProjectDir(dirB, makeConfig("proj-b", "项目B"));
    rmSync(join(dirB, "data.db"), { force: true });
    mkdirSync(join(dirB, "data.db"));

    const res = await app.request("/api/v1/project/open", { method: "POST", headers: HOST_HEADERS, body: JSON.stringify({ path: dirB }) });
    expect(res.status).toBe(500);
 // 单例保持 A、连接有效
    expect(getCurrentProject()?.root).toBe(dirA);
    expect(getCurrentProject()?.db.open).toBe(true);
  });
});

// ============ POST /api/v1/project/close ============

describe("POST /project/close", () => {
  it("关闭后 currentProject 清空、连接释放；重复 close 幂等返回 saved:true", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-c", "项目"));
    const app = buildApp();
    await app.request("/api/v1/project/open", { method: "POST", headers: HOST_HEADERS, body: JSON.stringify({ path: dir }) });
    const opened = getCurrentProject()!;
    expect(opened.db.open).toBe(true);

    const res = await app.request("/api/v1/project/close", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { saved: true } });
    expect(getCurrentProject()).toBeNull();
    expect(opened.db.open).toBe(false); // 连接已释放

 // 幂等：无当前项目时 close 仍返回 saved:true
    const res2 = await app.request("/api/v1/project/close", { method: "POST", headers: HOST_HEADERS });
    expect(res2.status).toBe(200);
    expect(await res2.json()).toEqual({ success: true, data: { saved: true } });
  });
});

// ============ GET/PUT /api/v1/project/config ============

describe("GET/PUT /project/config", () => {
 /** open 一个正常项目并返回测试 app */
  async function openProject(dir: string): Promise<Hono> {
    initProjectDir(dir, makeConfig("proj-cfg", "配置项目"));
    const app = buildApp();
    const res = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(res.status).toBe(200);
    return app;
  }

  it("无当前项目时 GET /config → 409 NO_PROJECT_OPEN", async () => {
    const res = await buildApp().request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "NO_PROJECT_OPEN", message: expect.stringContaining("open") },
    });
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
        kind: "novel", // makeConfig 缺 kind → 读侧兜底缺省
        authorId: null, // makeConfig 缺 author_id → null
        schemaVersion: SCHEMA_VERSION,
        currentPosition: null,
        deductionNodes: [], // makeConfig 缺字段 → 读侧兜底空数组
        backupFrequencyMinutes: 10, // makeConfig 缺字段 → 读侧缺省兜底 10
        premise: "", // makeConfig 缺字段 → 读侧兜底空串
        storyConcept: "", // 缺字段 → 读侧兜底空串
        logline: "", // 缺字段 → 读侧兜底空串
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
 // 绕过 ProjectFileConfig 类型直接写盘：模拟存量（无该键）/ 脏值 project.json
      writeFileSync(
        join(dir, PROJECT_FILE_NAME),
        JSON.stringify({ ...makeConfig("proj-kind-fb", "兜底项目"), ...(c.raw === undefined ? {} : { kind: c.raw }) }),
        "utf8",
      );
      const app = buildApp();
      const opened = await app.request("/api/v1/project/open", {
        method: "POST",
        headers: HOST_HEADERS,
        body: JSON.stringify({ path: dir }),
      });
      expect(opened.status).toBe(200);
      expect((await opened.json()).data.config.kind, c.label).toBe("novel");
      const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
      expect((await getRes.json()).data.kind, c.label).toBe("novel");
 // 写侧只写显式：PUT 无关字段不把兜底值（或脏值）写回盘
      const putRes = await app.request("/api/v1/project/config", {
        method: "PUT",
        headers: HOST_HEADERS,
        body: JSON.stringify({ name: "改名不动 kind" }),
      });
      expect(putRes.status).toBe(200);
      const file = readProjectFile(dir);
      expect(file?.name, c.label).toBe("改名不动 kind");
 // kind 不被凭空添加，也不把脏值写回
      expect(file, c.label).not.toHaveProperty("kind");
    }
  });

  it("书级故事三字段：PUT 写入 → GET 读回；空串清空；越界 400；练习工作区 400 KIND_MISMATCH", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);

    // 三个字段缺省都是空串（读侧兜底，不是 undefined）
    const initial = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await initial.json()) as { data: Record<string, unknown> }).toMatchObject({
      data: { storyConcept: "", premise: "", logline: "" },
    });

    // 写入 → 读回（响应形态 camelCase）
    const put = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({
        story_concept: "一个铸剑师的三十年",
        premise: "一个铸剑师的故事",
        logline: "铸剑师找回了师门",
      }),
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
    // 落盘形态是 snake_case
    expect(readProjectFile(dir)?.story_concept).toBe("一个铸剑师的三十年");
    expect(readProjectFile(dir)?.logline).toBe("铸剑师找回了师门");
    expect(readProjectFile(dir)?.premise).toBe("一个铸剑师的故事");

    // 空串 = 清空（不是「不动」）
    await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ premise: "" }),
    });
    const cleared = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect(((await cleared.json()) as { data: { premise: string } }).data.premise).toBe("");

    // 在途对话时改前提 → 409（释放运行时会 abort 在途流 ⇒ 不许静默中止），且不落盘
    const stream = beginActiveStream(dir, "chat");
    try {
      const busy = await app.request("/api/v1/project/config", {
        method: "PUT",
        headers: HOST_HEADERS,
        body: JSON.stringify({ premise: "改到一半的对话" }),
      });
      expect(busy.status).toBe(409);
      expect(((await busy.json()) as { error: { code: string } }).error.code).toBe("CHAT_BUSY");
      expect(readProjectFile(dir)?.premise).toBe(""); // 清空后的值没被覆盖
    } finally {
      stream.release();
    }

    // 越界 → 400（三个字段各有各的上限，不得共用一个数）
    const overflows: Array<{ key: string; body: Record<string, string> }> = [
      { key: "story_concept", body: { story_concept: "甲".repeat(MAX_PROJECT_STORY_CONCEPT_CHARS + 1) } },
      { key: "premise", body: { premise: "甲".repeat(MAX_PROJECT_PREMISE_CHARS + 1) } },
      { key: "logline", body: { logline: "甲".repeat(MAX_PROJECT_LOGLINE_CHARS + 1) } },
    ];
    for (const c of overflows) {
      const tooLong = await app.request("/api/v1/project/config", {
        method: "PUT",
        headers: HOST_HEADERS,
        body: JSON.stringify(c.body),
      });
      expect(tooLong.status, c.key).toBe(400);
      expect(((await tooLong.json()) as { error: { code: string } }).error.code, c.key).toBe("VALIDATION_ERROR");
    }

    // 练习工作区没有「这本书讲什么」⇒ 400 KIND_MISMATCH（不静默忽略；空串也算写入）
    const practiceDir = makeTmpDir();
    initProjectDir(practiceDir, { ...makeConfig("proj-practice", "练习区"), kind: "practice" });
    const practiceApp = buildApp();
    const opened = await practiceApp.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: practiceDir }),
    });
    expect(opened.status).toBe(200);
    const practiceBodies: Array<Record<string, string>> = [
      { premise: "练习区不该有前提" },
      { story_concept: "练习区不该有构思" },
      { logline: "练习区不该有主线" },
      { logline: "" },
    ];
    for (const body of practiceBodies) {
      const practice = await practiceApp.request("/api/v1/project/config", {
        method: "PUT",
        headers: HOST_HEADERS,
        body: JSON.stringify(body),
      });
      expect(practice.status, JSON.stringify(body)).toBe(400);
      expect(((await practice.json()) as { error: { code: string } }).error.code).toBe("KIND_MISMATCH");
    }
  });

  it("在途对话：logline / premise 值变化 → 409 且不落盘；仅改 storyConcept 或传回等值 → 200", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const put = (body: Record<string, string>) =>
      app.request("/api/v1/project/config", { method: "PUT", headers: HOST_HEADERS, body: JSON.stringify(body) });

    // 先落一份基线（无在途流）
    expect((await put({ premise: "既有前提", logline: "既有主线" })).status).toBe(200);

    const stream = beginActiveStream(dir, "chat");
    try {
      // 值变化 → 409（前缀会变，释放运行时会 abort 在途流）
      const loglineBusy = await put({ logline: "改到一半的主线" });
      expect(loglineBusy.status).toBe(409);
      expect(((await loglineBusy.json()) as { error: { code: string } }).error.code).toBe("CHAT_BUSY");
      const premiseBusy = await put({ premise: "改到一半的前提" });
      expect(premiseBusy.status).toBe(409);
      // 不落盘（两次都被挡下）
      expect(readProjectFile(dir)?.logline).toBe("既有主线");
      expect(readProjectFile(dir)?.premise).toBe("既有前提");

      // 仅改 story_concept：不进提示 ⇒ 不 409（也不释放运行时）
      const conceptOnly = await put({ story_concept: "在途期间写下的构思" });
      expect(conceptOnly.status).toBe(200);
      expect(readProjectFile(dir)?.story_concept).toBe("在途期间写下的构思");

      // 显式传回等值：不算「值变化」⇒ 不 409
      const unchanged = await put({ logline: "既有主线", premise: "既有前提" });
      expect(unchanged.status).toBe(200);
    } finally {
      stream.release();
    }
  });

  it("值变化后释放运行时：无在途流时 PUT 新主线 → 200 且落盘（下一次装配用新前缀）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ logline: "铸剑师找回了师门" }),
    });
    expect(res.status).toBe(200);
    expect(readProjectFile(dir)?.logline).toBe("铸剑师找回了师门");
    // 读侧恒下发（空串兜底只在缺键时）
    const got = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect(((await got.json()) as { data: { logline: string } }).data.logline).toBe("铸剑师找回了师门");
  });

  it("PUT /config 传 kind → 400 VALIDATION_ERROR（strict 拒绝：改 kind 会破坏目录语义）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ kind: "practice" }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "VALIDATION_ERROR", message: expect.stringContaining("kind"), fields: expect.any(Array) },
    });
 // 盘上 kind 不被写入（无当前项目 kind 变更，拒绝的 PUT 不留痕）
    expect(readProjectFile(dir)).not.toHaveProperty("kind");
  });

  it("PUT /config 传 author_id → 400 VALIDATION_ERROR（strict 拒绝：作家只在懒创建时写入）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ author_id: "jiangnan" }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "VALIDATION_ERROR", message: expect.stringContaining("author_id"), fields: expect.any(Array) },
    });
    expect(readProjectFile(dir)).not.toHaveProperty("author_id"); // 拒绝的 PUT 不留痕
  });

  it("PUT 更新 name/language → updated:true，GET 读回新值，project.json updated_at 刷新", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);

    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "新名字", language: "en" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { updated: true } });

    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    const body = await getRes.json();
    expect(body.data.name).toBe("新名字");
    expect(body.data.language).toBe("en");
    expect(body.data.updatedAt).not.toBe(T0);
 // 盘上同步（写入 project.json）
    expect(readProjectFile(dir)?.name).toBe("新名字");
  });

  it("PUT 传 prompt → 400 VALIDATION_ERROR（prompt 已移除，strict schema 拒绝）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ prompt: "新提示词" }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("PUT current_position 指向存在的非软删**章**节点 → 更新成功", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ current_position: "ch-1" }),
    });
    expect(res.status).toBe(200);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.currentPosition).toBe("ch-1");
  });

  it("PUT current_position 指向场景节点 → 400 VALIDATION_ERROR（章级收窄，卡片 1.1）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ current_position: "sc-1" }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "VALIDATION_ERROR", message: expect.stringContaining("须指向章节点") },
    });
  });

  it("PUT current_position 指向卷节点 → 400 VALIDATION_ERROR（章级收窄，卡片 1.1）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ current_position: "vol-1" }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("PUT current_position 指向不存在的节点 → 400 OUTLINE_NODE_NOT_FOUND", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ current_position: "sc-999" }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "OUTLINE_NODE_NOT_FOUND", message: expect.stringContaining("sc-999") },
    });
  });

  it("PUT current_position 指向软删节点 → 400 OUTLINE_NODE_NOT_FOUND", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ current_position: "ch-2" }), // makeOutlineTree 中 deleted: true
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "OUTLINE_NODE_NOT_FOUND", message: expect.stringContaining("软删") },
    });
  });

  it("PUT current_position: null 允许（清除当前位置）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
 // 先设一个合法值（章节点），再清空
    await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ current_position: "ch-1" }),
    });
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ current_position: null }),
    });
    expect(res.status).toBe(200);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.currentPosition).toBeNull();
  });

 // ============ backup_frequency_minutes（B2.1） ============

  it("PUT backup_frequency_minutes 枚举值 30 → updated:true，GET 读回 30，project.json 写入 30", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ backup_frequency_minutes: 30 }),
    });
    expect(res.status).toBe(200);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.backupFrequencyMinutes).toBe(30);
    expect(readProjectFile(dir)?.backup_frequency_minutes).toBe(30);
  });

  it("PUT backup_frequency_minutes 1（新增档位）→ updated:true，GET 读回 1", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ backup_frequency_minutes: 1 }),
    });
    expect(res.status).toBe(200);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.backupFrequencyMinutes).toBe(1);
    expect(readProjectFile(dir)?.backup_frequency_minutes).toBe(1);
  });

  it("PUT backup_frequency_minutes: null → 关闭（写盘 null，GET 返回 null）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ backup_frequency_minutes: null }),
    });
    expect(res.status).toBe(200);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.backupFrequencyMinutes).toBeNull();
    expect(readProjectFile(dir)?.backup_frequency_minutes).toBeNull();
  });

  it("PUT backup_frequency_minutes 非枚举（0/7）→ 400 VALIDATION_ERROR（0 仅读侧兼容旧数据，写侧用 null 关闭）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    for (const bad of [0, 7]) {
      const res = await app.request("/api/v1/project/config", {
        method: "PUT",
        headers: HOST_HEADERS,
        body: JSON.stringify({ backup_frequency_minutes: bad }),
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        success: false,
        error: { code: "VALIDATION_ERROR", message: expect.any(String), fields: ["backup_frequency_minutes"] },
      });
    }
  });

  it("project.json 显式 null/0（旧数据）→ GET 返回 null（关闭）；读侧不兜底为缺省", async () => {
    for (const raw of [null, 0]) {
      const dir = makeTmpDir();
      initProjectDir(dir, { ...makeConfig("proj-null", "关闭备份"), backup_frequency_minutes: raw });
      const app = buildApp();
      const openRes = await app.request("/api/v1/project/open", {
        method: "POST",
        headers: HOST_HEADERS,
        body: JSON.stringify({ path: dir }),
      });
      expect(openRes.status).toBe(200);
      const res = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
      expect((await res.json()).data.backupFrequencyMinutes).toBeNull();
    }
  });

  it("旧项目文件缺字段：GET 兜底 10；PUT 无关字段不把 10 写盘（写只写显式）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir); // makeConfig 缺 backup_frequency_minutes
 // 读侧兜底 10
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.backupFrequencyMinutes).toBe(10);
 // PUT 无关字段（name）→ 不写 backup_frequency_minutes（字段保持缺失）
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "改名不改备份" }),
    });
    expect(res.status).toBe(200);
    const file = readProjectFile(dir);
    expect(file?.name).toBe("改名不改备份");
    expect(file).not.toHaveProperty("backup_frequency_minutes");
  });

  it("无当前项目时 PUT /config → 409 NO_PROJECT_OPEN", async () => {
    const res = await buildApp().request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "x" }),
    });
    expect(res.status).toBe(409);
  });

 // ============ deduction_nodes（推演边界标记，D1） ============

 /** 推演边界用例树：vol-1 → ch-1（含场景 sc-1）/ ch-2；vol-2 → ch-3；软删章 ch-9（直挂 root）+ 软删卷 vol-3（含 ch-4） */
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

 /** 打开带推演用例树的项目 */
  async function openDeductionProject(dir: string): Promise<Hono> {
    initProjectDir(dir, makeConfig("proj-ded", "推演项目"), deductionTree());
    const app = buildApp();
    const res = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(res.status).toBe(200);
    return app;
  }

  it("PUT deduction_nodes 乱序 + 重复 → 去重并按可见章先序归一（GET 与盘上一致）", async () => {
    const dir = makeTmpDir();
    const app = await openDeductionProject(dir);
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ deduction_nodes: ["ch-3", "ch-1", "ch-1"] }),
    });
    expect(res.status).toBe(200);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.deductionNodes).toEqual(["ch-1", "ch-3"]);
    expect(readProjectFile(dir)?.deduction_nodes).toEqual(["ch-1", "ch-3"]);
  });

  it("PUT deduction_nodes: [] → 清空全部标记（盘上写空数组）", async () => {
    const dir = makeTmpDir();
    const app = await openDeductionProject(dir);
    await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ deduction_nodes: ["ch-1", "ch-2"] }),
    });
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ deduction_nodes: [] }),
    });
    expect(res.status).toBe(200);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.deductionNodes).toEqual([]);
    expect(readProjectFile(dir)?.deduction_nodes).toEqual([]);
  });

  it("省略 deduction_nodes → 不动现有标记（PUT 其他字段后仍在）", async () => {
    const dir = makeTmpDir();
    const app = await openDeductionProject(dir);
    await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ deduction_nodes: ["ch-2"] }),
    });
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "改名不动标记" }),
    });
    expect(res.status).toBe(200);
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.deductionNodes).toEqual(["ch-2"]);
  });

  it("PUT deduction_nodes 含不存在 id → 400 OUTLINE_NODE_NOT_FOUND", async () => {
    const dir = makeTmpDir();
    const app = await openDeductionProject(dir);
    const res = await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ deduction_nodes: ["ch-1", "ch-999"] }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "OUTLINE_NODE_NOT_FOUND", message: expect.stringContaining("ch-999") },
    });
    expect(readProjectFile(dir)?.deduction_nodes).toBeUndefined(); // 校验失败不写盘
  });

  it("PUT deduction_nodes 含已软删章（根级软删章 / 软删卷内章）→ 400 OUTLINE_NODE_NOT_FOUND", async () => {
    const dir = makeTmpDir();
    const app = await openDeductionProject(dir);
    for (const nodeId of ["ch-9", "ch-4"]) {
      const res = await app.request("/api/v1/project/config", {
        method: "PUT",
        headers: HOST_HEADERS,
        body: JSON.stringify({ deduction_nodes: [nodeId] }),
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        success: false,
        error: { code: "OUTLINE_NODE_NOT_FOUND", message: expect.stringContaining("软删") },
      });
    }
  });

  it("PUT deduction_nodes 含非章（卷 / 场景）→ 400 VALIDATION_ERROR", async () => {
    const dir = makeTmpDir();
    const app = await openDeductionProject(dir);
    for (const nodeId of ["vol-1", "sc-1"]) {
      const res = await app.request("/api/v1/project/config", {
        method: "PUT",
        headers: HOST_HEADERS,
        body: JSON.stringify({ deduction_nodes: [nodeId] }),
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        success: false,
        error: { code: "VALIDATION_ERROR", message: expect.stringContaining("须指向章节点") },
      });
    }
  });

  it("旧 project.json 缺 deduction_nodes → GET 兜底 []，且 PUT 无关字段不把空数组写盘（写只写显式）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir); // makeConfig 缺字段
    const getRes = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.deductionNodes).toEqual([]);
    await app.request("/api/v1/project/config", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "改名不写标记" }),
    });
    expect(readProjectFile(dir)).not.toHaveProperty("deduction_nodes");
  });

  it("读侧原样返回（不过滤失效 id）：盘上带软删章 id → GET 仍返回（过滤在渲染/注入/工具三处）", async () => {
    const dir = makeTmpDir();
 // 直接以盘上值 seed（open 前）模拟「标记后章被软删」的存量状态（PUT 侧不允许写入这类值）
    initProjectDir(dir, { ...makeConfig("proj-ded", "推演项目"), deduction_nodes: ["ch-9", "ch-1"] }, deductionTree());
    const app = buildApp();
    const openRes = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(openRes.status).toBe(200);
    const res = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await res.json()).data.deductionNodes).toEqual(["ch-9", "ch-1"]);
  });
});

// ============ GET/PUT /api/v1/project/agents（项目规则文件） ============

describe("GET/PUT /project/agents", () => {
 /** 打开新项目并返回 app（agents 为空态） */
  async function openProject(dir: string): Promise<Hono> {
    initProjectDir(dir, makeConfig("proj-agents", "规则项目"));
    const app = buildApp();
    const res = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(res.status).toBe(200);
    return app;
  }

  it("无当前项目时 GET /agents → 409 NO_PROJECT_OPEN（与 /config 一致）", async () => {
    const res = await buildApp().request("/api/v1/project/agents", { headers: HOST_HEADERS });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("NO_PROJECT_OPEN");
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
    expect(body.data.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/); // ISO 8601
  });

  it("PUT 整体替换 → 200 { saved:true, updatedAt }；GET 读回新内容；mtime 更新", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const res = await app.request("/api/v1/project/agents", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ content: "新规则：主角必须成长" }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.saved).toBe(true);
    expect(body.data.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
 // 盘上原子写（无临时文件残留）
    expect(readAgentsFile(dir)).toBe("新规则：主角必须成长");
    expect(existsSync(join(dir, `.${AGENTS_FILE_NAME}.tmp`))).toBe(false);
 // GET 读回
    const getRes = await app.request("/api/v1/project/agents", { headers: HOST_HEADERS });
    expect((await getRes.json()).data.content).toBe("新规则：主角必须成长");
  });

  it("PUT 空串 = 清空规则（保留空文件不删除，exists 语义稳定）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    writeAgentsFile(dir, "旧规则");
    const res = await app.request("/api/v1/project/agents", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ content: "" }),
    });
    expect(res.status).toBe(200);
    expect(readAgentsFile(dir)).toBe(""); // 空文件保留
    expect(existsSync(join(dir, AGENTS_FILE_NAME))).toBe(true);
    const getRes = await app.request("/api/v1/project/agents", { headers: HOST_HEADERS });
    const body = await getRes.json();
    expect(body.data.content).toBe("");
    expect(body.data.exists).toBe(true); // 空文件 exists 仍为 true
  });

  it("PUT 请求体缺 content / 非法 → 400 VALIDATION_ERROR", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    for (const bad of [{}, { content: 123 }, null]) {
      const res = await app.request("/api/v1/project/agents", {
        method: "PUT",
        headers: HOST_HEADERS,
        body: JSON.stringify(bad),
      });
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("无当前项目时 PUT /agents → 409 NO_PROJECT_OPEN", async () => {
    const res = await buildApp().request("/api/v1/project/agents", {
      method: "PUT",
      headers: HOST_HEADERS,
      body: JSON.stringify({ content: "x" }),
    });
    expect(res.status).toBe(409);
  });
});

// ============ GET/PUT /project/prompts（书级内核提示词覆盖，2026-12） ============

describe("GET/PUT /project/prompts", () => {
  /** 打开新项目（小说 / 练习）并返回 app */
  async function openProject(dir: string, kind: "novel" | "practice" = "novel"): Promise<Hono> {
    const config =
      kind === "practice"
        ? { ...makeConfig("proj-prompts-practice", "练习提示词"), kind, author_id: AUTHOR_IDS[0]! }
        : makeConfig("proj-prompts", "提示词项目");
    initProjectDir(dir, config);
    const app = buildApp();
    const res = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(res.status).toBe(200);
    return app;
  }

  it("无当前项目 → GET/PUT 都 409 NO_PROJECT_OPEN（提示词属于书）", async () => {
    const get = await buildApp().request("/api/v1/project/prompts", { headers: HOST_HEADERS });
    expect(get.status).toBe(409);
    expect((await get.json()).error.code).toBe("NO_PROJECT_OPEN");
    const put = await buildApp().request("/api/v1/project/prompts", {
      method: "PUT",
      headers: JSON_HEADERS,
      body: JSON.stringify({ enabled: true, prompts: { novel: "x" } }),
    });
    expect(put.status).toBe(409);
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
    const put = await app.request("/api/v1/project/prompts", {
      method: "PUT",
      headers: JSON_HEADERS,
      body: JSON.stringify({ enabled: true, prompts: { novel: "  自定义小说  " } }),
    });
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
    const app = await openProject(dir);
    await app.request("/api/v1/project/prompts", {
      method: "PUT",
      headers: JSON_HEADERS,
      body: JSON.stringify({ enabled: true, prompts: { novel: "先写一份" } }),
    });
    expect(existsSync(join(dir, "prompts.json"))).toBe(true);
    const put = await app.request("/api/v1/project/prompts", {
      method: "PUT",
      headers: JSON_HEADERS,
      body: JSON.stringify({ enabled: true, prompts: { novel: `  ${BUILTIN_PROMPTS.novel}  ` } }),
    });
    expect(put.status).toBe(200);
    expect((await put.json()).data.fileStatus).toBe("missing");
    expect(existsSync(join(dir, "prompts.json"))).toBe(false);
  });

  it("越界键（小说书写 practice）→ 400 且不落盘；练习书反向同理，且 keys 只有一份", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const stray = await app.request("/api/v1/project/prompts", {
      method: "PUT",
      headers: JSON_HEADERS,
      body: JSON.stringify({ enabled: true, prompts: { practice: "越界" } }),
    });
    expect(stray.status).toBe(400);
    expect((await stray.json()).error.code).toBe("VALIDATION_ERROR");
    expect(existsSync(join(dir, "prompts.json"))).toBe(false);

    const practiceDir = makeTmpDir();
    const practiceApp = await openProject(practiceDir, "practice");
    const getPractice = await practiceApp.request("/api/v1/project/prompts", { headers: HOST_HEADERS });
    expect((await getPractice.json()).data.keys).toEqual(["practice"]);
    const practiceStray = await practiceApp.request("/api/v1/project/prompts", {
      method: "PUT",
      headers: JSON_HEADERS,
      body: JSON.stringify({ enabled: true, prompts: { novel: "越界" } }),
    });
    expect(practiceStray.status).toBe(400);
  });

  it("超限 / 未知键 → 400 VALIDATION_ERROR，且不落盘", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const over = await app.request("/api/v1/project/prompts", {
      method: "PUT",
      headers: JSON_HEADERS,
      body: JSON.stringify({ enabled: true, prompts: { novel: "a".repeat(MAX_PROMPT_OVERRIDE_CHARS + 1) } }),
    });
    expect(over.status).toBe(400);
    const unknown = await app.request("/api/v1/project/prompts", {
      method: "PUT",
      headers: JSON_HEADERS,
      body: JSON.stringify({ enabled: true, prompts: { novel: "x", nope: "y" } }),
    });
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
    const fixed = await app.request("/api/v1/project/prompts", {
      method: "PUT",
      headers: JSON_HEADERS,
      body: JSON.stringify({ enabled: true, prompts: { deduction: "修好了" } }),
    });
    expect((await fixed.json()).data.fileStatus).toBe("ok");
  });

  it("有在途对话 → 409 CHAT_BUSY（释放运行时会中止在途流）", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir);
    const chat = beginActiveChat(dir);
    try {
      const res = await app.request("/api/v1/project/prompts", {
        method: "PUT",
        headers: JSON_HEADERS,
        body: JSON.stringify({ enabled: true, prompts: { novel: "不该写进去" } }),
      });
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("CHAT_BUSY");
      expect(existsSync(join(dir, "prompts.json"))).toBe(false);
    } finally {
      chat.release();
    }
  });
});

// ============ GET /api/v1/project/list（书架模式 S1.5） ============

describe("GET /project/list（书架：创作根各工作区目录扫描）", () => {
 /** 在创作根下造一个工作区（<目录>/<name>/ 含 project.json，updated_at 可控；kind 可显式给） */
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

 /** 小说工作区（books/<name>/） */
  function seedBook(root: string, name: string, updatedAt: string): string {
    return seedWorkspace(root, "books", name, updatedAt);
  }

  it("books/ 下两本书 → 返回两条（id/name/path/kind/updatedAt），按 updatedAt 倒序", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    seedBook(root, "第一本", "2026-08-01T10:00:00Z");
    seedBook(root, "第二本", "2026-08-02T10:00:00Z");

    const res = await buildApp().request("/api/v1/project/list", { headers: HOST_HEADERS });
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
        authorId: null, // 小说工作区无作家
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
 // 小说区旧、练习区新 → 练习区排前（跨目录统一排序，服务端不分组）
    seedWorkspace(root, "books", "旧小说", "2026-08-01T10:00:00Z");
    seedWorkspace(root, "practice", "仿写练习", "2026-08-03T10:00:00Z", "practice", "jiangnan");

    const res = await buildApp().request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect((await res.json()).data.books).toEqual([
      {
        id: "proj-仿写练习",
        name: "仿写练习",
        path: join(root, "practice", "仿写练习"),
        kind: "practice",
        authorId: "jiangnan", // 练习行回预置作家 id（客户端据此与作家清单对应）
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
    seedWorkspace(root, "practice", "无 kind 练习", "2026-08-01T10:00:00Z"); // 不传 kind

    const res = await buildApp().request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect((await res.json()).data.books[0]).toEqual({
      id: "proj-无 kind 练习",
      name: "无 kind 练习",
      path: join(root, "practice", "无 kind 练习"),
      kind: "novel",
      authorId: null, // kind 兜底为 novel ⇒ 即便盘上有 author_id 也不下发（仅练习工作区有值）
      updatedAt: "2026-08-01T10:00:00Z",
    });
  });

  it("旧文件缺 updated_at / created_at → updatedAt 回落 project.json 的 mtime（不再整表 500）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const dir = join(root, "books", "旧书");
    mkdirSync(dir, { recursive: true });
 // 手写旧形态 project.json：只留 validateProjectFile 必检的三项（时间戳缺失，读侧声明可缺省）
    writeFileSync(
      join(dir, PROJECT_FILE_NAME),
      JSON.stringify({ id: "proj-旧书", name: "旧书", language: "zh", schema_version: SCHEMA_VERSION }),
      "utf8",
    );

    const res = await buildApp().request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const book = (await res.json()).data.books[0];
    expect(book).toMatchObject({ id: "proj-旧书", name: "旧书", path: dir, kind: "novel" });
 // mtime 精确到毫秒 —— 直接与文件 stat 对比，不写死时间
    expect(book.updatedAt).toBe(statSync(join(dir, PROJECT_FILE_NAME)).mtime.toISOString());
  });

  it("两目录均不存在 → 空数组（不报错），rootPath 仍返回创作根", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const res = await buildApp().request("/api/v1/project/list", { headers: HOST_HEADERS });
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

    const res = await buildApp().request("/api/v1/project/list", { headers: HOST_HEADERS });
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
    mkdirSync(join(root, "books", "草稿箱"), { recursive: true }); // 无 project.json
    writeFileSync(join(root, "books", "笔记.txt"), "不是书", "utf8"); // 非目录
    mkdirSync(join(root, "practice", "空练习区"), { recursive: true }); // 无 project.json

    const res = await buildApp().request("/api/v1/project/list", { headers: HOST_HEADERS });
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
 // 不 open/create 任何项目（currentProject = null）
    const res = await buildApp().request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect((await res.json()).data.books).toHaveLength(1);
  });

  it("创作根自身有 project.json 时，list 仍只列工作区目录（根自身不是工作区，兼容旧语义）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
 // 根自身是旧语义项目（含 project.json）
    writeProjectFile(root, makeConfig("proj-root", "根项目"));
    seedBook(root, "书架上的书", "2026-08-01T10:00:00Z");

    const res = await buildApp().request("/api/v1/project/list", { headers: HOST_HEADERS });
    const body = await res.json();
 // 根自身不出现在 books 列表（books 只列工作区子目录）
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
 // beforeEach 已 setProjectRoot(null)
    const res = await buildApp().request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe("INTERNAL_ERROR");
  });

  it("端到端联动：POST /project/create 创建书到 创作根/books/<书名>/ → list 扫到该书（书架主链路）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const app = buildApp();

 // 走真实 create 路由（mkdir recursive + 三文件 + user_version），前端拼 books/ 路径语义
    const bookDir = join(root, "books", "联动书");
    const createRes = await app.request("/api/v1/project/create", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: bookDir, config: { name: "联动书" } }),
    });
    expect(createRes.status).toBe(200);
 // 三文件已创建（create 语义不回归）
    expect(readProjectFile(bookDir)?.name).toBe("联动书");

 // list 扫到该书：id/name/path/kind/updatedAt 与盘上 project.json 一致（不依赖 open/currentProject）
    const listRes = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect(listRes.status).toBe(200);
    const body = await listRes.json();
    expect(body.data.rootPath).toBe(root);
 // 项目身份按 id 回传（不按 name）；kind = 创建时写入的缺省 novel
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

 // 再建一本 → 仍可扫到（两本）
    const bookDir2 = join(root, "books", "第二本联动");
    await app.request("/api/v1/project/create", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: bookDir2 }),
    });
    const listRes2 = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect((await listRes2.json()).data.books).toHaveLength(2);
  });
});

// ============ GET /api/v1/project/export（导出 zip 三文件） ============

/**
 * 构造含实体数据的项目并 open（export / import roundtrip 共用）：
 * initProjectDir + 插入实体 + open 路由切换 currentProject
 */
async function openSeededProject(
  dir: string,
  id = "proj-exp",
  name = "导出项目",
  charId = "char-exp",
  charName = "导出角色",
): Promise<Hono> {
  initProjectDir(dir, makeConfig(id, name));
 // 写入真实数据：导出后解包出的 data.db 应能直接打开且含该实体（WAL 已合并验证）
  const db = openDatabase(join(dir, "data.db"));
  try {
    db.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
      charId, "character", charName, T0, T0,
    );
  } finally {
    closeDatabase(db);
  }
  const app = buildApp();
  const res = await app.request("/api/v1/project/open", {
    method: "POST",
    headers: HOST_HEADERS,
    body: JSON.stringify({ path: dir }),
  });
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
 // RFC 5987 filename*：UTF-8 percent-encoded 中文书名（解码后校验）
    expect(disposition).toContain("filename*=UTF-8''");
    expect(decodeURIComponent(disposition)).toContain("导出项目.zip");

    const unzipped = unzipSync(new Uint8Array(await res.arrayBuffer()));
 // 三文件齐全（key = zip 条目名，与数据文件原名一致）
    expect(Object.keys(unzipped).sort()).toEqual(["data.db", "outline.json", "project.json"]);
 // project.json / outline.json 与源文件字节一致
    expect(Buffer.from(unzipped["project.json"]).equals(readFileSync(join(dir, "project.json")))).toBe(true);
    expect(Buffer.from(unzipped["outline.json"]).equals(readFileSync(join(dir, "outline.json")))).toBe(true);
 // data.db：与盘上主文件字节一致（export 前已 wal_checkpoint(TRUNCATE)）
    expect(Buffer.from(unzipped["data.db"]).equals(readFileSync(join(dir, "data.db")))).toBe(true);
  });

  it("zip 内 data.db 为完整快照：已打开连接上的写入（仅存于 WAL）经 checkpoint 合并入包（ora-4 真实验证）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-wal", "WAL 项目"));
    const app = buildApp();
    await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
 // 关键（ora-4 修复）：在**已打开的项目连接**上插入——better-sqlite3 WAL 模式下
 // 数据此刻仅存于 -wal 文件。反证：盘上主文件不含该实体；若 export 解包出的
 // data.db 能查到 → 证明 wal_checkpoint(TRUNCATE) 真实合并（卖点）。
 // 旧版用例经独立连接写入后 close（WAL 恒空），checkpoint 从未被真正验证。
    const active = getCurrentProject()!;
    active.db.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
      "char-wal", "character", "WAL角色", T0, T0,
    );
    expect(readFileSync(join(dir, "data.db")).includes(Buffer.from("WAL角色"))).toBe(false); // 主文件不含（未合并）

    const res = await app.request("/api/v1/project/export", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const unzipped = unzipSync(new Uint8Array(await res.arrayBuffer()));
 // 解包出的 data.db（导出时已 checkpoint）应能直接查到 WAL 中的实体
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
 // key 只可能出现在两个明文 JSON 中（data.db 二进制不做子串断言，避免误报）
    const text = [unzipped["project.json"], unzipped["outline.json"]]
      .map((b) => Buffer.from(b).toString("utf8"))
      .join("\n");
    expect(text).not.toContain("api_key");
    expect(text).not.toContain("sk-");
  });

  it("无当前项目 → 409 NO_PROJECT_OPEN（与 /config 一致）", async () => {
    const res = await buildApp().request("/api/v1/project/export", { headers: HOST_HEADERS });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "NO_PROJECT_OPEN", message: expect.stringContaining("open") },
    });
  });

  it("练习工作区：/export 照常出三文件包；/export-novel → 400 KIND_MISMATCH（小说语义）", async () => {
    const dir = join(makeTmpDir(), "practice", "仿写练习");
    initProjectDir(
      dir,
      { ...makeConfig("proj-exp-practice", "仿写练习"), kind: "practice" },
      { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] },
    );
    const app = buildApp();
    const openRes = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(openRes.status).toBe(200);

 // 三文件包对两种 kind 都可用（与小说侧同一条管道）
    const res = await app.request("/api/v1/project/export", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    const unzipped = unzipSync(new Uint8Array(await res.arrayBuffer()));
    expect(Object.keys(unzipped).sort()).toEqual(["data.db", "outline.json", "project.json"]);

 // 小说文档导出是小说语义：练习工作区 → 400 KIND_MISMATCH（不产包）
    const novelRes = await app.request("/api/v1/project/export-novel", { headers: HOST_HEADERS });
    expect(novelRes.status).toBe(400);
    expect((await novelRes.json()).error.code).toBe("KIND_MISMATCH");
  });

  it("data.db 缺失（损坏）→ 500 INTERNAL_ERROR，不导出半成品包", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-exp2", "损坏项目"));
    const app = buildApp();
    await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
 // open 成功后先释放句柄再删 data.db（**顺序不可颠倒**）：Windows 上 sqlite 句柄会锁住
 // data.db（rmSync → EPERM），而 export 在碰库之前先查三文件存在性 —— 「已关库 + 文件缺失」
 // 与「打开中 + 文件缺失」走的是同一条 500 分支，先关不影响语义，且平台无关
    const opened = getCurrentProject();
    if (opened !== null) closeProject(opened);
    rmSync(join(dir, "data.db"), { force: true });

    const res = await app.request("/api/v1/project/export", { headers: HOST_HEADERS });
    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe("INTERNAL_ERROR");
  });
});

// ============ POST /api/v1/project/import（校验 + 原子搬入） ============

describe("POST /project/import（zip 导入新书）", () => {
 /** 造 multipart 请求体（file = zip 字节 + name = 书名） */
  function importForm(zipBytes: Uint8Array, name: string): FormData {
    const form = new FormData();
 // new Uint8Array(zipBytes)：fflate 返回 ArrayBufferLike 泛型，复制为 ArrayBuffer 视图
 // 以满足 BlobPart 类型约束（TS 5.7 泛型 Uint8Array）
    form.append("file", new File([new Uint8Array(zipBytes)], "backup.zip", { type: "application/zip" }));
    form.append("name", name);
    return form;
  }

 /** 从真实项目导出 zip（路由），供 roundtrip / 冲突等用例复用 */
  async function exportZip(app: Hono): Promise<Uint8Array> {
    const res = await app.request("/api/v1/project/export", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    return new Uint8Array(await res.arrayBuffer());
  }

 /** 手工打包一本书目录三文件为 zip（未打开的书无法走 export 端点；initProjectDir 关闭连接时 WAL 已合并） */
  function bookZip(dir: string): Uint8Array {
    return zipSync({
      "project.json": readFileSync(join(dir, "project.json")),
      "outline.json": readFileSync(join(dir, "outline.json")),
      "data.db": readFileSync(join(dir, "data.db")),
    });
  }

 /** 目标工作区盘上状态指纹（「不写任何文件」判据：三文件 sha256 + .backups/ 条目清单——
  * 后者同时兼查「覆盖前快照未生成」） */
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
 // 源项目：含实体数据 + open（export 需要 currentProject）
    const srcDir = makeTmpDir();
    const app = await openSeededProject(srcDir, "proj-src", "源书", "char-src", "源角色");
    const srcCfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await srcCfg.json()).data.id).toBe("proj-src");
    const srcOutline = readOutlineFile(srcDir);
 // 源实体基线（DB 直查——测试 app 未挂 entity 路由，数据完整性本质对比同一张表）
    const srcDb = openDatabase(join(srcDir, "data.db"));
    const srcEntities = srcDb.prepare("SELECT id, type, name FROM entities ORDER BY id").all();
    closeDatabase(srcDb);

 // 导出 → 导入（新书名）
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
      mode: "new", // 分流：id 不匹配书架 → 导入为新书
    });
 // 新书目录三文件生成（project.json id 沿用源 id——数据原样恢复）
    const bookDir = join(root, "books", "导入的新书");
    expect(readProjectFile(bookDir)?.id).toBe("proj-src");
 // name 归一为目录名（id 是身份、name 是展示名——「目录名 = 书名」不变式）
    expect(readProjectFile(bookDir)?.name).toBe("导入的新书");
    expect(readOutlineFile(bookDir)).toEqual(srcOutline);
 // import 不打开（与 create 一致）
    expect(getCurrentProject()?.root).toBe(srcDir);

 // 数据完整：打开新书 → config 与源一致 + 实体表与源一致
    const openRes = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: bookDir }),
    });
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
    const res = await buildApp().request("/api/v1/project/import", {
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
    const res = await buildApp().request("/api/v1/project/import", {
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
 // 合法三文件 + 恶意条目（如 ../../evil.txt 形状名）
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-x", "x"));
    const evilZip = zipSync({
      "project.json": readFileSync(join(dir, "project.json")),
      "outline.json": readFileSync(join(dir, "outline.json")),
      "data.db": readFileSync(join(dir, "data.db")),
      "../../evil.txt": new TextEncoder().encode("pwned"),
    });
    const res = await buildApp().request("/api/v1/project/import", {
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
    const res = await buildApp().request("/api/v1/project/import", {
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
 // 构造未来版本备份：合法三文件 + data.db user_version = SCHEMA_VERSION + 1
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

    const res = await buildApp().request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(futureZip, "未来版书"),
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "SCHEMA_VERSION_MISMATCH", message: expect.stringContaining("更高版本程序") },
    });
 // 拒绝导入：books/ 无残留
    expect(existsSync(join(root, "books", "未来版书"))).toBe(false);
  });

  it("旧版本备份（user_version < SCHEMA_VERSION）→ 409 文案提示「旧版本程序且无可用迁移路径」（当前 MIGRATIONS 为空无路径，仍拒绝）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
 // 构造旧版本备份：合法 project.json/outline.json + data.db user_version=0（新库默认）
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-old", "旧版"));
    const oldDb = openDatabase(join(dir, "data.db"));
    setUserVersion(oldDb, 0); // 旧版本（< SCHEMA_VERSION）
    closeDatabase(oldDb);
    const oldZip = zipSync({
      "project.json": readFileSync(join(dir, "project.json")),
      "outline.json": readFileSync(join(dir, "outline.json")),
      "data.db": readFileSync(join(dir, "data.db")),
    });

    const res = await buildApp().request("/api/v1/project/import", {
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
      "data.db": new Uint8Array(), // 0 字节：SQLite 会当新库（user_version=0），必须先按坏包拒
    });
    const res = await buildApp().request("/api/v1/project/import", {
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
 // 三本不同 id 的源书（同名去重只发生在「id 不匹配」的新书导入分支；bookZip 直接打包，
 // 不依赖 currentProject 单例——避免 openSeededProject 互相切换）
    const srcDirA = makeTmpDir();
    initProjectDir(srcDirA, makeConfig("proj-dup-a", "源书A"));
    const srcDirB = makeTmpDir();
    initProjectDir(srcDirB, makeConfig("proj-dup-b", "源书B"));
    const srcDirC = makeTmpDir();
    initProjectDir(srcDirC, makeConfig("proj-dup-c", "源书C"));
    const app = buildApp();

 // 先导入书 A（同名书）
    const okRes = await app.request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(bookZip(srcDirA), "同名书"),
    });
    expect(okRes.status).toBe(200);
    expect((await okRes.json()).data).toMatchObject({ mode: "new", path: join(root, "books", "同名书") });

 // 再导入书 B（不同 id）同名 → 不再 409：目录去重为 同名书 (2)/，project.json name 同步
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
 // 两本并存：首本 name 不变，(2) 的 project.json name 同步为去重名（「目录名 = 书名」不变式）
    expect(readProjectFile(join(root, "books", "同名书"))?.name).toBe("同名书");
    expect(readProjectFile(join(root, "books", "同名书 (2)"))?.name).toBe("同名书 (2)");

 // 连续去重递增：再导入书 C 同名 → (3)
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
    const res = await buildApp().request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(zip, "../escape"),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toContain("书名");
 // books/ 外无残留（逃逸目录未被创建）
    expect(existsSync(join(root, "books", "..", "escape"))).toBe(false);
  });

  it("缺少 file → 400；**未传 name → 用备份内的书名**（name 可选，2026-09 起）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
 // 无 file
    const noFile = new FormData();
    noFile.append("name", "无文件书");
    const res1 = await buildApp().request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: noFile,
    });
    expect(res1.status).toBe(400);
    expect((await res1.json()).error.message).toContain("file");
 // 无 name（书名为空）→ 不应 400：以备份内的 project.json 的 name 为准
 //（背景：备份文件名是 `<时间戳>-<自动|手动>-<设备>-人物N-设定N-章N`，拿它当书名会把元信息写进目录名）
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-n", "备份里的书名"));
    const noName = new FormData();
    noName.append("file", new File([bookZip(dir)], "backup.zip"));
    const res2 = await buildApp().request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: noName,
    });
    expect(res2.status).toBe(200);
    const body2 = await res2.json();
    expect(body2.data.name).toBe("备份里的书名");
    expect(body2.data.mode).toBe("new");
 // 目录名与 project.json 内 name 均为备份名（「目录名 = 书名」不变式）
    const target = join(root, "books", "备份里的书名", PROJECT_FILE_NAME);
    expect(existsSync(target)).toBe(true);
    expect(JSON.parse(readFileSync(target, "utf8")).name).toBe("备份里的书名");
  });

  it("备份内书名为空串/非法字符（手工改坏的包）→ 兜底「导入的书籍」", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-bad", "bad/name")); // 含 “/” 非法
    const form = new FormData();
    form.append("file", new File([bookZip(dir)], "backup.zip"));
    const res = await buildApp().request("/api/v1/project/import", {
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
    const res = await buildApp().request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(bookZip(dir), "../escape2"),
    });
    expect(res.status).toBe(400);
  });

  it("创作根未注入（setProjectRoot 未调用）→ 500 INTERNAL_ERROR（防御，同 list）", async () => {
 // beforeEach 已 setProjectRoot(null)
    const res = await buildApp().request("/api/v1/project/import", {
      method: "POST",
      headers: HOST_HEADERS,
      body: importForm(new Uint8Array(), "任意书"),
    });
    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe("INTERNAL_ERROR");
  });

 // ============ B2.3 分流：id 匹配 → 覆盖恢复 ============

  it("id 匹配当前打开的书 → 覆盖恢复（mode: restored）：name 归一为目录名 + 覆盖前快照 + db 重连 + 数据回滚", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const bookDir = join(root, "books", "书A");
    initProjectDir(bookDir, makeConfig("proj-imp-cur", "书A"));
    const app = buildApp();
    const openRes = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: bookDir }),
    });
    expect(openRes.status).toBe(200);
 // 导出当前状态（zip 内数据 = 旧提示词）
    const zip = await exportZip(app);
 // 修改数据（language + 大纲清空）
    writeProjectFile(bookDir, { ...makeConfig("proj-imp-cur", "书A"), language: "en" });
    writeOutlineFile(bookDir, { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] });

 // 导入同一 id 的 zip（请求 name 任意——覆盖场景 name 不生效，归一为目录名）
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
      name: "书A", // name 归一为当前目录名（不是请求名，不是 zip 内 name）
      mode: "restored",
    });
 // 数据回滚（覆盖恢复 = 恢复备份时点数据）
    expect(readProjectFile(bookDir)?.language).toBe("zh");
    expect(readFileSync(join(bookDir, "outline.json"), "utf8")).toContain("第一卷");
 // 覆盖前快照（后悔药）：.backups/ 有备份文件
    expect(readdirSync(join(bookDir, ".backups")).length).toBeGreaterThan(0);
 // db 重连：config 端点可用、当前项目引用未变
    const cfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect(cfg.status).toBe(200);
    expect(getCurrentProject()?.root).toBe(bookDir);
    expect(getCurrentProject()?.db.open).toBe(true);
  });

  it("id 匹配书架其他书（未打开）→ 覆盖恢复：目标按 id 定位、数据回滚、当前打开的书不受影响", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
 // 书A（打开）+ 书B（未打开，初始数据 B1）
    const dirA = join(root, "books", "书A");
    initProjectDir(dirA, makeConfig("proj-imp-oa", "书A"));
    const dirB = join(root, "books", "书B");
    initProjectDir(dirB, makeConfig("proj-imp-ob", "书B"));
    const app = buildApp();
    const openRes = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dirA }),
    });
    expect(openRes.status).toBe(200);
 // 书B 备份（旧数据 B1）→ 改书B 数据为 B2 → 导入书B 的 zip（id 匹配书架书B）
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
      name: "书B", // 归一为书B 目录名（不是 zip 内 name——zip 内 name 也是书B，一致）
      mode: "restored",
    });
 // 书B 数据回滚到 B1（覆盖恢复生效）；未打开 → 无连接可重连，文件层替换
    expect(readProjectFile(dirB)?.language).toBe("zh");
 // 覆盖前快照生成（临时连接管道）
    expect(readdirSync(join(dirB, ".backups")).length).toBeGreaterThan(0);
 // 当前打开的书A 不受影响（连接与数据完好）
    const cfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await cfg.json()).data.name).toBe("书A");
    expect(getCurrentProject()?.root).toBe(dirA);
  });

 // ============ 工作区类型：导入目标目录按**包内 kind**（新建入口）/ 覆盖入口校验类型相等 ============

  it("包内 kind = practice → 落 practice/<名>/（不落 books/）；缺 kind → 落 books/<名>/（旧包兜底）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const app = buildApp();

 // 练习包（project.json 显式 kind: practice）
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
    expect(existsSync(join(root, "books", "仿写练习"))).toBe(false); // 不落小说目录

 // 旧包（project.json 无 kind 键）→ 按 novel 兜底落 books/
    const legacySrc = makeTmpDir();
    initProjectDir(legacySrc, makeConfig("proj-legacy-src", "旧包书"));
    expect(readProjectFile(legacySrc)?.kind).toBeUndefined(); // 前置：源包确实缺 kind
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
    const app = buildApp();
 // 本机已有同名小说（不同 id）→ 不得干扰练习包的落点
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
    expect(readProjectFile(join(root, "books", "同名区"))?.id).toBe("proj-novel-same"); // 小说同名未被覆盖
  });

  it("id 命中未打开的书：包内 kind = novel ≠ 目标 practice/ → 400 KIND_MISMATCH（不写任何文件、不留快照）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const practiceDir = join(root, "practice", "练习区");
    initProjectDir(practiceDir, { ...makeConfig("proj-imp-practice", "练习区"), kind: "practice" });
    const app = buildApp();
 // 包：同 id 但 kind = novel（手工改过 kind / 错放目录的包）——目标目录在 practice/ ⇒ 类型不符即拒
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
 // 零触碰：三文件内容不变、盘上数据未回滚（覆盖前快照也未生成）
    expect(diskState(practiceDir)).toEqual(before);
    expect(readProjectFile(practiceDir)?.language).toBe("zh");
    expect(existsSync(join(root, "books", "练习区"))).toBe(false); // 包内 kind 未被用来新建小说目录
  });

  it("id 命中未打开的书 + kind 相等（practice）→ 照旧覆盖恢复；kind 保持目标目录侧，改名/删除均可用", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const practiceDir = join(root, "practice", "练习区");
    initProjectDir(practiceDir, { ...makeConfig("proj-imp-practice-eq", "练习区"), kind: "practice" });
    const app = buildApp();
 // 包：同 id 同 kind（practice）——覆盖恢复按 id 定位 practice/ 目录（不按 books/<名> 找）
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
      path: practiceDir, // 按 id 定位到的 practice/ 目录（不是 books/练习区）
      name: "练习区",
      mode: "restored",
    });
    expect(readProjectFile(practiceDir)?.language).toBe("en"); // 数据照常随包替换
    expect(readProjectFile(practiceDir)?.kind).toBe("practice"); // kind 归一为目标目录侧
    expect(existsSync(join(root, "books", "练习区"))).toBe(false);

 // 收敛验证：该工作区可改名（kind 与目录位置一致 ⇒ 目录约束成立）
    const openRes = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: practiceDir }),
    });
    expect(openRes.status).toBe(200);
    const renamed = await app.request("/api/v1/project/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "练习区改" }),
    });
    expect(renamed.status).toBe(200);
    const renamedDir = join(root, "practice", "练习区改");
    expect((await renamed.json()).data).toEqual({ renamed: true, path: renamedDir, name: "练习区改" });
    expect(readProjectFile(renamedDir)?.kind).toBe("practice");

 // 收敛验证：该工作区可删
    const deleted = await app.request("/api/v1/project/delete", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: renamedDir }),
    });
    expect(deleted.status).toBe(200);
    expect((await deleted.json()).data).toMatchObject({ deleted: true, path: renamedDir });
    expect(existsSync(renamedDir)).toBe(false);
  });

  it("id 命中未打开的书 + kind 相符：包内 name ≠ 目标目录名 → 覆盖后盘上 name 归一为目录名（目录名 = 书名不变式）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const bookDir = join(root, "books", "目录名");
    initProjectDir(bookDir, makeConfig("proj-imp-name-norm", "目录名"));
    const app = buildApp();
 // 包：同 id、kind 相符（缺省 novel），但包内 name = 「包内旧名」≠ 目标目录名「目录名」
 // ——判别「归一为目录名」与「照抄包内 name」的**唯一判别点**（既有用例的包内 name 与目录名相同，无法区分）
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
      path: bookDir, // 按 id 定位到的目录（不是 books/包内旧名）
      name: "目录名",
      mode: "restored",
    });
 // 盘上 project.json 的 name = 目录名（包内旧名未被写回）
    expect(readProjectFile(bookDir)?.name).toBe("目录名");
    expect(readProjectFile(bookDir)?.language).toBe("en"); // 数据确实随包替换（用例非空转）
  });

  it("旧包（缺 kind）id 命中未打开的练习工作区 → 400 KIND_MISMATCH（缺字段即小说包）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const practiceDir = join(root, "practice", "旧包练习区");
    initProjectDir(practiceDir, { ...makeConfig("proj-imp-legacy-practice", "旧包练习区"), kind: "practice" });
    const app = buildApp();
    const srcDir = makeTmpDir();
    initProjectDir(srcDir, { ...makeConfig("proj-imp-legacy-practice", "旧包练习区"), language: "en" });
    expect(readProjectFile(srcDir)?.kind).toBeUndefined(); // 前置：源包确实缺 kind（旧版本程序产物）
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
    const app = buildApp();
    const openRes = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: bookDir }),
    });
    expect(openRes.status).toBe(200);
 // 包：同 id 但 kind = practice（手工改坏/错放目录的包）→ 不得把 practice 写进 books/（卡 11 的 kind 归一残留轴）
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
 // 零触碰：三文件字节 + .backups/ 清单（当时打开的书不因被拒而替换/快照）
    expect(diskState(bookDir)).toEqual(before);
    expect(readProjectFile(bookDir)?.language).toBe("zh");
    expect(getCurrentProject()?.root).toBe(bookDir);
    expect(getCurrentProject()?.db.open).toBe(true); // db 连接未动
    expect(getCurrentProject()?.config.language).toBe("zh"); // 内存 config 未随包覆盖
    expect((await app.request("/api/v1/project/config", { headers: HOST_HEADERS })).status).toBe(200);
  });

  it("旧包（缺 kind）id 命中当前打开的小说书 → 覆盖恢复成功，盘上**补写** kind: \"novel\"", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const bookDir = join(root, "books", "旧包书");
    initProjectDir(bookDir, makeConfig("proj-imp-legacy-novel", "旧包书"));
    expect(readProjectFile(bookDir)?.kind).toBeUndefined(); // 前置：目标自身也是旧形态（缺 kind）
    const app = buildApp();
    const openRes = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: bookDir }),
    });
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
    expect(readProjectFile(bookDir)?.language).toBe("en"); // 数据随包替换
    expect(readProjectFile(bookDir)?.kind).toBe("novel"); // 旧包被补写显式 kind（写侧只写显式值）
    expect(readProjectFile(bookDir)?.id).toBe("proj-imp-legacy-novel"); // id 保留（身份不变）
    expect(getCurrentProject()?.config.kind).toBe("novel"); // 内存 config 同步为盘上值
  });

  it("对照（id 不匹配的新建导入）：同一份 practice 包仍按包内 kind 落 practice/<名>/，不归一到已有 books/ 目录", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const app = buildApp();
 // 盘上已有小说工作区（对照：新建导入不去凑已有目录的 kind）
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

// ============ POST /api/v1/project/rename（重命名当前书籍） ============

describe("POST /project/rename（重命名当前书籍）", () => {
 /** 在创作根 books/ 下造书并 open（rename 只对 books/ 下的书开放） */
  async function openBookInRoot(root: string, name: string, id = "proj-rn"): Promise<Hono> {
    const dir = join(root, "books", name);
    initProjectDir(dir, makeConfig(id, name));
    const app = buildApp();
    const res = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(res.status).toBe(200);
    return app;
  }

  it("成功：目录原子移动 + project.json name 更新 + 当前项目引用同步 + .backups/ 随目录携带", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const app = await openBookInRoot(root, "旧名字");
    const oldDir = join(root, "books", "旧名字");
 // 先留一个备份（验证 .backups/ 随目录移动）
    const bk = await app.request("/api/v1/project/backup", { method: "POST", headers: HOST_HEADERS });
    expect(bk.status).toBe(200);
    const backupName = (await bk.json()).data.backup.fileName;

    const res = await app.request("/api/v1/project/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "新名字" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: { renamed: true, path: join(root, "books", "新名字"), name: "新名字" },
    });
 // 目录移动：旧目录消失、新目录存在
    expect(existsSync(oldDir)).toBe(false);
    const newDir = join(root, "books", "新名字");
    expect(existsSync(newDir)).toBe(true);
 // project.json name 更新（目录名 = 书名不变式）
    expect(readProjectFile(newDir)?.name).toBe("新名字");
 // .backups/ 随目录移动自然携带
    expect(existsSync(join(newDir, ".backups", backupName))).toBe(true);
 // 当前项目引用同步（config 端点 name + project.root 指向新目录）
    const cfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await cfg.json()).data.name).toBe("新名字");
 // 库连接已接回新目录（关闭 → 移动 → 重开）：只断文件与 config 的话「忘了重开 / 开到旧路径」
 // 照样能过（Windows 上文件移动本身就会因句柄未关而失败，Linux 上不会）——这三条是唯一实据
    const cur = getCurrentProject();
    expect(cur?.db.open).toBe(true);
    expect(cur?.db.name).toBe(join(newDir, "data.db"));
    expect(getCurrentProject()?.root).toBe(newDir);
 // rename 后备份写入新目录（定时器/管道路径跟随同一 project 引用）
    const bk2 = await app.request("/api/v1/project/backup", { method: "POST", headers: HOST_HEADERS });
    expect(bk2.status).toBe(200);
    const bk2Name = (await bk2.json()).data.backup.fileName;
    expect(existsSync(join(newDir, ".backups", bk2Name))).toBe(true);
 // 书架列表反映新名
    const list = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
    expect((await list.json()).data.books.map((b: { name: string }) => b.name)).toContain("新名字");
  });

  it("lastProject 跟随新目录：重命名后重启恢复指向新路径（不是已消失的旧目录）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const app = await openBookInRoot(root, "旧名字");
    // open 已记下旧路径（同一键，rename 负责前移）
    expect(readLastProject(root)).toBe(join(root, "books", "旧名字"));

    const res = await app.request("/api/v1/project/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "新名字" }),
    });
    expect(res.status).toBe(200);
    expect(readLastProject(root)).toBe(join(root, "books", "新名字"));
    expect(existsSync(join(root, "books", "旧名字"))).toBe(false);
  });

  it("目标目录已被其他书占用 → 409 PROJECT_ALREADY_EXISTS，当前书不动", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const app = await openBookInRoot(root, "旧名字");
 // 另一本「新名字」已存在（未打开）
    initProjectDir(join(root, "books", "新名字"), makeConfig("proj-other", "新名字"));
    const res = await app.request("/api/v1/project/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "新名字" }),
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "PROJECT_ALREADY_EXISTS", message: expect.stringContaining("同名") },
    });
 // 当前书未被移动（目录与 name 原样）
    expect(existsSync(join(root, "books", "旧名字"))).toBe(true);
    expect(readProjectFile(join(root, "books", "旧名字"))?.name).toBe("旧名字");
    // 失败分支不写 lastProject（仍是 open 记下的旧路径）
    expect(readLastProject(root)).toBe(join(root, "books", "旧名字"));
  });

  it("校验：非法书名（路径分隔符/纯点/空）→ 400 VALIDATION_ERROR", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const app = await openBookInRoot(root, "旧名字");
    for (const bad of ["a/b", "a\\b", "..", ".", "", "  "]) {
      const res = await app.request("/api/v1/project/rename", {
        method: "POST",
        headers: HOST_HEADERS,
        body: JSON.stringify({ name: bad }),
      });
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("无当前项目 → 409 NO_PROJECT_OPEN", async () => {
    const res = await buildApp().request("/api/v1/project/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "任意名" }),
    });
    expect(res.status).toBe(409);
  });

  it("目录名未变（自身）→ 幂等成功，无副作用", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const app = await openBookInRoot(root, "旧名字");
    const res = await app.request("/api/v1/project/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "旧名字" }),
    });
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
    const app = buildApp();
    const openRes = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: oldDir }),
    });
    expect(openRes.status).toBe(200);

    const res = await app.request("/api/v1/project/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "新练习区" }),
    });
    expect(res.status).toBe(200);
    const newDir = join(root, "practice", "新练习区");
    expect((await res.json()).data).toEqual({ renamed: true, path: newDir, name: "新练习区" });
    expect(existsSync(oldDir)).toBe(false); // 旧目录消失
    expect(existsSync(newDir)).toBe(true);
    expect(existsSync(join(root, "books", "新练习区"))).toBe(false); // 不落到小说目录
 // project.json name 同步（目录名 = 名字不变式）+ kind 不变
    expect(readProjectFile(newDir)?.name).toBe("新练习区");
    expect(readProjectFile(newDir)?.kind).toBe("practice");
 // 当前工作区引用同步（定时器/备份管道跟随同一引用）
    expect(getCurrentProject()?.root).toBe(newDir);
    const cfg = await app.request("/api/v1/project/config", { headers: HOST_HEADERS });
    expect((await cfg.json()).data).toEqual(expect.objectContaining({ name: "新练习区", kind: "practice" }));
  });

  it("kind 与目录不一致（practice 文件放在 books/ 下）→ 400 VALIDATION_ERROR（目录约束按 kind）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const misplaced = join(root, "books", "错位练习区");
    initProjectDir(misplaced, { ...makeConfig("proj-rn-misplaced", "错位练习区"), kind: "practice" });
    const app = buildApp();
    const openRes = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: misplaced }),
    });
    expect(openRes.status).toBe(200);

    const res = await app.request("/api/v1/project/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "改名" }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
    expect(existsSync(misplaced)).toBe(true); // 目录未动
  });
});

// ============ POST /api/v1/project/backup/rename（B2.6） ============

describe("POST /project/backup/rename", () => {
 /** open 一个正常项目并返回测试 app（本 describe 局部 helper，config describe 的同名函数不在此作用域） */
  async function openProject(dir: string): Promise<Hono> {
    const app = buildApp();
    const res = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(res.status).toBe(200);
    return app;
  }

  it("成功改名：manual 备份只改名称段（时间戳与 kind 保持）、文件确实改名、GET /backups 反映新名与 kind", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-ren-ep", "端点改名"));
    const app = await openProject(dir);
 // 造一个带标签的手动备份（POST /backup）
    const bk = await app.request("/api/v1/project/backup", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "旧名" }),
    });
    expect(bk.status).toBe(200);
    const oldName = (await bk.json()).data.backup.fileName;
    expect(oldName).toMatch(/-旧名-人物\d+-设定\d+-章\d+\.zip$/);

    const res = await app.request("/api/v1/project/backup/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: oldName, name: "新名" }),
    });
    expect(res.status).toBe(200);
    const backup = (await res.json()).data.backup;
 // 时间戳/类型/设备/统计段保持，仅标签段改变（旧名 → 新名）
    expect(backup.fileName).toBe(oldName.replace("-旧名-人物", "-新名-人物"));
    expect(backup.kind).toBe("manual");
    expect(backup.name).toBe("新名");
    expect(existsSync(join(dir, ".backups", oldName))).toBe(false); // 旧文件已改名
    expect(existsSync(join(dir, ".backups", backup.fileName))).toBe(true);

 // GET /backups 反映新名 + kind（列表项带 kind）
    const listRes = await app.request("/api/v1/project/backups", { headers: HOST_HEADERS });
    const backups = (await listRes.json()).data.backups;
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatchObject({ fileName: backup.fileName, kind: "manual", name: "新名" });
  });

  it("auto 备份改名：类型/设备/统计段保持（kind 不随重命名改变）；name 空串清除标签段", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-ren-auto", "自动备份改名"));
    const app = await openProject(dir);
 // 手工造 auto 带标签备份文件（模拟自动备份重命名场景）
    const backupsDir = join(dir, ".backups");
    mkdirSync(backupsDir, { recursive: true });
    writeFileSync(join(backupsDir, "20260813-101500123-自动-设备-旧名-人物1-设定2-章3.zip"), "auto");

 // 改名 → 只换标签段（类型/设备/统计保持原份的值）
    const res = await app.request("/api/v1/project/backup/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: "20260813-101500123-自动-设备-旧名-人物1-设定2-章3.zip", name: "新名" }),
    });
    expect(res.status).toBe(200);
    const backup = (await res.json()).data.backup;
    expect(backup.fileName).toBe("20260813-101500123-自动-设备-新名-人物1-设定2-章3.zip");
    expect(backup.kind).toBe("auto");
    expect(backup.name).toBe("新名");
    expect(existsSync(join(backupsDir, "20260813-101500123-自动-设备-旧名-人物1-设定2-章3.zip"))).toBe(false);
    expect(existsSync(join(backupsDir, backup.fileName))).toBe(true);

 // 再清名称（name 空串）→ 无标签段（尾部统计段仍可从尾部倒切）
    const clearRes = await app.request("/api/v1/project/backup/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: backup.fileName, name: "" }),
    });
    expect(clearRes.status).toBe(200);
    const cleared = (await clearRes.json()).data.backup;
    expect(cleared.fileName).toBe("20260813-101500123-自动-设备-人物1-设定2-章3.zip");
    expect(cleared.kind).toBe("auto");
    expect(cleared).not.toHaveProperty("name");
  });

  it("幂等：重命名为相同名称 → 200 返回当前条目（不报错、文件不动）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-ren-idem", "幂等改名"));
    const app = await openProject(dir);
    const bk = await app.request("/api/v1/project/backup", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "同名" }),
    });
    const oldName = (await bk.json()).data.backup.fileName;
    const res = await app.request("/api/v1/project/backup/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: oldName, name: "同名" }),
    });
    expect(res.status).toBe(200);
    const backup = (await res.json()).data.backup;
    expect(backup.fileName).toBe(oldName);
    expect(backup.kind).toBe("manual");
    expect(existsSync(join(dir, ".backups", oldName))).toBe(true); // 文件原样保留
  });

  it("新名称非法（路径分隔符/超长/纯点）→ 400 VALIDATION_ERROR，原文件不动", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-ren-badname", "非法名"));
    const app = await openProject(dir);
    const bk = await app.request("/api/v1/project/backup", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "旧名" }),
    });
    const oldName = (await bk.json()).data.backup.fileName;
    for (const bad of ["a/b", "a\\b", "..", "a".repeat(31)]) {
      const res = await app.request("/api/v1/project/backup/rename", {
        method: "POST",
        headers: HOST_HEADERS,
        body: JSON.stringify({ fileName: oldName, name: bad }),
      });
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
    }
    expect(existsSync(join(dir, ".backups", oldName))).toBe(true); // 无副作用
  });

  it("文件名格式非法（路径分隔符/非时间戳）→ 400 VALIDATION_ERROR；合法格式但不存在 → 404", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-ren-badfn", "非法文件"));
    const app = await openProject(dir);
    for (const bad of ["../20260813-101500.zip", "a/20260813-101500.zip", "20260813-101500.zip/..", "notes.txt", ""]) {
      const res = await app.request("/api/v1/project/backup/rename", {
        method: "POST",
        headers: HOST_HEADERS,
        body: JSON.stringify({ fileName: bad, name: "新名" }),
      });
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
    }
 // 合法格式但 .backups/ 内不存在 → 404
    const notFound = await app.request("/api/v1/project/backup/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: "20260813-101500000-手动-设备-人物0-设定0-章0.zip", name: "新名" }),
    });
    expect(notFound.status).toBe(404);
    const notFoundBody = await notFound.json();
    expect(notFoundBody.error.code).toBe("VALIDATION_ERROR");
    expect(notFoundBody.error.message).toContain("备份不存在");
  });

  it("目标文件名已存在 → 409 BACKUP_TARGET_EXISTS（oracle P1-1：同毫秒双 manual 清标签后撞名）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-ren-conflict", "目标冲突"));
    const app = await openProject(dir);
 // 造可达冲突：同毫秒 manual 源（带标签） + 已存在的无标签目标（清标签后撞名）
    const backupsDir = join(dir, ".backups");
    mkdirSync(backupsDir, { recursive: true });
    writeFileSync(join(backupsDir, "20260813-101500000-手动-设备-来源-人物0-设定0-章0.zip"), "src");
    writeFileSync(join(backupsDir, "20260813-101500000-手动-设备-人物0-设定0-章0.zip"), "target");

    const res = await app.request("/api/v1/project/backup/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: "20260813-101500000-手动-设备-来源-人物0-设定0-章0.zip", name: "" }),
    });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe("BACKUP_TARGET_EXISTS");
    expect(body.error.message).toContain("目标备份文件名已存在");
 // 数据零损失：源未被移动、目标未被覆盖
    expect(existsSync(join(backupsDir, "20260813-101500000-手动-设备-来源-人物0-设定0-章0.zip"))).toBe(true);
    expect(readFileSync(join(backupsDir, "20260813-101500000-手动-设备-人物0-设定0-章0.zip"), "utf8")).toBe("target");
  });

  it("请求体校验：缺 fileName / 多余字段 → 400 VALIDATION_ERROR（含 fields）", async () => {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig("proj-ren-schema", "schema"));
    const app = await openProject(dir);
 // 缺 fileName
    const noFile = await app.request("/api/v1/project/backup/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ name: "新名" }),
    });
    expect(noFile.status).toBe(400);
    const noFileBody = await noFile.json();
    expect(noFileBody.error.code).toBe("VALIDATION_ERROR");
    expect(noFileBody.error.fields).toContain("fileName");
 // 多余字段（.strict）
    const extra = await app.request("/api/v1/project/backup/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: "x.zip", name: "新名", extra: 1 }),
    });
    expect(extra.status).toBe(400);
    expect((await extra.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("无当前项目 → 409 NO_PROJECT_OPEN", async () => {
    const res = await buildApp().request("/api/v1/project/backup/rename", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ fileName: "20260813-101500123.zip", name: "新名" }),
    });
    expect(res.status).toBe(409);
  });
});

// ============ 导出/导入 zip 条目（ora-4 钉死） ============

describe("导出/导入 zip 条目（ora-4）", () => {
  it("shared PROJECT_EXPORT_FILE_NAMES 与 db 包三常量相等（export 组装与 import 校验不漂移）", () => {
    expect([...PROJECT_EXPORT_FILE_NAMES].sort()).toEqual(
      [PROJECT_FILE_NAME, OUTLINE_FILE_NAME, DATA_DB_FILE_NAME].sort(),
    );
  });
});

// ============ 卡 7：自动推送的路由接线（fire-and-forget） ============

describe("卡 7 自动推送接线", () => {
  beforeEach(() => {
    vi.mocked(mockAutoPushOnClose).mockReset().mockResolvedValue(undefined);
    vi.mocked(mockAutoPushAfterManualBackup).mockReset().mockResolvedValue(undefined);
  });

  /** 打开一本临时书（返回 app 与目录） */
  async function openBook(id: string): Promise<Hono> {
    const dir = makeTmpDir();
    initProjectDir(dir, makeConfig(id, "推送接线"));
    const app = buildApp();
    const res = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: HOST_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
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
    // 参数 = 当前项目（推送只读 .backups/ 与 cloud.json，不需要 db 连接）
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
    const app = buildApp();
    const res = await app.request("/api/v1/project/close", { method: "POST", headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(vi.mocked(mockAutoPushOnClose)).not.toHaveBeenCalled();
  });
});

// ============ POST /project/backup 的请求体口径（2026-12） ============

describe("POST /project/backup 的请求体口径（空 body / 坏 JSON）", () => {
  it("空 body 仍成功；坏 JSON → 400，且保留「备份请求体非法:」前缀（本端点不带 fields）", async () => {
    const root = makeTmpDir();
    setProjectRoot(root);
    const dir = join(root, "books", "备份口径");
    initProjectDir(dir, makeConfig("proj-bk", "备份口径"));
    const app = buildApp();
    const open = await app.request("/api/v1/project/open", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ path: dir }),
    });
    expect(open.status).toBe(200);

    // 空 body 是契约内的形态（字段全可选：不带 body 也成功）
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
