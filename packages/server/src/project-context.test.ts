import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ProjectFileConfig } from "@whispering233/ai-editor-shared";
import {
  closeDatabase,
  getUserVersion,
  openDatabase,
  SCHEMA_VERSION,
  setUserVersion,
  writeOutlineFile,
  writeProjectFile,
} from "@whispering233/ai-editor-db";
import { closeProject, detectProject, initProject } from "./project-context.js";
import { projectCycle, tempDirs } from "./test-support/index.js";

const temp = tempDirs();
projectCycle();

describe("项目检测与初始化（启动待命，不无条件初始化）", () => {
  it("空目录：detectProject 返回 null，且不创建任何文件（含目录）", () => {
    const dir = temp.make("ai-editor-test-");
    expect(detectProject(dir)).toBeNull();
    expect(existsSync(join(dir, "project.json"))).toBe(false);
    expect(existsSync(join(dir, "outline.json"))).toBe(false);
    expect(existsSync(join(dir, "data.db"))).toBe(false);
  });

  it("不存在的嵌套目录：detectProject 返回 null 且不建目录（待命语义，修复前会建目录初始化）", () => {
    const dir = join(temp.make("ai-editor-test-"), "nested", "deep", "proj");
    expect(detectProject(dir)).toBeNull();
    expect(existsSync(dir)).toBe(false);
  });

  it("存在 project.json：detectProject 打开返回上下文（两次检测 id 一致、db 已打开）", () => {
    const dir = temp.make("ai-editor-test-");
    const p1 = initProject(dir);
    const id1 = p1.config.id;
    closeProject(p1);
    const p2 = detectProject(dir);
    try {
      expect(p2).not.toBeNull();
      expect(p2!.config.id).toBe(id1);
      expect(p2!.db.open).toBe(true);
    } finally {
      closeProject(p2!);
    }
  });

  it("initProject 显式初始化：建嵌套目录 + 三文件 + proj- 前缀 id + schema_version 同步写库（create 路由语义）", () => {
    const dir = join(temp.make("ai-editor-test-"), "nested", "deep", "proj");
    const project = initProject(dir, { name: "指定名" });
    try {
      expect(existsSync(dir)).toBe(true);
      const config = JSON.parse(readFileSync(join(dir, "project.json"), "utf8"));
      expect(config.id).toMatch(/^proj-/);
      expect(config.name).toBe("指定名");
      expect(config.schema_version).toBeTypeOf("number");
      expect(config.current_position).toBeNull();
      const outline = JSON.parse(readFileSync(join(dir, "outline.json"), "utf8"));
      expect(outline).toEqual({ id: "root", type: "root", schema_version: config.schema_version, children: [] });
      const dbHead = readFileSync(join(dir, "data.db"));
      expect(dbHead.subarray(0, 15).toString("utf8")).toBe("SQLite format 3");
      expect(getUserVersion(project.db)).toBe(SCHEMA_VERSION);
    } finally {
      closeProject(project);
    }
  });
});

const T0 = "2026-08-01T10:00:00Z";

const PREV_VERSION = 6;

function seedLegacyProject(dir: string, version: number): void {
  mkdirSync(dir, { recursive: true });
  const config: ProjectFileConfig = {
    id: "proj-legacy",
    name: "旧库",
    language: "zh",
    schema_version: version,
    current_position: null,
    created_at: T0,
    updated_at: T0,
  };
  writeProjectFile(dir, config);
  writeOutlineFile(dir, { id: "root", type: "root", schema_version: version, children: [] });
  const db = openDatabase(join(dir, "data.db"));
  setUserVersion(db, version);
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

describe("启动路径的版本对齐", () => {
  it("旧版本库（可迁移）：开机直达即前向迁移——版本对齐 + abilities→ability_panel + 迁移前快照", () => {
    const dir = temp.make("ai-editor-test-");
    seedLegacyProject(dir, PREV_VERSION);

    const project = detectProject(dir);
    try {
      expect(project).not.toBeNull();
      expect(getUserVersion(project!.db)).toBe(SCHEMA_VERSION);
      const row = project!.db.prepare("SELECT data FROM entities WHERE id = 'char-1'").get() as { data: string };
      const data = JSON.parse(row.data) as Record<string, unknown>;
      expect(data.abilities).toBeUndefined();
      expect(data.ability_panel).toEqual([{ name: "能力", children: [{ name: "剑术" }, { name: "炼丹" }] }]);
    } finally {
      closeProject(project!);
    }
    const snapshots = readdirSync(dir).filter(
      (f) => f.startsWith(`data.db.v${PREV_VERSION}.`) && f.endsWith(".bak"),
    );
    expect(snapshots).toHaveLength(1);
  });

  it("未来版本库：开机直达拒绝打开（回待命）——版本与数据零触碰、无备份生成", () => {
    const dir = temp.make("ai-editor-test-");
    const future = SCHEMA_VERSION + 1;
    seedLegacyProject(dir, future);

    expect(detectProject(dir)).toBeNull();

    const db = openDatabase(join(dir, "data.db"));
    try {
      expect(getUserVersion(db)).toBe(future);
      const count = db.prepare("SELECT COUNT(*) AS n FROM entities").get() as { n: number };
      expect(count.n).toBe(1);
    } finally {
      closeDatabase(db);
    }
    expect(readdirSync(dir).some((f) => f.endsWith(".bak"))).toBe(false);
  });

  it("无迁移路径的旧库（user_version=0）：开机直达走删库重建兜底——备份 + 版本对齐 + 数据清空", () => {
    const dir = temp.make("ai-editor-test-");
    seedLegacyProject(dir, 0);

    const project = detectProject(dir);
    try {
      expect(project).not.toBeNull();
      expect(getUserVersion(project!.db)).toBe(SCHEMA_VERSION);
      const count = project!.db.prepare("SELECT COUNT(*) AS n FROM entities").get() as { n: number };
      expect(count.n).toBe(0);
    } finally {
      closeProject(project!);
    }
    const files = readdirSync(dir);
    expect(files).toContain("data.db.v0.bak");
    expect(files).toContain("outline.json.v0.bak");
  });
});

function seedBookWithoutDb(dir: string): void {
  mkdirSync(dir, { recursive: true });
  const config: ProjectFileConfig = {
    id: "proj-nodb",
    name: "无库书",
    language: "zh",
    schema_version: SCHEMA_VERSION,
    current_position: null,
    created_at: T0,
    updated_at: T0,
  };
  writeProjectFile(dir, config);
  writeOutlineFile(dir, {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: [{ id: "vol-1", type: "volume", title: "第一卷", updated_at: T0, children: [] }],
  });
}

describe("全新空库（缺 data.db 的书）", () => {
  it("开机直达缺 data.db 的书：就地建库写版本号——大纲不被重置、无 .bak 产物", () => {
    const dir = temp.make("ai-editor-test-");
    seedBookWithoutDb(dir);
    const outlineRawBefore = readFileSync(join(dir, "outline.json"), "utf8");

    const project = detectProject(dir);
    try {
      expect(project).not.toBeNull();
      expect(getUserVersion(project!.db)).toBe(SCHEMA_VERSION);
      expect(readFileSync(join(dir, "outline.json"), "utf8")).toBe(outlineRawBefore);
      expect(readdirSync(dir).filter((f) => f.endsWith(".bak"))).toEqual([]);
    } finally {
      closeProject(project!);
    }
  });
});
