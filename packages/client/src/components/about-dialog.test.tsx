import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { releaseNotesPageUrl } from "@whispering233/ai-editor-shared";
import { AboutBody, AboutDialog } from "./about-dialog";

const NOTES = [
  { version: "0.0.74", date: "2026-11-28", highlights: ["新增「关于」页。", "聊天可以就地停止生成。"] },
  { version: "0.0.73", date: "2026-11-26", highlights: [] },
  { version: "0.0.72", date: "2026-11-26", highlights: ["码字目标按书隔离。"] },
];

const INFO = {
  appVersion: "0.0.74",
  electron: "44.3.0",
  chromium: "142.0.7444.175",
  node: "24.18.1",
  libraryRoot: "C:/books/青云记",
  logFile: "C:/Users/u/AppData/Roaming/AI Editor/logs/ai-editor.log",
};

function renderBody(over: Partial<Parameters<typeof AboutBody>[0]> = {}): string {
  return renderToString(<AboutBody notes={NOTES} info={INFO} infoError={null} {...over} />).replace(/<!--.*?-->/g, "");
}

describe("AboutBody", () => {
  it("版本行取 appVersion（裸 semver 展示时补 v），应用名恒可见", () => {
    const html = renderBody();
    expect(html).toContain("AI Editor v0.0.74");
  });

  it("当前版本默认展开、其余折叠（只出现当前版本的要点）", () => {
    const html = renderBody();
    expect(html).toContain("新增「关于」页。");
    expect(html).toContain("聊天可以就地停止生成。");
    expect(html).not.toContain("码字目标按书隔离。");
    expect(html).toContain("v0.0.74 · 2026-11-28");
  });

  it("当前版本恰好没有要点时显示占位（不是空白，也不是工程向正文）", () => {
    const html = renderBody({ info: { ...INFO, appVersion: "0.0.73" } });
    expect(html).toContain("这一版没有面向用户的更新要点");
  });

  it("环境块只在拿到 AboutInfo 时出现；空串字段整行不渲染", () => {
    expect(renderBody()).toContain("44.3.0");
    expect(renderBody()).toContain("C:/books/青云记");
    const bare = renderBody({ info: null });
    expect(bare).not.toContain("Electron");
    expect(bare).not.toContain("书库位置");
    expect(bare).toContain("AI Editor");
    const partial = renderBody({ info: { ...INFO, electron: "", chromium: "", node: "" } });
    expect(partial).not.toContain("Electron");
    expect(partial).toContain("C:/books/青云记");
  });

  it("环境数据读取失败要说出来（不当成「没有这一块」）", () => {
    const html = renderBody({ info: null, infoError: "Error invoking remote method" });
    expect(html).toContain("环境信息读取失败：Error invoking remote method");
  });

  it("「完整更新日志」指向发布列表页（不是 CHANGELOG 源码），并带新标签页信号", () => {
    const html = renderBody();
    expect(html).toContain(`href="${releaseNotesPageUrl()}"`);
    expect(html).toContain('target="_blank"');
  });

  it("没有任何版本段时给一行说明（不渲染空列表）", () => {
    expect(renderBody({ notes: [] })).toContain("这个版本没有内附更新要点。");
  });

  it("日期缺失时只显示版本号，不留悬挂的分割点", () => {
    const html = renderBody({ notes: [{ version: "0.0.74", date: "", highlights: ["一条"] }] });
    expect(html).toContain("v0.0.74");
    expect(html).not.toContain("v0.0.74 ·");
  });
});

describe("AboutDialog 外壳", () => {
  it("open=false 时不渲染任何内容", () => {
    expect(renderToString(<AboutDialog open={false} onOpenChange={() => {}} notes={NOTES} info={INFO} infoError={null} />)).toBe("");
  });
});