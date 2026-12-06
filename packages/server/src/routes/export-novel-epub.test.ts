// GET /api/v1/project/export-novel-epub 测试：EPUB 3 包（mimetype stored + container + OPF + nav + 章 XHTML）。
// 覆盖：① 200 与响应头；② zip 首条 = mimetype 且 stored（local header 压缩方法 = 0）；③ OPF 元数据
// （秒级 dcterms:modified / urn 标识 / 不写 dc:creator）；④ 卷 / 空卷 / 直挂章在 nav 的表达；
// ⑤ 没章节 / 练习工作区 / 未打开项目的错误面；⑥ 只读（导出前后项目文件逐字节不变）。
// 断言真实解压后的条目与文本（不 mock zip 管道）；编号 / 命名走 shared 纯函数实现。
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { unzipSync } from "fflate";
import type { OutlineFileTree, ProjectFileConfig, WorkspaceKind } from "@whispering233/ai-editor-shared";
import {
  closeDatabase,
  openDatabase,
  SCHEMA_VERSION,
  setUserVersion,
  upsertDocument,
  writeOutlineFile,
  writeProjectFile,
} from "@whispering233/ai-editor-db";
import { errorHandler } from "../middleware/error.js";
import { closeProject, getCurrentProject, setCurrentProject } from "../project-context.js";
import { originCheckMiddleware } from "../origin-check.js";
import { projectRoutes } from "./project.js";
import { setProjectRoot } from "../workspace.js";

const HOST_HEADERS = { host: "127.0.0.1:3456" };
const T0 = "2026-08-01T10:00:00Z";
/** 带毫秒的 updated_at：断言 dcterms:modified 被截到秒 */
const T0_MS = "2026-08-01T10:00:00.123Z";

let tmpRoot: string;
const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = mkdtempSync(join(tmpRoot, "epub-"));
  tmpDirs.push(dir);
  return dir;
}

function buildApp(): Hono {
  const app = new Hono();
  app.onError(errorHandler());
  app.use("*", originCheckMiddleware());
  app.route("/api/v1/project", projectRoutes);
  return app;
}

function makeConfig(id: string, name: string, overrides: Partial<ProjectFileConfig> = {}): ProjectFileConfig {
  return {
    id,
    name,
    language: "zh",
    schema_version: SCHEMA_VERSION,
    current_position: null,
    created_at: T0,
    updated_at: T0,
    ...overrides,
  };
}

/** 卷「风起」= ch-1（有正文）/ ch-2（软删）；卷「云涌」= 无可见章；root 直挂 ch-3 */
function makeOutline(): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: [
      {
        id: "vol-1",
        type: "volume",
        title: "风起",
        updated_at: T0,
        children: [
          { id: "ch-1", type: "chapter", title: "初见", updated_at: T0, children: [] },
          { id: "ch-2", type: "chapter", title: "已删章", updated_at: T0, deleted: true, deleted_at: T0 },
        ],
      },
      { id: "vol-2", type: "volume", title: "云涌", updated_at: T0, children: [] },
      { id: "ch-3", type: "chapter", title: "直挂", updated_at: T0, children: [] },
    ],
  };
}

function makeEmptyOutline(): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: [{ id: "vol-1", type: "volume", title: "空卷", updated_at: T0, children: [] }],
  };
}

async function openProject(
  dir: string,
  outline: OutlineFileTree,
  docs: [string, string][] = [],
  options: { name?: string; kind?: WorkspaceKind; updatedAt?: string } = {},
): Promise<Hono> {
  mkdirSync(dir, { recursive: true });
  writeProjectFile(
    dir,
    makeConfig("proj-novel", options.name ?? "测试书", {
      kind: options.kind,
      updated_at: options.updatedAt ?? T0,
    }),
  );
  writeOutlineFile(dir, outline);
  const db = openDatabase(join(dir, "data.db"));
  try {
    setUserVersion(db, SCHEMA_VERSION);
    for (const [chapterId, contentText] of docs) {
      upsertDocument(db, {
        ownerKind: "chapter",
        ownerId: chapterId,
        content: JSON.stringify([{ id: "blk-1", type: "paragraph", content: contentText }]),
        contentText,
        now: T0,
      });
    }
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

const textOf = (entry: Uint8Array): string => new TextDecoder().decode(entry);

beforeEach(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), "ai-editor-export-epub-"));
  setCurrentProject(null);
  setProjectRoot(null);
});

