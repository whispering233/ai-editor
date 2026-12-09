// GET /api/v1/project/export-novel-docx 测试：最小 OOXML 包（条目顺序 / 正文 / 分页 / 元数据 / 只读）。
// 覆盖：① 200 + MIME + 文件名；② 解压条目与 Content Types；③ 卷 / 空卷 / 直挂章 / 分页；
// ④ 秒级 updated_at；⑤ 错误面（无可见章 / 练习工作区 / 未打开项目）；⑥ 只读（项目三文件不变）。
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import {
  DOCX_MIME_TYPE,
  novelDocxFileName,
  type OutlineFileTree,
  type WorkspaceKind,
} from "@whispering233/ai-editor-shared";
import { readProjectFile, SCHEMA_VERSION, upsertDocument, writeProjectFile } from "@whispering233/ai-editor-db";
import { closeProject, getCurrentProject, setCurrentProject } from "../project-context.js";
import {
  createTestApp,
  createTestBook,
  HOST_HEADERS,
  projectCycle,
  sandboxHome,
} from "../test-support/index.js";
import { projectRoutes } from "./project.js";

const T0 = "2026-08-01T10:00:00Z"; // 固定时刻（project.json 的 created_at / updated_at 基准）
const T0_MS = "2026-08-01T10:00:00.123Z";

const cycle = projectCycle();
sandboxHome();
/** 只挂被导出的路由组（errorHandler + 来源校验由 `createTestApp` 装配） */
const app = createTestApp({ path: "/api/v1/project", routes: projectRoutes });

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

/**
 * 建一本书（`createTestBook` 写三文件 + 空库）并打开：书名 / id / updated_at 写进 project.json
 * （文件名与 core.xml 元数据都取它）。`docs` = `[chapterId, contentText]`（正文行经 db 包 upsertDocument）。
 */
function openProject(
  outline: OutlineFileTree,
  docs: [string, string][] = [],
  options: { name?: string; kind?: WorkspaceKind; updatedAt?: string } = {},
): { dir: string } {
  const prev = getCurrentProject();
  if (prev !== null) closeProject(prev); // 同一用例内换书（错误面用例）：先关旧连接，Windows 上目录才删得掉
  const book = createTestBook({ kind: options.kind, outline });
  writeProjectFile(book.root, {
    ...readProjectFile(book.root)!,
    id: "proj-novel",
    name: options.name ?? "测试书",
    updated_at: options.updatedAt ?? T0,
  });
  const project = cycle.open(book);
  for (const [chapterId, contentText] of docs) {
    upsertDocument(project.db, {
      ownerKind: "chapter",
      ownerId: chapterId,
      content: JSON.stringify([{ id: "blk-1", type: "paragraph", content: contentText }]),
      contentText,
      now: T0,
    });
  }
  return { dir: book.root };
}

const textOf = (entry: Uint8Array): string => new TextDecoder().decode(entry);

describe("GET /project/export-novel-docx", () => {
  it("200 + Word MIME + .docx 文件名；条目顺序固定且 Content Types 第一项", async () => {
    openProject(makeOutline(), [["ch-1", "第一段\n\n第二段"]], {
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
    openProject(makeOutline(), [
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
    openProject(makeOutline(), [["ch-1", "正文"], ["ch-3", "直挂"]]);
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
    openProject(makeOutline(), [["ch-1", "正文"]], {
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
    openProject(makeEmptyOutline());
    const emptyRes = await app.request("/api/v1/project/export-novel-docx", { headers: HOST_HEADERS });
    expect(emptyRes.status).toBe(400);
    expect((await emptyRes.json()).error.code).toBe("VALIDATION_ERROR");

    openProject(makeOutline(), [["ch-1", "正文"]], {
      kind: "practice",
    });
    const practiceRes = await app.request("/api/v1/project/export-novel-docx", { headers: HOST_HEADERS });
    expect(practiceRes.status).toBe(400);
    expect((await practiceRes.json()).error.code).toBe("KIND_MISMATCH");

    const current = getCurrentProject();
    if (current !== null) closeProject(current);
    setCurrentProject(null);
    const noProject = await app.request("/api/v1/project/export-novel-docx", { headers: HOST_HEADERS });
    expect(noProject.status).toBe(409);
    expect((await noProject.json()).error.code).toBe("NO_PROJECT_OPEN");
  });

  it("只读：导出前后 project.json / outline.json / data.db 字节与 mtime 不变", async () => {
    const { dir } = openProject(makeOutline(), [["ch-1", "正文"]]);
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
