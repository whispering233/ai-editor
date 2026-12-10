// 四条整本导出端点（md zip / TXT / DOCX / EPUB）测试：**共用一套 fixture**（同一批大纲树、同一
// `openProject`、同一解压取值），各端点契约按 `describe` 分组。断言真实解压后的条目与文本（不 mock zip
// 管道）；编号 / 命名 / 排版一律走 shared 纯函数实现。契约：`docs/api/10-api-project.md`。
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
/** 带毫秒的 updated_at：断言 dcterms:modified / core.xml 被截到秒 */
const T0_MS = "2026-08-01T10:00:00.123Z";

const cycle = projectCycle();
sandboxHome();
/** 只挂被导出的路由组（errorHandler + 来源校验由 `createTestApp` 装配） */
const app = createTestApp({ path: "/api/v1/project", routes: projectRoutes });

/** 卷「风起」= 章 ch-1（有正文）/ ch-2（软删）/ ch-3（空章）；卷「云涌」= 无可见章；root 直挂 ch-4 */
function makeExportOutline(): OutlineFileTree {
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
          { id: "ch-3", type: "chapter", title: "空白", updated_at: T0, children: [] },
        ],
      },
      { id: "vol-2", type: "volume", title: "云涌", updated_at: T0, children: [] },
      { id: "ch-4", type: "chapter", title: "直挂", updated_at: T0, children: [] },
    ],
  };
}

/** 存量「直挂 root 的章在卷前」：根章 ch-0 → 卷「风起」（ch-1）→ 无可见章卷「云涌」→ 根章 ch-9 */
function makeRootFirstOutline(): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: [
      { id: "ch-0", type: "chapter", title: "开篇", updated_at: T0, children: [] },
      {
        id: "vol-1",
        type: "volume",
        title: "风起",
        updated_at: T0,
        children: [{ id: "ch-1", type: "chapter", title: "初见", updated_at: T0, children: [] }],
      },
      { id: "vol-2", type: "volume", title: "云涌", updated_at: T0, children: [] },
      { id: "ch-9", type: "chapter", title: "收尾", updated_at: T0, children: [] },
    ],
  };
}

/** 全部章软删的大纲（卷下唯一章 deleted） */
function makeAllDeletedOutline(): OutlineFileTree {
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
          { id: "ch-1", type: "chapter", title: "已删章", updated_at: T0, deleted: true, deleted_at: T0 },
        ],
      },
    ],
  };
}

/** 卷「风起」= ch-1（有正文）/ ch-2（软删）；卷「云涌」= 无可见章；root 直挂 ch-3（DOCX / EPUB 用） */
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
 * 阅读序用例（TXT，书名「测试书」）：root 直挂章 ch-r（**树序在卷前** = 第1章）→ 卷「风起」
 * （ch-1 有正文 / ch-del 软删）→ 卷「云涌」（**无可见章**，软删章也未进编号）→ 卷「落日」
 * （ch-3 无 document 行 = **空章**）。
 */
function makeTxtOutline(): OutlineFileTree {
  return {
    id: "root",
    type: "root",
    schema_version: SCHEMA_VERSION,
    children: [
      { id: "ch-r", type: "chapter", title: "直挂章", updated_at: T0, children: [] },
      {
        id: "vol-1",
        type: "volume",
        title: "风起",
        updated_at: T0,
        children: [
          { id: "ch-1", type: "chapter", title: "初见", updated_at: T0, children: [] },
          { id: "ch-del", type: "chapter", title: "已删章", updated_at: T0, deleted: true, deleted_at: T0 },
        ],
      },
      {
        id: "vol-2",
        type: "volume",
        title: "云涌",
        updated_at: T0,
        children: [
          { id: "ch-d2", type: "chapter", title: "软删章二", updated_at: T0, deleted: true, deleted_at: T0 },
        ],
      },
      {
        id: "vol-3",
        type: "volume",
        title: "落日",
        updated_at: T0,
        children: [{ id: "ch-3", type: "chapter", title: "末章", updated_at: T0, children: [] }],
      },
    ],
  };
}

