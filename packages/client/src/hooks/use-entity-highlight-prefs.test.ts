// 实体高亮本机偏好的解析测试（缺省开；坏值 / 非布尔 → 缺省）
import { describe, expect, it } from "vitest";
import { DEFAULT_ENTITY_HIGHLIGHT_PREFS, parseEntityHighlightPrefs } from "./use-entity-highlight-prefs";

describe("parseEntityHighlightPrefs", () => {
  it("缺键 / 空值 → 缺省开", () => {
    expect(parseEntityHighlightPrefs(null)).toEqual(DEFAULT_ENTITY_HIGHLIGHT_PREFS);
    expect(parseEntityHighlightPrefs(undefined)).toEqual({ enabled: true });
    expect(parseEntityHighlightPrefs("")).toEqual({ enabled: true });
  });

  it("显式 false 才关闭；true / 缺字段 / 非布尔 → 开", () => {
    expect(parseEntityHighlightPrefs('{"enabled":false}')).toEqual({ enabled: false });
    expect(parseEntityHighlightPrefs('{"enabled":true}')).toEqual({ enabled: true });
    expect(parseEntityHighlightPrefs("{}")).toEqual({ enabled: true });
    expect(parseEntityHighlightPrefs('{"enabled":"no"}')).toEqual({ enabled: true });
  });

  it("坏 JSON / 非对象 → 缺省开，不抛错", () => {
    expect(parseEntityHighlightPrefs("{bad")).toEqual({ enabled: true });
    expect(parseEntityHighlightPrefs("[]")).toEqual({ enabled: true });
    expect(parseEntityHighlightPrefs("null")).toEqual({ enabled: true });
  });
});
