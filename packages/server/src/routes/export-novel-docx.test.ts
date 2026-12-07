// GET /api/v1/project/export-novel-docx 测试：最小 OOXML 包（条目顺序 / 正文 / 分页 / 元数据 / 只读）。
// 覆盖：① 200 + MIME + 文件名；② 解压条目与 Content Types；③ 卷 / 空卷 / 直挂章 / 分页；
// ④ 秒级 updated_at；⑤ 错误面（无可见章 / 练习工作区 / 未打开项目）；⑥ 只读（项目三文件不变）。
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { unzipSync } from "fflate";
import {
  DOCX_MIME_TYPE,
  novelDocxFileName,
  type OutlineFileTree,
  type ProjectFileConfig,
  type WorkspaceKind,
} from "@whispering233/ai-editor-shared";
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
const T0_MS = "2026-08-01T10:00:00.123Z";

let tmpRoot: string;
const tmpDirs: string[] = [];

function makeTmpDir(): string {
  const dir = mkdtempSync(join(tmpRoot, "docx-"));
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
  tmpRoot = mkdtempSync(join(tmpdir(), "ai-editor-export-docx-"));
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

describe("GET /project/export-novel-docx", () => {
  it("200 + Word MIME + .docx 文件名；条目顺序固定且 Content Types 第一项", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir, makeOutline(), [["ch-1", "第一段\n\n第二段"]], {
      updatedAt: T0_MS,
    });
    const res = await app.request("/api/v1/project/export-novel-docx", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe(DOCX_MIME_TYPE);
    expect(res.headers.get("content-disposition")).toContain(
      `filename*=UTF-8''${encodeURIComponent(novelDocxFileName("测试书"))}`,
    );

    const unzipped = unzipSync(new Uint8Array(await res.arrayBuffer()));
    expect(Object.keys(unzipped)[0]).toBe("[Content_Types].xml");
    expect(Object.keys(unzipped)).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "docProps/core.xml",
      "docProps/app.xml",
      "word/document.xml",
      "word/styles.xml",
      "word/footer1.xml",
      "word/_rels/document.xml.rels",
    ]);
    expect(textOf(unzipped["[Content_Types].xml"])).toContain(DOCX_MIME_TYPE.replace(/\.document$/, ".document.main+xml"));
    expect(textOf(unzipped["word/footer1.xml"])).toContain(" PAGE ");
  });

  it("正文：卷标题 / 章标题 / 空卷 / 直挂章 / 正文分段；软删章不出现", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir, makeOutline(), [
      ["ch-1", "第一段\n\n第二段"],
      ["ch-3", "直挂正文"],
    ]);
    const res = await app.request("/api/v1/project/export-novel-docx", { headers: HOST_HEADERS });
    const unzipped = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const doc = textOf(unzipped["word/document.xml"]);
    expect(doc).toContain("第1卷 风起");
    expect(doc).toContain("第1章 初见");
    expect(doc).toContain("第2卷 云涌");
    expect(doc).toContain("第2章 直挂");
    expect(doc).toContain("第一段");
    expect(doc).toContain("第二段");
    expect(doc).toContain("直挂正文");
    expect(doc).not.toContain("已删章");
    // 空卷只有卷标题（第2卷与直挂章之间没有其它 Heading2 / 正文段落）
    const directParagraph = doc.lastIndexOf("<w:p><w:pPr>", doc.indexOf("第2章 直挂"));
    const emptyVolume = doc.slice(doc.indexOf("第2卷 云涌"), directParagraph);
    expect(emptyVolume).not.toContain("Heading2");
    expect(emptyVolume).not.toContain("BodyText");
  });

  it("分页规则：首块不分页 / 卷首章与卷标题同页 / 新卷与直挂章分页", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir, makeOutline(), [["ch-1", "正文"], ["ch-3", "直挂"]]);
    const res = await app.request("/api/v1/project/export-novel-docx", { headers: HOST_HEADERS });
    const doc = textOf(unzipSync(new Uint8Array(await res.arrayBuffer()))["word/document.xml"]);
    // 第1卷（首块）+ 第1章（firstOfVolume）+ 第2卷 + 直挂章 = 2 个分页
    expect(doc.match(/<w:pageBreakBefore\/>/g)).toHaveLength(2);
    expect(doc.slice(0, doc.indexOf("第1章 初见"))).not.toContain("pageBreakBefore");
    expect(doc.slice(doc.indexOf("第2卷 云涌"), doc.indexOf("第2章 直挂"))).toContain("pageBreakBefore");
    const directParagraph = doc.lastIndexOf("<w:p><w:pPr>", doc.indexOf("第2章 直挂"));
    expect(doc.slice(directParagraph, directParagraph + 160)).toContain("pageBreakBefore");
  });

  it("core：书名转义、updated_at 截到秒、不写 creator", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir, makeOutline(), [["ch-1", "正文"]], {
      name: "测试 & <书>",
      updatedAt: T0_MS,
    });
    const res = await app.request("/api/v1/project/export-novel-docx", { headers: HOST_HEADERS });
    const core = textOf(unzipSync(new Uint8Array(await res.arrayBuffer()))["docProps/core.xml"]);
    expect(core).toContain("<dc:title>测试 &amp; &lt;书&gt;</dc:title>");
    expect(core).toContain("2026-08-01T10:00:00Z");
    expect(core).not.toContain(".123Z");
    expect(core).not.toContain("dc:creator");
  });

  it("无可见章 → 400 VALIDATION_ERROR；练习工作区 → 400 KIND_MISMATCH；未打开 → 409", async () => {
    const empty = await openProject(makeTmpDir(), makeEmptyOutline());
    const emptyRes = await empty.request("/api/v1/project/export-novel-docx", { headers: HOST_HEADERS });
    expect(emptyRes.status).toBe(400);
    expect((await emptyRes.json()).error.code).toBe("VALIDATION_ERROR");

    const practice = await openProject(makeTmpDir(), makeOutline(), [["ch-1", "正文"]], {
      kind: "practice",
    });
    const practiceRes = await practice.request("/api/v1/project/export-novel-docx", { headers: HOST_HEADERS });
    expect(practiceRes.status).toBe(400);
    expect((await practiceRes.json()).error.code).toBe("KIND_MISMATCH");

    const current = getCurrentProject();
    if (current !== null) closeProject(current);
    setCurrentProject(null);
    const noProject = await buildApp().request("/api/v1/project/export-novel-docx", { headers: HOST_HEADERS });
    expect(noProject.status).toBe(409);
    expect((await noProject.json()).error.code).toBe("NO_PROJECT_OPEN");
  });

  it("只读：导出前后 project.json / outline.json / data.db 字节与 mtime 不变", async () => {
    const dir = makeTmpDir();
    const app = await openProject(dir, makeOutline(), [["ch-1", "正文"]]);
    const files = ["project.json", "outline.json", "data.db"];
    const before = files.map((name) => ({
      bytes: readFileSync(join(dir, name)),
      mtime: statSync(join(dir, name)).mtimeMs,
    }));
    const res = await app.request("/api/v1/project/export-novel-docx", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    files.forEach((name, index) => {
      expect(readFileSync(join(dir, name)).equals(before[index].bytes)).toBe(true);
      expect(statSync(join(dir, name)).mtimeMs).toBe(before[index].mtime);
    });
  });
});