/**
 * 建一本书（`createTestBook` 写三文件 + 空库）并打开：书名 / id / updated_at 写进 project.json
 * （导出文件名、OPF urn 标识与 core.xml 元数据都取它）。`docs` = `[chapterId, contentText]`
 * （正文行经 db 包 upsertDocument，投影随行写入——导出不读块 JSON）。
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

/** zip 条目 / 响应体 → UTF-8 文本（字节返回的条目要断言文本时用） */
const textOf = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

/** 打开带正文的整本 TXT 用例项目 */
function openTxtProject(): void {
  openProject(
    makeTxtOutline(),
    [
      ["ch-r", "直挂正文"],
      ["ch-1", "初见第一段\n\n初见第二段"],
      ["ch-del", "软删章正文（不得导出）"],
      ["ch-d2", "软删章二正文（不得导出）"],
    ],
    { name: "测试书" },
  );
}

describe("GET /project/export-novel（小说文档 zip）", () => {
  it("卷/章齐备：条目名 = 卷目录树 + 章号跨卷连续；正文取 content_text 投影、空章只有标题行", async () => {
    openProject(makeExportOutline(), [
      ["ch-1", "初见正文"],
      ["ch-2", "软删章正文（不得进包）"],
      ["ch-4", "直挂正文"],
    ]);

    const res = await app.request("/api/v1/project/export-novel", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    const disposition = res.headers.get("content-disposition") ?? "";
    expect(disposition).toContain("attachment");
    expect(decodeURIComponent(disposition)).toContain("测试书-小说文档.zip");

    const unzipped = unzipSync(new Uint8Array(await res.arrayBuffer()));
    // 条目名与顺序 = 大纲树序：卷内章按章序落在卷位置，无可见章卷的空目录条目与直挂 root 章按树位置
    expect(Object.keys(unzipped)).toEqual([
      "测试书/第1卷 风起/第1章 初见.md",
      "测试书/第1卷 风起/第2章 空白.md",
      "测试书/第2卷 云涌/",
      "测试书/第3章 直挂.md",
    ]);
    // 软删章不进包（编号侧已过滤，且其正文行在库内 → 证明过滤发生在条目侧）
    expect(Object.keys(unzipped).some((key) => key.includes("已删章"))).toBe(false);

    // 章文件内容：标题行 + 空行 + 投影；章名/编号由 shared 组装
    expect(textOf(unzipped["测试书/第1卷 风起/第1章 初见.md"])).toBe("# 第1章 初见\n\n初见正文");
    // 空章（无 document 行）→ 只有标题行，无尾随换行
    expect(textOf(unzipped["测试书/第1卷 风起/第2章 空白.md"])).toBe("# 第2章 空白");
    // 无可见章的卷 → 显式空目录条目（内容为空字节）
    expect(unzipped["测试书/第2卷 云涌/"].length).toBe(0);
    // 存量直挂 root 的章：不落任何卷目录、章号照常连续
    expect(textOf(unzipped["测试书/第3章 直挂.md"])).toBe("# 第3章 直挂\n\n直挂正文");
  });

  it("直挂 root 章在卷前：条目顺序按树位置交错（章号与条目顺序一致）", async () => {
    openProject(makeRootFirstOutline(), [
      ["ch-0", "开篇正文"],
      ["ch-1", "初见正文"],
      ["ch-9", "收尾正文"],
    ]);

    const res = await app.request("/api/v1/project/export-novel", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const unzipped = unzipSync(new Uint8Array(await res.arrayBuffer()));
    expect(Object.keys(unzipped)).toEqual([
      "测试书/第1章 开篇.md",
      "测试书/第1卷 风起/第2章 初见.md",
      "测试书/第2卷 云涌/",
      "测试书/第3章 收尾.md",
    ]);
    // 根章仍是普通章文件（标题行 + 空行 + 投影），只是位置回到树序
    expect(textOf(unzipped["测试书/第1章 开篇.md"])).toBe("# 第1章 开篇\n\n开篇正文");
    expect(textOf(unzipped["测试书/第3章 收尾.md"])).toBe("# 第3章 收尾\n\n收尾正文");
    expect(unzipped["测试书/第2卷 云涌/"].length).toBe(0);
  });

  it("全部章软删（无可见章）→ 400 VALIDATION_ERROR，不产空包", async () => {
    openProject(makeAllDeletedOutline(), [["ch-1", "软删正文"]]);

    const res = await app.request("/api/v1/project/export-novel", { headers: HOST_HEADERS });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "VALIDATION_ERROR", message: "本书还没有章节" },
    });
    expect(res.headers.get("content-type")).not.toBe("application/zip");
  });

  it("未打开项目 → 409 NO_PROJECT_OPEN", async () => {
    const res = await app.request("/api/v1/project/export-novel", { headers: HOST_HEADERS });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("NO_PROJECT_OPEN");
  });

  it("章区间：只导出区间内章（编号仍是全书章号）；区间内无章的卷不出现", async () => {
    openProject(makeExportOutline(), [
      ["ch-1", "初见正文"],
      ["ch-3", "第三章正文"],
    ]);

    // ch-3 是全书第 2 个可见章（ch-2 软删）——编号不重编
    const res = await app.request("/api/v1/project/export-novel?from_chapter_id=ch-3&to_chapter_id=ch-4", {
      headers: HOST_HEADERS,
    });
    expect(res.status).toBe(200);
    const unzipped = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const names = Object.keys(unzipped);
    expect(names.some((name) => name.includes("第2章 空白"))).toBe(true);
    expect(names.some((name) => name.includes("第3章 直挂"))).toBe(true);
    expect(names.some((name) => name.includes("第1章"))).toBe(false); // 区间外的章不来
    // 直挂 root 的章不进卷目录（与全书模式同一条）
    expect(names.some((name) => name === "测试书/第3章 直挂.md")).toBe(true);
  });

  it("章区间非法：id 不可见 / 倒序 / 空区间 → 400 VALIDATION_ERROR（文案区分）", async () => {
    openProject(makeExportOutline(), [["ch-1", "正文"]]);

    const cases: { query: string; expectText: RegExp }[] = [
      { query: "from_chapter_id=ch-2", expectText: /不存在或不可见/ }, // 软删章
      { query: "from_chapter_id=vol-1", expectText: /不存在或不可见/ }, // 卷 id
      { query: "from_chapter_id=ch-4&to_chapter_id=ch-1", expectText: /终点早于起点/ },
    ];
    for (const { query, expectText } of cases) {
      const res = await app.request(`/api/v1/project/export-novel?${query}`, { headers: HOST_HEADERS });
      expect(res.status, query).toBe(400);
      const body = (await res.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(body.error.message).toMatch(expectText);
    }
  });
});

