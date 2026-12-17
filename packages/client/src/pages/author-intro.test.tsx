import { renderHtml } from "../test-fixtures";
import { describe, expect, it, vi } from "vitest";
import { AUTHOR_CATALOG, AUTHOR_IDS, resolveAuthor } from "@whispering233/ai-editor-shared";
import { AUTHOR_MISSING_HINT } from "../lib/workspace";
import AuthorIntro, { AuthorIntroBody } from "./AuthorIntro";
import Works, { WorksBody } from "./Works";

vi.mock("@ant-design/x-markdown", () => ({
  default: ({ children }: { children?: string }) => children ?? null,
}));

const AUTHOR = resolveAuthor(AUTHOR_IDS[0]);
if (AUTHOR === null) throw new Error("预置作家清单为空：介绍页 / 作品页无可渲染素材");

describe("作家介绍卡片（介绍 markdown 只读）", () => {
  it("渲染作家名与完整介绍文本（数据 = shared 常量，无端点）", () => {
    const html = renderHtml(<AuthorIntroBody author={AUTHOR} />);
    expect(html).toContain(AUTHOR.name);
    expect(html).toContain(AUTHOR.intro);
  });

  it("作家未解析（存量工作区缺 author_id / 未知 id）→ 空态（不崩、不空白）", () => {
    const html = renderHtml(<AuthorIntroBody author={null} />);
    expect(html).toContain(AUTHOR_MISSING_HINT);
    expect(html).not.toContain(AUTHOR_CATALOG[AUTHOR_IDS[0]].intro);
  });
});

describe("作品卡列表（每部作品一张卡）", () => {
  it("每部预置作品的名字与介绍都在渲染结果里", () => {
    const html = renderHtml(<WorksBody author={AUTHOR} />);
    for (const work of AUTHOR.works) {
      expect(html, work.id).toContain(work.name);
      expect(html, work.id).toContain(work.intro);
    }
  });

  it("卡片顺序 = 预置清单顺序（不重排，不按名字排序）", () => {
    const html = renderHtml(<WorksBody author={AUTHOR} />);
    const positions = AUTHOR.works.map((work) => html.indexOf(work.name));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(positions.every((index) => index > 0)).toBe(true);
  });

  it("无「新建作品」（作品清单是封闭集合）；作家未解析（存量工作区缺 author_id / 未知 id）→ 空态", () => {
    const html = renderHtml(<WorksBody author={null} />);
    expect(html).toContain(AUTHOR_MISSING_HINT);
    expect(html).not.toContain(AUTHOR.works[0].intro);
    expect(renderHtml(<WorksBody author={AUTHOR} />)).not.toContain("新建作品");
  });
});

describe("两个只读正文都无编辑入口（无 textarea / 无按钮）", () => {
  it("作家介绍与作品卡正文同属只读素材", () => {
    for (const html of [renderHtml(<AuthorIntroBody author={AUTHOR} />), renderHtml(<WorksBody author={AUTHOR} />)]) {
      expect(html).not.toContain("<textarea");
      expect(html).not.toContain("<button");
    }
  });
});

describe("页面骨架（容器）", () => {
  it("页头常驻模板：section 全高 + 内容进内层可滚容器 + 页头标题（作家介绍 / 作品介绍）", () => {
    const intro = renderHtml(<AuthorIntro />);
    const works = renderHtml(<Works />);
    for (const html of [intro, works]) {
      expect(html).toContain("flex h-full min-h-0 flex-col");
      expect(html).toContain("flex min-h-0 flex-1 flex-col overflow-y-auto");
    }
    expect(intro).toContain("作家介绍");
    expect(works).toContain("作品介绍");
  });

  it("store 未打开练习工作区（SSR 初始态）→ 两个页面都直接给空态", () => {
    expect(renderHtml(<AuthorIntro />)).toContain(AUTHOR_MISSING_HINT);
    expect(renderHtml(<AuthorIntro />)).not.toContain(AUTHOR_CATALOG[AUTHOR_IDS[0]].intro);
    expect(renderHtml(<Works />)).toContain(AUTHOR_MISSING_HINT);
    expect(renderHtml(<Works />)).not.toContain(AUTHOR.works[0].intro);
  });
});
