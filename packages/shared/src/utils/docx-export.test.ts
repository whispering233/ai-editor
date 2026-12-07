// DOCX 条目组装单测：包结构 / 样式 / 分页 / 页脚 / XML 安全 / 无书名页。
// 契约 = docs/design/110-docx-export.md（§8 的 shared 条目）。
import { describe, expect, it } from "vitest";
import type { NovelTxtBlock } from "./novel-export.js";
import {
  buildNovelDocxEntries,
  DOCX_DOCUMENT_CONTENT_TYPE,
  DOCX_MIME_TYPE,
  type DocxEntry,
} from "./docx-export.js";

/** 覆盖：卷首章同页、后续章分页、空章、空卷、空卷后的直挂章、多卷。 */
const BLOCKS: NovelTxtBlock[] = [
  { kind: "volume", label: "第1卷 山门" },
  { kind: "chapter", label: "第1章 初入", text: "第一段\n\n第二段", firstOfVolume: true },
  { kind: "chapter", label: "第2章 空章", text: "   " },
  { kind: "volume", label: "第2卷 空卷" },
  { kind: "chapter", label: "第3章 直挂", text: "直挂正文" },
  { kind: "volume", label: "第3卷 终卷" },
  { kind: "chapter", label: "第4章 终章", text: "终章正文", firstOfVolume: true },
];

const entries = buildNovelDocxEntries("测试 & <书>", BLOCKS, "2026-12-05T09:41:22.123Z");
const content = (path: string): string => {
  const entry = entries.find((candidate) => candidate.path === path);
  expect(entry, path).toBeDefined();
  return (entry as DocxEntry).content;
};

describe("buildNovelDocxEntries（OPC 包结构）", () => {
  it("条目顺序固定；[Content_Types].xml 第一项；字面值不近似", () => {
    expect(entries.map((entry) => entry.path)).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "docProps/core.xml",
      "docProps/app.xml",
      "word/document.xml",
      "word/styles.xml",
      "word/footer1.xml",
      "word/_rels/document.xml.rels",
    ]);
    const types = content("[Content_Types].xml");
    expect(types).toContain(DOCX_DOCUMENT_CONTENT_TYPE);
    expect(types).toContain("application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml");
    expect(types).toContain("application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml");
    expect(types).toContain("application/vnd.openxmlformats-package.core-properties+xml");
    expect(types).toContain("application/vnd.openxmlformats-officedocument.extended-properties+xml");
    expect(types).toContain('Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"');
    expect(types).toContain('Default Extension="xml" ContentType="application/xml"');
    expect(DOCX_MIME_TYPE).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
  });

  it("根 rels / 文档 rels：officeDocument、core、app、styles、footer 全部接线", () => {
    const rels = content("_rels/.rels");
    expect(rels).toContain('Target="word/document.xml"');
    expect(rels).toContain('Target="docProps/core.xml"');
    expect(rels).toContain('Target="docProps/app.xml"');
    const docRels = content("word/_rels/document.xml.rels");
    expect(docRels).toContain('Id="rId1"');
    expect(docRels).toContain('Target="styles.xml"');
    expect(docRels).toContain('Id="rId2"');
    expect(docRels).toContain('Target="footer1.xml"');
  });
});

describe("core / app（元数据）", () => {
  it("dc:title = 书名（trim / 转义）；created / modified = 秒级 UTC；不写 creator", () => {
    const core = content("docProps/core.xml");
    expect(core).toContain("<dc:title>测试 &amp; &lt;书&gt;</dc:title>");
    expect(core).toContain('<dcterms:created xsi:type="dcterms:W3CDTF">2026-12-05T09:41:22Z</dcterms:created>');
    expect(core).toContain('<dcterms:modified xsi:type="dcterms:W3CDTF">2026-12-05T09:41:22Z</dcterms:modified>');
    expect(core).not.toContain("dc:creator");
  });

  it("空书名 → 空 dc:title（不编「未命名」）；坏 updated_at → epoch", () => {
    const empty = buildNovelDocxEntries("   ", [], "not-a-date");
    const core = empty.find((entry) => entry.path === "docProps/core.xml")!.content;
    expect(core).toContain("<dc:title></dc:title>");
    expect(core).toContain("1970-01-01T00:00:00Z");
    expect(content("docProps/app.xml")).toContain("<Application>AI Editor</Application>");
  });
});

