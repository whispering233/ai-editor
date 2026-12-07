// EPUB 3 条目组装单测：包结构 / 元数据 / 目录 / 章 XHTML / 转义与边界。
// 契约 = docs/design/100-epub-export.md（§8 的 shared 条目）。
import { describe, expect, it } from "vitest";
import type { DeductionTreeLike } from "./deduction.js";
import {
  buildChapterXhtml,
  buildEpubEntries,
  epubModifiedStamp,
  novelEpubFileName,
  EPUB_BOOK_CSS,
  EPUB_MEDIA_TYPE,
} from "./epub-export.js";
import { numberVisibleOutline } from "./outline-numbering.js";
import { escapeXml } from "./xml.js";

const OUTLINE: DeductionTreeLike = {
  children: [
    {
      id: "vol-1",
      type: "volume",
      title: " 山门 ",
      children: [
        { id: "ch-1", type: "chapter", title: "初入宗门" },
        { id: "ch-2", type: "chapter", title: "  " },
      ],
    },
    { id: "ch-3", type: "chapter", title: "直挂章" },
    { id: "vol-2", type: "volume", title: "空卷", children: [] },
  ],
};

const TEXTS = new Map<string, string>([
  ["ch-1", "第一段\n\n第二段"],
  ["ch-2", "<b>不该被解析</b> & 转义"],
  ["ch-3", "   "],
]);

function build(overrides: Partial<Parameters<typeof buildEpubEntries>[0]> = {}) {
  return buildEpubEntries({
    bookName: "测试 & <书>",
    projectId: "proj-abc",
    language: "zh",
    updatedAt: "2026-12-05T09:41:22.123Z",
    numbering: numberVisibleOutline(OUTLINE),
    outline: OUTLINE,
    chapterTexts: TEXTS,
    ...overrides,
  });
}

const content = (entries: ReturnType<typeof build>, path: string): string => {
  const entry = entries.find((candidate) => candidate.path === path);
  expect(entry, path).toBeDefined();
  return entry!.content;
};

describe("epubModifiedStamp（dcterms:modified 必须是秒级 UTC）", () => {
  it("截掉毫秒；已是秒级则原样", () => {
    expect(epubModifiedStamp("2026-12-05T09:41:22.123Z")).toBe("2026-12-05T09:41:22Z");
    expect(epubModifiedStamp("2026-12-05T09:41:22Z")).toBe("2026-12-05T09:41:22Z");
    expect(epubModifiedStamp("2026-12-05T09:41:22.123Z")).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  });

  it("坏值回落 epoch（不抛错）", () => {
    expect(epubModifiedStamp("not-a-date")).toBe("1970-01-01T00:00:00Z");
  });
});

