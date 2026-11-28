// 联网来源卡片渲染走查（DESIGN.md `chat-source-cards`）：SSR `renderToString`（仓库无 jsdom，
// 同 chat-panel.test.tsx 口径）。覆盖：搜索多卡顺序 / 缺字段省略 / 抓取卡域名与字数 /
// 行尾「存为参考资料」按钮与 `<a>` 外置结构 / 非法 JSON 与形状不符返回 null（回退普通工具行）。
// 工具行集成断言在 chat-panel.test.tsx（那边已 mock x-markdown 与 api，本文件不扯进 ChatPanel 的依赖）；
// 按钮点击的落库流程在 `lib/reference-source.test.ts`（依赖注入，不碰 api / store）。
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { parseSourceCards, SourceCardList } from "./source-cards";

const searchResult = JSON.stringify([
  {
    title: "第一条命中",
    url: "https://www.example.com/a",
    summary: "第一条摘要",
    date: "2026-09-30",
    authority: "high",
  },
  { title: "第二条命中", url: "https://news.example.org/b", date: "2026-10-01" },
]);

/** 生产路径 = `parseSourceCards` → 非空才挂 `<SourceCardList>`（工具行 footer 才占位）；
 * 这里复刻同一组合，解析为 null 时渲染空串（回退普通工具行） */
const renderCards = (toolName: string, result: unknown): string => {
  const cards = parseSourceCards(toolName, result);
  return cards === null ? "" : renderToString(<SourceCardList cards={cards} />);
};

describe("来源卡 搜索卡", () => {
  it("多卡按工具返回顺序渲染，整卡新窗口外链，域名去 www.，日期只留 YYYY-MM-DD", () => {
    const html = renderCards("web_search", searchResult);
    // 顺序 = 命中顺序
    expect(html.indexOf("第一条命中")).toBeLessThan(html.indexOf("第二条命中"));
    expect(html).toContain('href="https://www.example.com/a"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    // 限行不能与 `block` 同用（`block` 会盖掉 line-clamp 的 display:-webkit-box，实测丢限行）
    expect(html).not.toContain("line-clamp-2 block");
    expect(html).not.toContain("line-clamp-1 block");
    // 域名去 www. + 日期截到日
    expect(html).toContain("example.com · 2026-09-30");
    expect(html).toContain("第一条摘要");
    // 不显示权威性分数
    expect(html).not.toContain("authority");
    expect(html).not.toContain("high");
  });

  it("缺字段省略：无摘要不渲染摘要行、无日期只留域名、无标题回落到域名", () => {
    const html = renderCards("web_search", searchResult);
    expect(html).not.toContain("undefined");
    expect(html).toContain("news.example.org · 2026-10-01");
    const noTitle = renderCards("web_search", JSON.stringify([{ url: "https://a.test/x" }]));
    expect(noTitle).toContain("a.test");
    expect(noTitle).not.toContain(" · "); // 无日期 → meta 只有域名
  });

  it("无合法 url 的命中被丢弃；全部丢弃 → null（不渲染空壳）", () => {
    const html = renderCards(
      "web_search",
      JSON.stringify([
        { title: "无链接", summary: "x" },
        { url: "javascript:alert(1)", title: "坏协议" },
      ]),
    );
    expect(html).toBe("");
  });
});

describe("来源卡 抓取卡", () => {
  it("已读取：{标题} → 域名 · 字数（千分位）", () => {
    const content = "正".repeat(12345);
    const html = renderCards(
      "fetch_content",
      JSON.stringify({ title: "长文标题", url: "https://www.blog.test/post", content }),
    );
    expect(html).toContain("已读取：长文标题");
    expect(html).toContain("blog.test · 12,345 字");
    expect(html).toContain('href="https://www.blog.test/post"');
  });
});

describe("来源卡 行尾动作（存为参考资料）", () => {
  it("每张卡右侧一个图标按钮，title / aria-label = 「存为参考资料」", () => {
    const html = renderCards("web_search", searchResult);
    expect(html.match(/aria-label="存为参考资料"/g)).toHaveLength(2);
    expect(html.match(/title="存为参考资料"/g)).toHaveLength(2);
    // icon-button 契约 = antd text 变体（不是 primary、不是圆钮）
    expect(html).toContain("ant-btn");
    expect(html).not.toContain("ant-btn-circle");
    expect(html).not.toContain("ant-btn-primary");
    // 不新增常驻「已存」态（想核对再点一次，拿「已存在」提示）
    expect(html).not.toContain("已存为");
    // 抓取卡同样有：每张卡一枚
    const fetchHtml = renderCards(
      "fetch_content",
      JSON.stringify({ title: "一篇", url: "https://a.test/p", content: "正文" }),
    );
    expect(fetchHtml.match(/aria-label="存为参考资料"/g)).toHaveLength(1);
  });

  it("结构：外层 div 承载卡框，<a> 只包标题/摘要/元信息，按钮在 <a> 外（<a> 不嵌 <button>）", () => {
    const html = renderCards("web_search", searchResult);
    const anchors = [...html.matchAll(/<a\b[\s\S]*?<\/a>/g)].map((m) => m[0]);
    expect(anchors).toHaveLength(2);
    for (const anchor of anchors) {
      expect(anchor).toContain("line-clamp-2"); // 卡面内容仍在 <a> 内
      expect(anchor).not.toContain("<button");
      expect(anchor).not.toContain("存为参考资料");
    }
    // 按钮渲染在闭合标签之后（行尾），不在链接内
    expect(html).toMatch(/<\/a><button[\s\S]*?存为参考资料/);
  });
});

describe("来源卡 回退（解析失败 / 形状不符）", () => {
  it("非法 JSON → null", () => {
    expect(parseSourceCards("web_search", '[{"title":"截断了')).toBeNull();
    expect(parseSourceCards("web_search", "")).toBeNull();
    expect(renderCards("web_search", '{"title":"x"')).toBe("");
  });

  it("形状不符 / 空数组 → null", () => {
    expect(parseSourceCards("web_search", JSON.stringify({ hits: [] }))).toBeNull();
    expect(parseSourceCards("web_search", "[]")).toBeNull();
    expect(parseSourceCards("fetch_content", JSON.stringify([{ title: "数组" }]))).toBeNull();
    expect(parseSourceCards("fetch_content", JSON.stringify({ url: "https://a.test" }))).toBeNull();
    expect(parseSourceCards("fetch_content", "null")).toBeNull();
  });

  it("非来源工具 / 非文本结果 → null（其他工具行零影响）", () => {
    expect(parseSourceCards("get_entity", searchResult)).toBeNull();
    expect(parseSourceCards("web_search", undefined)).toBeNull();
    expect(parseSourceCards("web_search", { title: "对象" })).toBeNull();
  });
});
