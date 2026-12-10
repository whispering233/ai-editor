// Word（.docx）导出：最小 OOXML 条目组装（纯函数）。语义与边界见 `docs/design/110-docx-export.md`；
// 端点契约见 `docs/api/10-api-project.md`「GET /api/v1/project/export-novel-docx」。
//
// **不 import fflate / zod / Node 内置**：本模块只产出 `{path, content}` 文本条目，zip 由服务端完成。
// 条目顺序固定，`[Content_Types].xml` 第一项（OPC 不强制，但与 EPUB 的 `mimetype` 同款防御）。

import { sanitizeDocumentFileName } from "./file-name.js";
import { listExportOutlineItems, novelChapterBlock, novelHeading, textLines } from "./novel-export.js";
import type { NovelTxtBlock } from "./novel-export.js";
import type { VisibleOutlineNumbering } from "./outline-numbering.js";
import type { DeductionTreeLike } from "./deduction.js";
import { escapeXml, toW3cDateStamp } from "./xml.js";

/** DOCX 包内条目（全部文本；压缩由服务端 `fflate` 承担） */
export interface DocxEntry {
  path: string;
  content: string;
}

/** 下载文件名：`{sanitize(书名)}.docx`（空书名 → `未命名.docx`） */
export function novelDocxFileName(bookName: string): string {
  return `${sanitizeDocumentFileName(bookName)}.docx`;
}

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const CP_NS = "http://schemas.openxmlformats.org/package/2006/metadata/core-properties";
const DC_NS = "http://purl.org/dc/elements/1.1/";
const DCTERMS_NS = "http://purl.org/dc/terms/";
const DCMITYPE_NS = "http://purl.org/dc/dcmitype/";
const XSI_NS = "http://www.w3.org/2001/XMLSchema-instance";
const APP_NS = "http://schemas.openxmlformats.org/officeDocument/2006/extended-properties";

/** WordprocessingML 主文档内容类型（硬契约，不得近似） */
export const DOCX_DOCUMENT_CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";
/** 下载响应的 MIME（客户端下载管道白名单同值） */
export const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const STYLES_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml";
const FOOTER_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml";
const CORE_CONTENT_TYPE = "application/vnd.openxmlformats-package.core-properties+xml";
const APP_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.extended-properties+xml";
const RELS_CONTENT_TYPE = "application/vnd.openxmlformats-package.relationships+xml";
const XML_CONTENT_TYPE = "application/xml";

function buildContentTypesXml(): string {
  return [
    XML_DECL,
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    `  <Default Extension="rels" ContentType="${RELS_CONTENT_TYPE}"/>`,
    `  <Default Extension="xml" ContentType="${XML_CONTENT_TYPE}"/>`,
    `  <Override PartName="/word/document.xml" ContentType="${DOCX_DOCUMENT_CONTENT_TYPE}"/>`,
    `  <Override PartName="/word/styles.xml" ContentType="${STYLES_CONTENT_TYPE}"/>`,
    `  <Override PartName="/word/footer1.xml" ContentType="${FOOTER_CONTENT_TYPE}"/>`,
    `  <Override PartName="/docProps/core.xml" ContentType="${CORE_CONTENT_TYPE}"/>`,
    `  <Override PartName="/docProps/app.xml" ContentType="${APP_CONTENT_TYPE}"/>`,
    "</Types>",
    "",
  ].join("\n");
}

function buildRootRelsXml(): string {
  return [
    XML_DECL,
    `<Relationships xmlns="${REL_NS}">`,
    '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>',
    '  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>',
    '  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>',
    "</Relationships>",
    "",
  ].join("\n");
}

function buildDocumentRelsXml(): string {
  return [
    XML_DECL,
    `<Relationships xmlns="${REL_NS}">`,
    '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    '  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>',
    "</Relationships>",
    "",
  ].join("\n");
}