describe("escapeXml", () => {
  it("实体转义 + 剔除 XML 1.0 非法控制字符", () => {
    expect(escapeXml(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&apos;");
    expect(escapeXml("A\u0000B\u0007C\u000bD")).toBe("ABCD");
  });
});

describe("novelEpubFileName", () => {
  it("书名 sanitize + .epub", () => {
    expect(novelEpubFileName("测试 & <书>")).toBe("测试 & 书.epub");
    expect(novelEpubFileName("a/b")).toBe("a b.epub");
    expect(novelEpubFileName("   ")).toBe("未命名.epub");
  });
});

describe("buildEpubEntries（包结构）", () => {
  it("mimetype 是第一条且 store=true；随后 container / opf / nav / css / 章", () => {
    const entries = build();
    expect(entries[0]).toEqual({ path: "mimetype", content: EPUB_MEDIA_TYPE, store: true });
    expect(entries.map((entry) => entry.path)).toEqual([
      "mimetype",
      "META-INF/container.xml",
      "OEBPS/content.opf",
      "OEBPS/nav.xhtml",
      "OEBPS/styles/book.css",
      "OEBPS/text/chapter-001.xhtml",
      "OEBPS/text/chapter-002.xhtml",
      "OEBPS/text/chapter-003.xhtml",
    ]);
    expect(entries.filter((entry) => entry.store === true)).toHaveLength(1);
    expect(content(entries, "OEBPS/styles/book.css")).toBe(EPUB_BOOK_CSS);
  });

  it("container.xml 带 OCF 命名空间并指向 OPF", () => {
    const xml = content(build(), "META-INF/container.xml");
    expect(xml).toContain(`xmlns="urn:oasis:names:tc:opendocument:xmlns:container"`);
    expect(xml).toContain(`full-path="OEBPS/content.opf"`);
    expect(xml).toContain(`media-type="application/oebps-package+xml"`);
  });
});

describe("content.opf", () => {
  it("命名空间 / 三项必填元数据 / dcterms:modified（秒级）/ 不写 dc:creator", () => {
    const opf = content(build(), "OEBPS/content.opf");
    expect(opf).toContain(`xmlns="http://www.idpf.org/2007/opf"`);
    expect(opf).toContain(`version="3.0"`);
    expect(opf).toContain(`unique-identifier="bookid"`);
    expect(opf).toContain(`<dc:title>测试 &amp; &lt;书&gt;</dc:title>`);
    expect(opf).toContain(`<dc:language>zh</dc:language>`);
    expect(opf).toContain(`<dc:identifier id="bookid">urn:ai-editor:proj-abc</dc:identifier>`);
    expect(opf).toContain(`<meta property="dcterms:modified">2026-12-05T09:41:22Z</meta>`);
    expect(opf).not.toContain("dc:creator");
    expect(opf).toContain(`xml:lang="zh"`);
  });

  it("manifest 与 spine 一一对应（3 章；nav 不进 spine）", () => {
    const opf = content(build(), "OEBPS/content.opf");
    expect(opf).toContain(`<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`);
    for (const index of [1, 2, 3]) {
      const id = `chapter-${String(index).padStart(3, "0")}`;
      expect(opf).toContain(`<item id="${id}" href="text/${id}.xhtml" media-type="application/xhtml+xml"/>`);
      expect(opf).toContain(`<itemref idref="${id}"/>`);
    }
    const spine = opf.slice(opf.indexOf("<spine>"));
    expect(spine).not.toContain("nav");
    expect(spine.indexOf("chapter-001")).toBeLessThan(spine.indexOf("chapter-002"));
    expect(spine.indexOf("chapter-002")).toBeLessThan(spine.indexOf("chapter-003"));
  });
});

describe("nav.xhtml", () => {
  it("两级 TOC：卷 → 章；直挂章在顶层；空卷只留卷名", () => {
    const nav = content(build(), "OEBPS/nav.xhtml");
    expect(nav).toContain(`xmlns:epub="http://www.idpf.org/2007/ops"`);
    expect(nav).toContain(`<nav epub:type="toc" id="toc">`);
    expect(nav).toContain(
      `<li><span>第1卷 山门</span><ol><li><a href="text/chapter-001.xhtml">第1章 初入宗门</a></li><li><a href="text/chapter-002.xhtml">第2章</a></li></ol></li>`,
    );
    // 空章名 = 只留标签（无尾随空格）
    expect(nav).not.toContain("第2章 ");
    // 直挂 root 的章：顶层 li
    expect(nav).toContain(`<li><a href="text/chapter-003.xhtml">第3章 直挂章</a></li>`);
    // 空卷：li 内只有 span，没有 ol
    expect(nav).toContain(`<li><span>第2卷 空卷</span></li>`);
  });
});

describe("章 XHTML", () => {
  it("多段正文：一个 <p> 一段；标题 h1", () => {
    const xhtml = content(build(), "OEBPS/text/chapter-001.xhtml");
    expect(xhtml).toContain(`<h1>第1章 初入宗门</h1>`);
    expect(xhtml).toContain(`<p>第一段</p><p>第二段</p>`);
    expect(xhtml).toContain(`<section epub:type="chapter">`);
    expect(xhtml).toContain(`xmlns:epub="http://www.idpf.org/2007/ops"`);
  });

  it("正文按文本处理：标签被转义、& 转义；空章名只留标签", () => {
    const xhtml = content(build(), "OEBPS/text/chapter-002.xhtml");
    expect(xhtml).toContain(`<h1>第2章</h1>`);
    expect(xhtml).toContain(`&lt;b&gt;不该被解析&lt;/b&gt; &amp; 转义`);
    expect(xhtml).not.toContain("<b>");
  });

  it("空正文（含纯空白）只有标题，没有 <p>", () => {
    const xhtml = content(build(), "OEBPS/text/chapter-003.xhtml");
    expect(xhtml).toContain(`<h1>第3章 直挂章</h1>`);
    expect(xhtml).not.toContain("<p>");
  });
});

describe("buildChapterXhtml（换行 / 空白 / 控制字符）", () => {
  const buildChapter = (text: string): string =>
    buildChapterXhtml({ language: "zh", label: "第1章", title: "标题", text });

  it("\\r\\n 与 \\r 归一；全空白行不产 <p>", () => {
    const xhtml = buildChapter("A\r\n   \rB\n\u3000\u3000");
    expect(xhtml).toContain("<p>A</p><p>B</p>");
    expect(xhtml.match(/<p>/g)).toHaveLength(2);
  });

  it("非法控制字符被剔除", () => {
    expect(buildChapter("A\u0001B\u001fC")).toContain("<p>ABC</p>");
  });

  it("章区间：只出区间内章（章号不重编），区间内无章的卷**整卷省略**（含空卷）", () => {
    const numbering = numberVisibleOutline(OUTLINE);
    const entries = buildEpubEntries({
      bookName: "区间书",
      projectId: "proj-range",
      language: "zh",
      updatedAt: "2026-12-07T10:00:00Z",
      numbering,
      outline: OUTLINE,
      chapterTexts: TEXTS,
      keepChapterIds: new Set(["ch-3"]), // 直挂章：vol-1 / vol-2 都落空
    });
    const nav = entries.find((entry) => entry.path === "OEBPS/nav.xhtml")!.content;
    // 区间内没有章的卷不出现（不能退化成只有卷名的空条目）
    expect(nav).not.toContain("山门");
    expect(nav).not.toContain("空卷");
    expect(nav).toContain("直挂章");
    // 章号仍是全书第 3 章（ch-1 / ch-2 在前）——不因区间重编
    expect(nav).toContain("第3章 直挂章");
    // 章节条目只出区间内那一篇
    expect(entries.filter((entry) => entry.path.startsWith("OEBPS/text/"))).toHaveLength(1);
  });
});
