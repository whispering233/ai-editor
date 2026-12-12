import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_EXPORT_BOOK_KIND,
  EXPORT_BOOK_OPTIONS,
  ExportBookDialog,
  ExportBookFormBody,
  exportBookOptions,
  exportBookToast,
  WEBNOVEL_LAYOUT_LABEL,
  type ExportBookKind,
} from "./export-book-dialog";

const noop = () => {};

function renderBody(over: Partial<Parameters<typeof ExportBookFormBody>[0]> = {}): string {
  return renderToString(
    <ExportBookFormBody
      name="青云记"
      workspaceKind="novel"
      kind={DEFAULT_EXPORT_BOOK_KIND}
      onKindChange={noop}
      webnovel={false}
      onWebnovelChange={noop}
      exporting={false}
      onExport={noop}
      onCancel={noop}
      {...over}
    />,
  );
}

function radioInput(html: string, kind: ExportBookKind): string {
  return html.match(new RegExp(`<input[^>]*value="${kind}"[^>]*>`))?.[0] ?? "";
}

function checkboxInput(html: string): string {
  return html.match(/<input[^>]*type="checkbox"[^>]*>/)?.[0] ?? "";
}

describe("ExportBookDialog（受控：open=false 不渲染）", () => {
  it("open=false：整框不渲染（取消 / Esc / 遮罩关闭后 portal 不残留）", () => {
    const html = renderToString(
      <ExportBookDialog
        open={false}
        name="青云记"
        workspaceKind="novel"
        exporting={false}
        onExport={noop}
        onOpenChange={noop}
      />,
    );
    expect(html).toBe("");
  });
});

describe("ExportBookFormBody（导出类型框内容体）", () => {
  const html = renderBody();

  it("标题带书名 + 五个单选项与逐字 caption 都在", () => {
    expect(html).toContain("导出《");
    expect(html).toContain("青云记");
    for (const option of EXPORT_BOOK_OPTIONS) {
      expect(html).toContain(option.label);
      expect(html).toContain(option.caption("青云记"));
    }
    expect(html).toContain("青云记.zip · 三文件 + 项目规则/提示词（若有）· 可再导入（无损）");
    expect(html).toContain("青云记-小说文档.zip · 卷/章 markdown 目录树 · 有损");
    expect(html).toContain("青云记.txt · 整本单文件 · UTF-8 · 有损");
  });

  it("默认选中第一项（项目压缩文件），小说文档 / 纯文本未选中", () => {
    expect(EXPORT_BOOK_OPTIONS[0].kind).toBe(DEFAULT_EXPORT_BOOK_KIND);
    expect(radioInput(html, "project")).toContain("checked");
    expect(radioInput(html, "novel")).not.toContain("checked");
    expect(radioInput(html, "txt")).not.toContain("checked");
  });

  it("「网文排版」勾选只在选中纯文本时出现、在单选组之外、默认不勾", () => {
    expect(checkboxInput(html)).toBe("");
    const txtHtml = renderBody({ kind: "txt" });
    expect(txtHtml).toContain(WEBNOVEL_LAYOUT_LABEL);
    expect(checkboxInput(txtHtml)).not.toContain("checked");
    expect(txtHtml.indexOf('type="checkbox"')).toBeGreaterThan(txtHtml.lastIndexOf('type="radio"'));
    expect(checkboxInput(renderBody({ kind: "txt", webnovel: true }))).toContain("checked");
  });

  it("「网文排版」勾选在途禁用", () => {
    expect(checkboxInput(renderBody({ kind: "txt", webnovel: true, exporting: true }))).toContain(
      "disabled",
    );
  });

  it("Footer = [取消] + [导出]，且在途时禁用", () => {
    expect(html).toMatch(/取\s?消/);
    expect(html).toMatch(/导\s?出/);
    expect(renderBody({ exporting: true })).toContain("disabled");
  });
});

describe("exportBookOptions（按工作区 kind 收窄导出项）", () => {
  it("小说工作区 = 五项（三文件包 + 小说文档 + 纯文本 + EPUB + Word），与 EXPORT_BOOK_OPTIONS 逐项同源", () => {
    expect(exportBookOptions("novel")).toEqual(EXPORT_BOOK_OPTIONS);
    expect(exportBookOptions("novel").map((option) => option.kind)).toEqual([
      "project",
      "novel",
      "txt",
      "epub",
      "docx",
    ]);
  });

  it("练习工作区 = 只有三文件包一项（小说文档 / 纯文本 / EPUB / Word 是小说语义）", () => {
    expect(exportBookOptions("practice").map((option) => option.kind)).toEqual(["project"]);
  });

  it("内容体：练习工作区只渲染一个单选项，小说文档 / 纯文本的 label 与 caption 都不出现", () => {
    const practiceHtml = renderBody({ workspaceKind: "practice" });
    expect(practiceHtml).toContain(EXPORT_BOOK_OPTIONS[0].caption("青云记"));
    for (const kind of ["novel", "txt", "epub", "docx"] as const) {
      const option = EXPORT_BOOK_OPTIONS.find((item) => item.kind === kind)!;
      expect(practiceHtml).not.toContain(option.label);
      expect(practiceHtml).not.toContain(option.caption("青云记"));
    }
    expect(radioInput(practiceHtml, "project")).toContain("checked");
    expect(practiceHtml.match(/<input[^>]*type="radio"/g) ?? []).toHaveLength(1);
    expect(checkboxInput(practiceHtml)).toBe("");
  });
});

describe("exportBookToast（五种产物五句话）", () => {
  it("项目压缩文件 → 「备份」；小说文档 → 「小说文档」；纯文本 → 「纯文本」；EPUB → 「电子书」；Word → 「Word 文档」", () => {
    expect(exportBookToast("project", "青云记")).toBe("已导出《青云记》备份");
    expect(exportBookToast("novel", "青云记")).toBe("已导出《青云记》小说文档");
    expect(exportBookToast("txt", "青云记")).toBe("已导出《青云记》纯文本");
    expect(exportBookToast("epub", "青云记")).toBe("已导出《青云记》电子书");
    expect(exportBookToast("docx", "青云记")).toBe("已导出《青云记》Word 文档");
  });
});