function buildCoreXml(bookName: string, updatedAt: string): string {
  const stamp = toW3cDateStamp(updatedAt);
  return [
    XML_DECL,
    `<cp:coreProperties xmlns:cp="${CP_NS}" xmlns:dc="${DC_NS}" xmlns:dcterms="${DCTERMS_NS}" xmlns:dcmitype="${DCMITYPE_NS}" xmlns:xsi="${XSI_NS}">`,
    `  <dc:title>${escapeXml(bookName.trim())}</dc:title>`,
    `  <dcterms:created xsi:type="dcterms:W3CDTF">${stamp}</dcterms:created>`,
    `  <dcterms:modified xsi:type="dcterms:W3CDTF">${stamp}</dcterms:modified>`,
    "</cp:coreProperties>",
    "",
  ].join("\n");
}

function buildAppXml(): string {
  return [
    XML_DECL,
    `<Properties xmlns="${APP_NS}">`,
    "  <Application>AI Editor</Application>",
    "</Properties>",
    "",
  ].join("\n");
}

/** 一个段落（标题 / 正文共用；`pageBreak` 只出现在标题段落的 pPr，不写进样式） */
function paragraphXml(styleId: string, text: string, pageBreak: boolean): string {
  const pPr = [`<w:pStyle w:val="${styleId}"/>`, ...(pageBreak ? ["<w:pageBreakBefore/>"] : [])];
  return `<w:p><w:pPr>${pPr.join("")}</w:pPr><w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

/** 正文按行切段（见 shared `textLines`）：一行一个 BodyText 段落 */
function bodyParagraphs(text: string): string[] {
  return textLines(text).map((line) => paragraphXml("BodyText", line.trim(), false));
}

/** DOCX 块序列（树序）：空卷也出卷标题；卷内第一章标 `firstOfVolume`（与卷标题同页）、直挂 root 的章不标。 */
export function buildNovelDocxBlocks(
  numbering: VisibleOutlineNumbering,
  outline: DeductionTreeLike | null,
  chapterTexts: ReadonlyMap<string, string>,
  keepChapterIds?: ReadonlySet<string>,
): NovelTxtBlock[] {
  const blocks: NovelTxtBlock[] = [];
  for (const item of listExportOutlineItems(numbering, outline, keepChapterIds)) {
    if (item.kind === "chapter") {
      blocks.push(novelChapterBlock(item.chapter, chapterTexts));
      continue;
    }
    blocks.push({ kind: "volume", label: novelHeading(item.volume.volumeLabel, item.volume.volumeTitle) });
    item.chapters.forEach((chapter, index) => {
      const block = novelChapterBlock(chapter, chapterTexts);
      blocks.push(index === 0 ? { ...block, firstOfVolume: true } : block);
    });
  }
  return blocks;
}

/** `word/document.xml`：卷 / 章 Heading + 正文 + 文末 sectPr（页脚 / A4 / 页边距） */
export function buildDocxDocumentXml(blocks: readonly NovelTxtBlock[]): string {
  const body: string[] = [];
  for (const [index, block] of blocks.entries()) {
    const isFirst = index === 0;
    if (block.kind === "volume") {
      // 每卷另起一页；文档首块不分页
      body.push(paragraphXml("Heading1", block.label, !isFirst));
      continue;
    }
    // 卷内第一章与卷标题同页（firstOfVolume 由服务端按树归属标记）；直挂 root 的章按普通章分页。
    // 文档首块永远不分页（避免 Word 开头多一页）。
    const pageBreak = !isFirst && block.firstOfVolume !== true;
    body.push(paragraphXml("Heading2", block.label, pageBreak));
    body.push(...bodyParagraphs(block.text));
  }
  return [
    XML_DECL,
    `<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}">`,
    "<w:body>",
    ...body,
    '<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>',
    "</w:body>",
    "</w:document>",
    "",
  ].join("\n");
}