afterEach(() => {
  const current = getCurrentProject();
  if (current !== null) {
    closeProject(current);
    setCurrentProject(null);
  }
  setProjectRoot(null);
  for (const dir of tmpDirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("GET /project/export-novel-epub", () => {
  it("200 + application/epub+zip；mimetype 是第一条且 stored", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir, makeOutline(), [["ch-1", "第一段\n\n第二段"]], { updatedAt: T0_MS });
    const res = await app.request("/api/v1/project/export-novel-epub", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/epub+zip");
    expect(res.headers.get("content-disposition")).toContain(`filename*=UTF-8''`);

    const bytes = new Uint8Array(await res.arrayBuffer());
    // local file header：offset 30 起是条目名；offset 8 是压缩方法（0 = stored）
    expect(new TextDecoder().decode(bytes.slice(30, 38))).toBe("mimetype");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint16(8, true)).toBe(0);

    const unzipped = unzipSync(bytes);
    expect(Object.keys(unzipped)[0]).toBe("mimetype");
    expect(textOf(unzipped.mimetype)).toBe("application/epub+zip");
    expect(textOf(unzipped["META-INF/container.xml"])).toContain(`full-path="OEBPS/content.opf"`);
  });

  it("OPF：秒级 dcterms:modified / urn 标识 / 不写 dc:creator；manifest 与 spine 对齐", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir, makeOutline(), [["ch-1", "正文"]], { updatedAt: T0_MS });
    const res = await app.request("/api/v1/project/export-novel-epub", { headers: HOST_HEADERS });
    const unzipped = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const opf = textOf(unzipped["OEBPS/content.opf"]);
    expect(opf).toContain(`<meta property="dcterms:modified">2026-08-01T10:00:00Z</meta>`);
    expect(opf).not.toContain(".123Z");
    expect(opf).toContain(`<dc:identifier id="bookid">urn:ai-editor:proj-novel</dc:identifier>`);
    expect(opf).not.toContain("dc:creator");
    // 可见章 = ch-1（第1章）+ root 直挂 ch-3（第2章）
    expect(opf).toContain(`<item id="chapter-001" href="text/chapter-001.xhtml"`);
    expect(opf).toContain(`<item id="chapter-002" href="text/chapter-002.xhtml"`);
    expect(opf).toContain(`<itemref idref="chapter-001"/>`);
    expect(opf).toContain(`<itemref idref="chapter-002"/>`);
    expect(opf.slice(opf.indexOf("<spine>"))).not.toContain("nav");
  });

  it("nav：卷 → 章两级 / 空卷只留卷名 / 直挂章在顶层；章文件按阅读序", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir, makeOutline(), [
      ["ch-1", "第一段\n\n第二段"],
      ["ch-3", "直挂正文"],
    ]);
    const res = await app.request("/api/v1/project/export-novel-epub", { headers: HOST_HEADERS });
    const unzipped = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const nav = textOf(unzipped["OEBPS/nav.xhtml"]);
    expect(nav).toContain(`<li><span>第1卷 风起</span><ol>`);
    expect(nav).toContain(`<a href="text/chapter-001.xhtml">第1章 初见</a>`);
    expect(nav).toContain(`<li><span>第2卷 云涌</span></li>`);
    expect(nav).toContain(`<li><a href="text/chapter-002.xhtml">第2章 直挂</a></li>`);
    // 软删章不产出文件、也不进 nav
    expect(Object.keys(unzipped)).not.toContain("OEBPS/text/chapter-003.xhtml");
    expect(nav).not.toContain("已删章");
    // 空章 / 有正文章都产出 XHTML
    const chapter = textOf(unzipped["OEBPS/text/chapter-001.xhtml"]);
    expect(chapter).toContain(`<h1>第1章 初见</h1>`);
    expect(chapter).toContain(`<p>第一段</p><p>第二段</p>`);
  });

  it("无可见章 → 400 VALIDATION_ERROR（不产空包）", async () => {
    const app = await openProject(makeTmpDir(), makeEmptyOutline());
    const res = await app.request("/api/v1/project/export-novel-epub", { headers: HOST_HEADERS });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("练习工作区 → 400 KIND_MISMATCH", async () => {
    const app = await openProject(makeTmpDir(), makeOutline(), [["ch-1", "正文"]], { kind: "practice" });
    const res = await app.request("/api/v1/project/export-novel-epub", { headers: HOST_HEADERS });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("KIND_MISMATCH");
  });

  it("未打开项目 → 409 NO_PROJECT_OPEN", async () => {
    const res = await buildApp().request("/api/v1/project/export-novel-epub", { headers: HOST_HEADERS });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("NO_PROJECT_OPEN");
  });

  it("只读：导出前后 project.json / outline.json 逐字节不变", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir, makeOutline(), [["ch-1", "正文"]]);
    const projectBefore = readFileSync(join(dir, "project.json"));
    const outlineBefore = readFileSync(join(dir, "outline.json"));
    const res = await app.request("/api/v1/project/export-novel-epub", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(readFileSync(join(dir, "project.json")).equals(projectBefore)).toBe(true);
    expect(readFileSync(join(dir, "outline.json")).equals(outlineBefore)).toBe(true);
  });
});