describe("document.xml（正文 / 分页 / 页面）", () => {
  it("卷 Heading1 / 章 Heading2 / 正文 BodyText；空章只有标题，空卷只有卷标题", () => {
    const doc = content("word/document.xml");
    expect(doc).toContain('<w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t xml:space="preserve">第1卷 山门</w:t>');
    expect(doc).toContain('<w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t xml:space="preserve">第1章 初入</w:t>');
    expect(doc).toContain('<w:pStyle w:val="BodyText"/></w:pPr><w:r><w:t xml:space="preserve">第一段</w:t>');
    expect(doc).toContain('<w:pStyle w:val="BodyText"/></w:pPr><w:r><w:t xml:space="preserve">第二段</w:t>');
    expect(doc).toContain("第2章 空章");
    expect(doc).toContain("第2卷 空卷");
    // 空章没有正文段（只在第 2 章标题与第 2 卷标题之间检查）
    const emptyChapter = doc.slice(doc.indexOf("第2章 空章"), doc.indexOf("第2卷 空卷"));
    expect(emptyChapter).not.toContain("BodyText");
  });

  it("分页 = 段落级 pageBreakBefore：首块不分页、卷首章同页、后续章 / 新卷 / 空卷后的直挂章分页", () => {
    const doc = content("word/document.xml");
    expect(doc.match(/<w:pageBreakBefore\/>/g)).toHaveLength(4);
    // 第一个 pPr 必须是卷标题且无分页
    expect(doc.indexOf('<w:pStyle w:val="Heading1"/>')).toBeLessThan(doc.indexOf("<w:pageBreakBefore/>"));
    // 卷首章：紧随第 1 卷标题后的 Heading2 没有 pageBreakBefore
    const firstVolume = doc.indexOf("第1卷 山门");
    const firstChapter = doc.indexOf("第1章 初入");
    expect(doc.slice(firstVolume, firstChapter)).not.toContain("pageBreakBefore");
    // 空卷后的直挂章按普通章分页（firstOfVolume 未标记）
    const direct = doc.indexOf("第3章 直挂");
    expect(doc.slice(0, direct)).toContain("pageBreakBefore");
    // 每卷另起一页
    expect(doc.slice(doc.indexOf("第2卷 空卷"), doc.indexOf("第3章 直挂"))).toContain("pageBreakBefore");
  });

  it("A4 / 页边距 / 页脚引用 / 不写书名页或 TOC", () => {
    const doc = content("word/document.xml");
    expect(doc).toContain('<w:pgSz w:w="11906" w:h="16838"/>');
    expect(doc).toContain('w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720"');
    expect(doc).toContain('<w:footerReference w:type="default" r:id="rId2"/>');
    expect(doc).not.toContain("测试 &amp; &lt;书&gt;"); // 书名不进正文
    expect(doc).not.toContain("TOC");
  });
});

describe("styles.xml / footer1.xml", () => {
  it("字体 / 字号 / 1.5 倍行距 / 首行缩进只挂 BodyText；Heading 显式 0", () => {
    const styles = content("word/styles.xml");
    expect(styles).toContain('w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"');
    expect(styles).toContain('<w:sz w:val="24"/>');
    expect(styles).toContain('w:line="360" w:lineRule="auto" w:before="0" w:after="0"');
    expect(styles).toContain('<w:ind w:firstLineChars="200"/>');
    expect(styles).toContain('w:default="1" w:styleId="Normal"');
    expect(styles).toContain('w:eastAsia="黑体"');
    expect(styles).toContain('<w:sz w:val="32"/>');
    expect(styles).toContain('<w:sz w:val="28"/>');
    expect(styles).toContain('<w:outlineLvl w:val="0"/>');
    expect(styles).toContain('<w:outlineLvl w:val="1"/>');
    expect(styles).toContain('<w:ind w:firstLineChars="0"/>');
    // 防首行缩进挂到标题：两张标题样式内都不得出现 firstLineChars="200"
    const headingStyles = styles.slice(styles.indexOf('w:styleId="Heading1"'));
    expect(headingStyles).not.toContain('w:ind w:firstLineChars="200"');
  });

  it("页脚：居中 PAGE 域（begin / instrText / separate / 1 / end）", () => {
    const footer = content("word/footer1.xml");
    expect(footer).toContain('<w:jc w:val="center"/>');
    expect(footer).toContain('w:fldCharType="begin"');
    expect(footer).toContain(" PAGE ");
    expect(footer).toContain('w:fldCharType="separate"');
    expect(footer).toContain("<w:t>1</w:t>");
    expect(footer).toContain('w:fldCharType="end"');
  });
});

describe("XML 安全", () => {
  it("正文 / 标题转义实体并剔除 XML 1.0 非法控制字符", () => {
    const special = buildNovelDocxEntries(
      "书",
      [
        {
          kind: "chapter",
          label: "<章> & 名",
          text: "<b>不该被解析</b> & 转义\u0000\u0007",
        },
      ],
      "2026-12-05T09:41:22Z",
    );
    const doc = special.find((entry) => entry.path === "word/document.xml")!.content;
    expect(doc).toContain("&lt;b&gt;不该被解析&lt;/b&gt; &amp; 转义");
    expect(doc).toContain("&lt;章&gt; &amp; 名");
    expect(doc).not.toContain("<b>");
    expect(doc).not.toContain("\u0000");
  });
});
