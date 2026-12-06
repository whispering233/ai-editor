// 窗口 / 标签标题的派生真值表 + 页名覆盖守卫
//
// 两条必须同时成立：
// ① 每个已知路由首段都有页名（枚举 `KNOWN_ROUTE_SEGMENTS`，新增路由段忘了配标题会红）；
// ② 导航项的 label 与 `PAGE_LABELS` 同值（防两处写法漂移）。
import { describe, expect, it } from "vitest";
import { KNOWN_ROUTE_SEGMENTS } from "../hooks/use-route";
import { NAV_RAIL_BY_KIND, TRASH_ITEM } from "../components/nav/nav-items";
import {
  APP_TITLE,
  PAGE_LABELS,
  documentTitle,
  documentTitleForRoute,
  pageLabelFor,
} from "./document-title";

describe("pageLabelFor：首段 → 页名", () => {
  it("无首段 = 书架；未知首段 = null（由 documentTitle 回落）", () => {
    expect(pageLabelFor([])).toBe("书架");
    expect(pageLabelFor(["nope"])).toBeNull();
    expect(pageLabelFor(["writing", "ch-1"])).toBe("写作");
  });
});

describe("documentTitle：书名 +（章名或页名）", () => {
  it("无书 → 应用名（空串 / 纯空白同）", () => {
    expect(documentTitle({})).toBe(APP_TITLE);
    expect(documentTitle({ bookName: "   " })).toBe(APP_TITLE);
  });

  it("有书无页名 → 书名；章名优先于页名", () => {
    expect(documentTitle({ bookName: "末世灾星" })).toBe("末世灾星");
    expect(documentTitle({ bookName: "末世灾星", section: "大纲" })).toBe("末世灾星 · 大纲");
    expect(documentTitle({ bookName: "末世灾星", section: "大纲", chapterTitle: "第一章" })).toBe(
      "末世灾星 · 第一章",
    );
    expect(documentTitle({ bookName: "末世灾星", section: "大纲", chapterTitle: "   " })).toBe(
      "末世灾星 · 大纲",
    );
  });
});

describe("documentTitleForRoute：书架不挂书名", () => {
  it("书架（无首段）即使有当前书也只显示应用名", () => {
    expect(documentTitleForRoute({ segments: [], bookName: "末世灾星" })).toBe(APP_TITLE);
  });

  it("非书架页挂书名 + 页名 / 章名", () => {
    expect(documentTitleForRoute({ segments: ["stats"], bookName: "末世灾星" })).toBe(
      "末世灾星 · 码字统计",
    );
    expect(
      documentTitleForRoute({ segments: ["writing", "ch-1"], bookName: "末世灾星", chapterTitle: "第一章" }),
    ).toBe("末世灾星 · 第一章");
    expect(documentTitleForRoute({ segments: ["settings"], bookName: null })).toBe(APP_TITLE);
  });
});

describe("页名覆盖与导航同值（守卫）", () => {
  it("KNOWN_ROUTE_SEGMENTS 的每个首段都有页名", () => {
    for (const segment of KNOWN_ROUTE_SEGMENTS) {
      expect(PAGE_LABELS[segment], `缺少页名：${segment}`).toBeTruthy();
    }
  });

  it("左栏导航项与工具区的 label 与 PAGE_LABELS 同值", () => {
    for (const spec of Object.values(NAV_RAIL_BY_KIND)) {
      for (const item of spec.items) {
        expect(PAGE_LABELS[item.key.slice(1)], item.key).toBe(item.label);
      }
    }
    expect(PAGE_LABELS[TRASH_ITEM.key.slice(1)]).toBe(TRASH_ITEM.label);
  });
});