describe("GET /project/export-novel-txt（整本纯文本）", () => {
  it("默认 preserve：text/plain; charset=utf-8、CRLF、无 BOM、末尾一个换行；阅读序 + 跳过无章卷 + 空章留标题", async () => {
    openTxtProject();
    const res = await app.request("/api/v1/project/export-novel-txt", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    const disposition = res.headers.get("content-disposition") ?? "";
    expect(disposition).toContain('filename="book.txt"');
    expect(disposition).toContain(encodeURIComponent("测试书.txt"));

    const bytes = new Uint8Array(await res.arrayBuffer());
    // UTF-8 无 BOM（首字节就是「第」）
    expect(Array.from(bytes.slice(0, 3))).not.toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder().decode(bytes);
    expect(text).toBe(
      [
        "第1章 直挂章",
        "",
        "直挂正文",
        "",
        "第1卷 风起",
        "",
        "第2章 初见",
        "",
        "初见第一段",
        "",
        "初见第二段",
        "",
        "第3卷 落日",
        "",
        "第3章 末章",
      ].join("\r\n") + "\r\n",
    );
    // 无可见章的卷（云涌）不输出卷标题；软删章不进文件
    expect(text).not.toContain("云涌");
    expect(text).not.toContain("已删章");
    expect(text.replace(/\r\n/g, "").includes("\n")).toBe(false);
    expect(text.endsWith("\r\n\r\n")).toBe(false);
  });

  it("layout=webnovel：段首两个全角空格、连续段落不空行；文件名加 -网文；标题不缩进", async () => {
    openTxtProject();
    const res = await app.request("/api/v1/project/export-novel-txt?layout=webnovel", {
      headers: HOST_HEADERS,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    const disposition = res.headers.get("content-disposition") ?? "";
    expect(disposition).toContain(encodeURIComponent("测试书-网文.txt"));
    expect(await res.text()).toBe(
      [
        "第1章 直挂章",
        "",
        "　　直挂正文",
        "",
        "第1卷 风起",
        "",
        "第2章 初见",
        "",
        "　　初见第一段",
        "　　初见第二段",
        "",
        "第3卷 落日",
        "",
        "第3章 末章",
      ].join("\r\n") + "\r\n",
    );
  });

  it("卷 / 章标题用原始名（`:` / `/` 不 sanitize）", async () => {
    openProject(
      {
        id: "root",
        type: "root",
        schema_version: SCHEMA_VERSION,
        children: [
          {
            id: "vol-1",
            type: "volume",
            title: "上/下:序",
            updated_at: T0,
            children: [{ id: "ch-1", type: "chapter", title: "起点/上:1", updated_at: T0, children: [] }],
          },
        ],
      },
      [["ch-1", "正文"]],
      { name: "原始名" },
    );
    const res = await app.request("/api/v1/project/export-novel-txt", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("第1卷 上/下:序\r\n");
    expect(text).toContain("第1章 起点/上:1\r\n");
  });

  it("非法 layout → 400 VALIDATION_ERROR", async () => {
    openTxtProject();
    const res = await app.request("/api/v1/project/export-novel-txt?layout=gbk", {
      headers: HOST_HEADERS,
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("无可见章（全部软删）→ 400 VALIDATION_ERROR，不产空文件", async () => {
    openProject(makeAllDeletedOutline());
    const res = await app.request("/api/v1/project/export-novel-txt", { headers: HOST_HEADERS });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "VALIDATION_ERROR", message: "本书还没有章节" },
    });
  });

  it("练习工作区 → 400 KIND_MISMATCH（客户端据此在书架弹窗隐藏该选项）", async () => {
    openProject(makeTxtOutline(), [], { name: "仿写练习", kind: "practice" });
    const res = await app.request("/api/v1/project/export-novel-txt", { headers: HOST_HEADERS });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      success: false,
      error: { code: "KIND_MISMATCH", message: "该端点仅适用于小说工作区" },
    });
  });

  it("未打开项目 → 409 NO_PROJECT_OPEN", async () => {
    const res = await app.request("/api/v1/project/export-novel-txt", {
      headers: HOST_HEADERS,
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("NO_PROJECT_OPEN");
  });
});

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

describe("GET /project/export-novel-epub", () => {
  it("200 + application/epub+zip；mimetype 是第一条且 stored", async () => {
    openProject(makeOutline(), [["ch-1", "第一段\n\n第二段"]], { updatedAt: T0_MS });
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
    openProject(makeOutline(), [["ch-1", "正文"]], { updatedAt: T0_MS });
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
    openProject(makeOutline(), [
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
    openProject(makeEmptyOutline());
    const res = await app.request("/api/v1/project/export-novel-epub", { headers: HOST_HEADERS });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("练习工作区 → 400 KIND_MISMATCH", async () => {
    openProject(makeOutline(), [["ch-1", "正文"]], { kind: "practice" });
    const res = await app.request("/api/v1/project/export-novel-epub", { headers: HOST_HEADERS });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("KIND_MISMATCH");
  });

  it("未打开项目 → 409 NO_PROJECT_OPEN", async () => {
    const res = await app.request("/api/v1/project/export-novel-epub", { headers: HOST_HEADERS });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("NO_PROJECT_OPEN");
  });

  it("只读：导出前后 project.json / outline.json 逐字节不变", async () => {
    const { dir } = openProject(makeOutline(), [["ch-1", "正文"]]);
    const projectBefore = readFileSync(join(dir, "project.json"));
    const outlineBefore = readFileSync(join(dir, "outline.json"));
    const res = await app.request("/api/v1/project/export-novel-epub", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(readFileSync(join(dir, "project.json")).equals(projectBefore)).toBe(true);
    expect(readFileSync(join(dir, "outline.json")).equals(outlineBefore)).toBe(true);
  });
});
