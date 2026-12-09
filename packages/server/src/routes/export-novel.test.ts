// GET /api/v1/project/export-novel 测试（卡 E3）：小说文档 zip（卷/章目录树 + 章正文投影）。
// 覆盖：① 卷/章齐备（含无可见章的卷 / 软删章 / 存量直挂 root 的章 / 空章）→ 解压条目名与 md 内容；
// ② 直挂 root 章在卷前 → 解压条目名的树序阅读序；③ 全部章软删 → 400 VALIDATION_ERROR（不产空包）；
// ④ 未打开项目 → 409 NO_PROJECT_OPEN。
// 断言的是**真实解压后的条目与文本**（不 mock zip 管道），编号/命名走 shared 纯函数实现。
import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import type { OutlineFileTree } from "@whispering233/ai-editor-shared";
import { readProjectFile, SCHEMA_VERSION, upsertDocument, writeProjectFile } from "@whispering233/ai-editor-db";
import {
  createTestApp,
  createTestBook,
  HOST_HEADERS,
  projectCycle,
  sandboxHome,
} from "../test-support/index.js";
import { projectRoutes } from "./project.js";

const T0 = "2026-08-01T10:00:00Z"; // 固定时刻（project.json 的 created_at / updated_at 基准）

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

/**
 * 建一本书（`createTestBook` 写三文件 + 空库）并打开：书名写进 project.json（导出文件名取它）。
 * `docs` = `[chapterId, contentText]`（正文行经 db 包 upsertDocument，投影随行写入——导出不读块 JSON）。
 */
function openProject(outline: OutlineFileTree, docs: [string, string][] = [], name = "测试书"): void {
  const book = createTestBook({ outline });
  writeProjectFile(book.root, { ...readProjectFile(book.root)!, name });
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
}

/** 解压条目名 → UTF-8 文本（zip 条目内容以字节返回，断言文本用） */
function textOf(unzipped: Record<string, Uint8Array>, key: string): string {
  return new TextDecoder().decode(unzipped[key]);
}

describe("GET /project/export-novel（小说文档 zip）", () => {
  it("卷/章齐备：条目名 = 卷目录树 + 章号跨卷连续；正文取 content_text 投影、空章只有标题行", async () => {
    openProject(
      makeExportOutline(),
      [
        ["ch-1", "初见正文"],
        ["ch-2", "软删章正文（不得进包）"],
        ["ch-4", "直挂正文"],
      ],
    );

    const res = await app.request("/api/v1/project/export-novel", { headers: HOST_HEADERS });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    const disposition = res.headers.get("content-disposition") ?? "";
    expect(disposition).toContain("attachment");
    expect(disposition).toContain("filename*=UTF-8''");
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
    expect(textOf(unzipped, "测试书/第1卷 风起/第1章 初见.md")).toBe("# 第1章 初见\n\n初见正文");
    // 空章（无 document 行）→ 只有标题行，无尾随换行
    expect(textOf(unzipped, "测试书/第1卷 风起/第2章 空白.md")).toBe("# 第2章 空白");
    // 无可见章的卷 → 显式空目录条目（内容为空字节）
    expect(unzipped["测试书/第2卷 云涌/"].length).toBe(0);
    // 存量直挂 root 的章：不落任何卷目录、章号照常连续
    expect(textOf(unzipped, "测试书/第3章 直挂.md")).toBe("# 第3章 直挂\n\n直挂正文");
  });

  it("直挂 root 章在卷前：条目顺序按树位置交错（章号与条目顺序一致）", async () => {
    openProject(
      makeRootFirstOutline(),
      [
        ["ch-0", "开篇正文"],
        ["ch-1", "初见正文"],
        ["ch-9", "收尾正文"],
      ],
    );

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
    expect(textOf(unzipped, "测试书/第1章 开篇.md")).toBe("# 第1章 开篇\n\n开篇正文");
    expect(textOf(unzipped, "测试书/第3章 收尾.md")).toBe("# 第3章 收尾\n\n收尾正文");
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