/** `word/styles.xml`：docDefaults（宋体 / TNR、12pt、1.5 倍行距）+ Normal / BodyText / Heading1 / Heading2 */
export function buildDocxStylesXml(): string {
  const headingStyle = (
    styleId: "Heading1" | "Heading2",
    name: string,
    size: number,
    before: number,
    after: number,
    outlineLvl: number,
  ): string =>
    [
      `<w:style w:type="paragraph" w:styleId="${styleId}">`,
      `  <w:name w:val="${name}"/>`,
      '  <w:basedOn w:val="Normal"/>',
      '  <w:next w:val="BodyText"/>',
      "  <w:qFormat/>",
      "  <w:pPr>",
      "    <w:keepNext/>",
      `    <w:spacing w:before="${before}" w:after="${after}"/>`,
      '    <w:ind w:firstLineChars="0"/>',
      `    <w:outlineLvl w:val="${outlineLvl}"/>`,
      "  </w:pPr>",
      "  <w:rPr>",
      '    <w:rFonts w:ascii="黑体" w:hAnsi="黑体" w:eastAsia="黑体"/>',
      "    <w:b/>",
      "    <w:bCs/>",
      `    <w:sz w:val="${size}"/>`,
      `    <w:szCs w:val="${size}"/>`,
      "  </w:rPr>",
      "</w:style>",
    ].join("\n");

  return [
    XML_DECL,
    `<w:styles xmlns:w="${W_NS}" xmlns:r="${R_NS}">`,
    "  <w:docDefaults>",
    "    <w:rPrDefault>",
    '      <w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>',
    "    </w:rPrDefault>",
    "    <w:pPrDefault>",
    '      <w:pPr><w:spacing w:line="360" w:lineRule="auto" w:before="0" w:after="0"/></w:pPr>',
    "    </w:pPrDefault>",
    "  </w:docDefaults>",
    '  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>',
    '  <w:style w:type="paragraph" w:styleId="BodyText"><w:name w:val="Body Text"/><w:basedOn w:val="Normal"/><w:next w:val="BodyText"/><w:qFormat/><w:pPr><w:ind w:firstLineChars="200"/></w:pPr></w:style>',
    headingStyle("Heading1", "heading 1", 32, 240, 160, 0),
    headingStyle("Heading2", "heading 2", 28, 0, 160, 1),
    "</w:styles>",
    "",
  ].join("\n");
}

/** `word/footer1.xml`：居中 PAGE 域（begin → instrText → separate → 占位 1 → end） */
export function buildDocxFooterXml(): string {
  return [
    XML_DECL,
    `<w:ftr xmlns:w="${W_NS}" xmlns:r="${R_NS}">`,
    '  <w:p><w:pPr><w:jc w:val="center"/></w:pPr>',
    '    <w:r><w:fldChar w:fldCharType="begin"/></w:r>',
    '    <w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>',
    '    <w:r><w:fldChar w:fldCharType="separate"/></w:r>',
    "    <w:r><w:t>1</w:t></w:r>",
    '    <w:r><w:fldChar w:fldCharType="end"/></w:r>',
    "  </w:p>",
    "</w:ftr>",
    "",
  ].join("\n");
}

/**
 * 组装完整 docx 条目序列（顺序固定）：
 * `[Content_Types].xml` → `_rels/.rels` → `docProps/core.xml` → `docProps/app.xml`
 * → `word/document.xml` → `word/styles.xml` → `word/footer1.xml` → `word/_rels/document.xml.rels`。
 *
 * `updatedAt` = 项目 `updated_at`（秒级 UTC 写进 created / modified；坏值回落 epoch）。
 * 空书由端点拒绝（本函数不产空包判断；无 blocks 时只产出包骨架）。
 */
export function buildNovelDocxEntries(
  bookName: string,
  blocks: readonly NovelTxtBlock[],
  updatedAt: string,
): DocxEntry[] {
  return [
    { path: "[Content_Types].xml", content: buildContentTypesXml() },
    { path: "_rels/.rels", content: buildRootRelsXml() },
    { path: "docProps/core.xml", content: buildCoreXml(bookName, updatedAt) },
    { path: "docProps/app.xml", content: buildAppXml() },
    { path: "word/document.xml", content: buildDocxDocumentXml(blocks) },
    { path: "word/styles.xml", content: buildDocxStylesXml() },
    { path: "word/footer1.xml", content: buildDocxFooterXml() },
    { path: "word/_rels/document.xml.rels", content: buildDocumentRelsXml() },
  ];
}
