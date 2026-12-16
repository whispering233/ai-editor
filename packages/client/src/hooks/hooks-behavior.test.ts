import { describe, expect, it } from "vitest";
import { parseSettingDescVisible } from "./use-setting-desc";
import { parseYoloPreference } from "./use-yolo";
import { LONG_TASK_ELAPSED_HINT_MS, longTaskElapsedLabel } from "./use-elapsed-seconds";
import { readFileSync } from "node:fs";
import { DEFAULT_ENTITY_HIGHLIGHT_PREFS, parseEntityHighlightPrefs } from "./use-entity-highlight-prefs";
import { projectConfigFixture } from "../test-fixtures";
import type { ProjectConfig, WorkspaceKind } from "@whispering233/ai-editor-shared";
import { shouldEnterLastBook } from "./use-enter-last-book";
import { WORKSPACE_ENTRY_PATH } from "../lib/workspace";
import { DEDUCTION_RAIL_MAX_WIDTH, DEDUCTION_RAIL_MIN_WIDTH, DEDUCTION_RAIL_STORAGE_KEY, defaultDeductionRailLayout, parseDeductionRailLayout } from "./use-deduction-rail";
import { OUTLINE_RAIL_MAX_WIDTH, OUTLINE_RAIL_MIN_WIDTH, defaultOutlineRailLayout, parseOutlineRailLayout } from "./use-outline-rail";
import { SETTING_RAIL_KEY, SETTING_RAIL_MAX, SETTING_RAIL_MIN, defaultSettingRailLayout, parseSettingRailLayout } from "./use-setting-rail";
import { WRITING_CONTENT_MIN_WIDTH, WRITING_RAIL_DEFAULT_WIDTH, WRITING_RAIL_MAX_WIDTH, WRITING_RAIL_MIN_WIDTH, WRITING_RAIL_YIELD_HYSTERESIS, defaultWritingRailLayout, parseWritingRailLayout, resolveRailYield, writingRailMaxWidth } from "./use-writing-rail";
import { parseHashRoute } from "./use-route";

describe("parseSettingDescVisible", () => {
  it("默认显示，只有显式 false 才隐藏", () => {
    expect(parseSettingDescVisible(null)).toBe(true);
    expect(parseSettingDescVisible("true")).toBe(true);
    expect(parseSettingDescVisible("")).toBe(true);
    expect(parseSettingDescVisible("0")).toBe(true);
    expect(parseSettingDescVisible("false")).toBe(false);
  });
});

describe("parseYoloPreference（YOLO 持久化值）", () => {
  it("只有字符串 \"true\" 为开；null / 空 / 坏值 / 其他值一律关", () => {
    expect(parseYoloPreference("true")).toBe(true);
    expect(parseYoloPreference("false")).toBe(false);
    expect(parseYoloPreference("1")).toBe(false);
    expect(parseYoloPreference("")).toBe(false);
    expect(parseYoloPreference(null)).toBe(false);
  });
});

describe("longTaskElapsedLabel（长任务的已用时文案）", () => {
  it("阈值之前不显示任何东西", () => {
    expect(longTaskElapsedLabel(0)).toBeNull();
    expect(longTaskElapsedLabel(1)).toBeNull();
    expect(longTaskElapsedLabel(LONG_TASK_ELAPSED_HINT_MS / 1000 - 1)).toBeNull();
  });

  it("到达阈值起显示已用时（含阈值那一刻）", () => {
    expect(longTaskElapsedLabel(LONG_TASK_ELAPSED_HINT_MS / 1000)).toBe("已用时 3 秒");
    expect(longTaskElapsedLabel(12)).toBe("已用时 12 秒");
  });
});

const source = readFileSync(new URL("./use-entity-directory.ts", import.meta.url), "utf8");

describe("useEntityDirectory（源码口径）", () => {
  it("挂载首拉 + useDataRefresh 只负责刷新", () => {
    expect(source).toContain("void reload()");
    expect(source).toContain("useDataRefresh(");
    expect(source).toContain("getEntityDirectory()");
  });

  it("关闭早退不发请求；迟到响应按 seq 丢弃", () => {
    expect(source).toContain("if (!enabled)");
    expect(source).toContain("seqRef");
    expect(source).toContain("seqRef.current !== seq");
  });
});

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

const config: ProjectConfig = projectConfigFixture();

describe("shouldEnterLastBook", () => {
  it("已打开项目 + 书架路由（空 hash / #/）→ 进概览", () => {
    expect(shouldEnterLastBook(config, "")).toBe(true);
    expect(shouldEnterLastBook(config, "#/")).toBe(true);
  });

  it("未打开项目 → 不进（留在书架引导 create/open）", () => {
    expect(shouldEnterLastBook(null, "#/")).toBe(false);
  });

  it("首帧已落在具体页面 → 不劫持（尊重地址栏 / 书签）", () => {
    expect(shouldEnterLastBook(config, "#/outline")).toBe(false);
    expect(shouldEnterLastBook(config, "#/preferences")).toBe(false);
  });

  it("未知 hash（回退书架）→ 视为书架路由，进概览", () => {
    expect(shouldEnterLastBook(config, "#/nope")).toBe(true);
  });
});

describe("首帧落点按工作区类型", () => {
  const forKind = (kind: WorkspaceKind): ProjectConfig => ({ ...config, kind });

  it("小说工作区：#/ 首帧 → #/overview（原行为）", () => {
    expect(shouldEnterLastBook(forKind("novel"), "#/")).toBe(true);
    expect(WORKSPACE_ENTRY_PATH.novel).toBe("/overview");
  });

  it("练习工作区：#/ 首帧 → #/practice", () => {
    expect(shouldEnterLastBook(forKind("practice"), "#/")).toBe(true);
    expect(WORKSPACE_ENTRY_PATH.practice).toBe("/practice");
  });
});

describe("defaultDeductionRailLayout", () => {
  it("默认不写像素宽度（用 max(280px, 中栏 1/3) 的 CSS 值）、收起态关", () => {
    expect(defaultDeductionRailLayout()).toEqual({ width: null, collapsed: false });
  });

  it("持久化 key 是唯一字面量（DESIGN.md `deduction-page`「宽度与收起」）", () => {
    expect(DEDUCTION_RAIL_STORAGE_KEY).toBe("ai-editor:deduction-rail");
  });
});

describe("parseDeductionRailLayout（防御解析）", () => {
  it.each([null, "", "not-json", "[]", "null", '"333"', "{}"])(
    "非法 / 空输入 %j → 默认",
    (raw) => {
      expect(parseDeductionRailLayout(raw)).toEqual(defaultDeductionRailLayout());
    },
  );

  it.each([
    ['{"collapsed":true}', { width: null, collapsed: true }],
    ['{"width":"333","collapsed":true}', { width: null, collapsed: true }],
    ['{"width":1e999}', { width: null, collapsed: false }],
  ])("width 缺失 / 非数值 / 非有限：%s", (raw, expected) => {
    expect(parseDeductionRailLayout(raw)).toEqual(expected);
  });

  it("越界宽度收敛到 [240, 480]、小数取整", () => {
    expect(parseDeductionRailLayout('{"width":100}').width).toBe(DEDUCTION_RAIL_MIN_WIDTH);
    expect(parseDeductionRailLayout('{"width":9999}').width).toBe(DEDUCTION_RAIL_MAX_WIDTH);
    expect(parseDeductionRailLayout('{"width":300.6}').width).toBe(301);
    expect(parseDeductionRailLayout('{"width":333}').width).toBe(333);
  });

  it.each([
    ['{"width":333,"collapsed":true}', true],
    ['{"width":333,"collapsed":"yes"}', false],
    ['{"width":333,"collapsed":1}', false],
    ['{"width":333}', false],
  ])("收起态仅严格 true 生效：%s", (raw, expected) => {
    expect(parseDeductionRailLayout(raw).collapsed).toBe(expected);
  });
});

describe("defaultOutlineRailLayout", () => {
  it("默认不写像素宽度（用 max(320px, 中栏 1/3) 的 CSS 值）、两档收起态都关", () => {
    expect(defaultOutlineRailLayout()).toEqual({
      width: null,
      collapsed: false,
      detailCollapsed: false,
    });
  });
});

describe("parseOutlineRailLayout（防御解析）", () => {
  it.each([null, "", "not-json", "[]", "null", '"333"', "{}"])(
    "非法 / 空输入 %j → 默认",
    (raw) => {
      expect(parseOutlineRailLayout(raw)).toEqual(defaultOutlineRailLayout());
    },
  );

  it.each([
    ['{"collapsed":true}', { width: null, collapsed: true, detailCollapsed: false }],
    ['{"width":"333","collapsed":true}', { width: null, collapsed: true, detailCollapsed: false }],
    ['{"width":1e999}', { width: null, collapsed: false, detailCollapsed: false }],
    ['{"width":333,"collapsed":true}', { width: 333, collapsed: true, detailCollapsed: false }],
  ])("width 缺失 / 非数值 / 非有限：%s", (raw, expected) => {
    expect(parseOutlineRailLayout(raw)).toEqual(expected);
  });

  it("越界宽度收敛到 [280, 600]、小数取整", () => {
    expect(parseOutlineRailLayout('{"width":120}').width).toBe(OUTLINE_RAIL_MIN_WIDTH);
    expect(parseOutlineRailLayout('{"width":9999}').width).toBe(OUTLINE_RAIL_MAX_WIDTH);
    expect(parseOutlineRailLayout('{"width":280.6}').width).toBe(281);
    expect(parseOutlineRailLayout('{"width":333}').width).toBe(333);
  });

  it.each([
    ["collapsed", '{"width":333,"collapsed":true}', true],
    ["collapsed", '{"width":333,"collapsed":"yes"}', false],
    ["collapsed", '{"width":333,"collapsed":1}', false],
    ["collapsed", '{"width":333}', false],
    ["detailCollapsed", '{"width":333,"detailCollapsed":true}', true],
    ["detailCollapsed", '{"width":333,"detailCollapsed":"yes"}', false],
    ["detailCollapsed", '{"width":333,"detailCollapsed":1}', false],
    ["detailCollapsed", '{"width":333}', false],
  ] as const)("%s 仅严格 true 生效：%s", (field, raw, expected) => {
    expect(parseOutlineRailLayout(raw)[field]).toBe(expected);
  });
});

describe("setting rail 常量", () => {
  it("localStorage key 与拖拽区间为契约值", () => {
    expect(SETTING_RAIL_KEY).toBe("ai-editor:setting-rail");
    expect(SETTING_RAIL_MIN).toBe(280);
    expect(SETTING_RAIL_MAX).toBe(720);
  });
});

describe("defaultSettingRailLayout", () => {
  it("默认不写像素宽度（用 CSS 的 max(320px, 中栏 1/2)）、两档都展开", () => {
    expect(defaultSettingRailLayout()).toEqual({
      width: null,
      collapsed: false,
      detailCollapsed: false,
    });
  });
});

describe("parseSettingRailLayout（防御解析）", () => {
  it.each([null, "", "not-json", "{", "[]", "null", "42", "true", '"333"'])(
    "非法 / 空输入 %j → 默认",
    (raw) => {
      expect(parseSettingRailLayout(raw)).toEqual(defaultSettingRailLayout());
    },
  );

  it.each([
    ['{"collapsed":true,"detailCollapsed":true}', { width: null, collapsed: true, detailCollapsed: true }],
    ['{"width":"333","collapsed":true}', { width: null, collapsed: true, detailCollapsed: false }],
    ['{"width":null}', { width: null, collapsed: false, detailCollapsed: false }],
    ['{"width":1e999}', { width: null, collapsed: false, detailCollapsed: false }],
  ])("width 缺失 / 非数值 / 非有限：%s", (raw, expected) => {
    expect(parseSettingRailLayout(raw)).toEqual(expected);
  });

  it("越界宽度收敛到 [280, 720]、小数取整", () => {
    expect(parseSettingRailLayout('{"width":120}').width).toBe(SETTING_RAIL_MIN);
    expect(parseSettingRailLayout('{"width":9999}').width).toBe(SETTING_RAIL_MAX);
    expect(parseSettingRailLayout('{"width":280.6}').width).toBe(281);
    expect(parseSettingRailLayout('{"width":333}').width).toBe(333);
  });

  it.each([
    ['{"collapsed":true,"detailCollapsed":true}', { collapsed: true, detailCollapsed: true }],
    ['{"collapsed":"yes","detailCollapsed":"yes"}', { collapsed: false, detailCollapsed: false }],
    ['{"collapsed":1,"detailCollapsed":0}', { collapsed: false, detailCollapsed: false }],
    ['{"width":333}', { collapsed: false, detailCollapsed: false }],
  ])("两档收起态仅严格 true 生效：%s", (raw, expected) => {
    expect(parseSettingRailLayout(raw)).toMatchObject(expected);
  });
});

describe("defaultWritingRailLayout", () => {
  it("默认 240px、两档均未收起", () => {
    expect(defaultWritingRailLayout()).toEqual({
      width: WRITING_RAIL_DEFAULT_WIDTH,
      collapsed: false,
      detailCollapsed: false,
    });
  });
});

describe("parseWritingRailLayout（防御解析）", () => {
  it.each([
    null,
    "",
    "not-json",
    "[]",
    "null",
    '"240"',
    "{}",
    '{"collapsed":true}',
    '{"width":"240","collapsed":true}',
    '{"width":1e999}',
  ])("非法 / 缺宽输入 %s → 默认", (raw) => {
    expect(parseWritingRailLayout(raw)).toEqual(defaultWritingRailLayout());
  });

  it("越界宽度收敛到 [200, 480]", () => {
    expect(parseWritingRailLayout('{"width":120}').width).toBe(WRITING_RAIL_MIN_WIDTH);
    expect(parseWritingRailLayout('{"width":9999}').width).toBe(WRITING_RAIL_MAX_WIDTH);
    expect(parseWritingRailLayout('{"width":200.6}').width).toBe(201);
    expect(parseWritingRailLayout('{"width":333}').width).toBe(333);
  });

  it.each([
    ['{"width":240,"collapsed":true}', true, false],
    ['{"width":240,"collapsed":"yes"}', false, false],
    ['{"width":240,"collapsed":1}', false, false],
    ['{"width":240}', false, false],
    ['{"width":240,"detailCollapsed":true}', false, true],
    ['{"width":240,"detailCollapsed":"yes"}', false, false],
    ['{"width":240,"detailCollapsed":1}', false, false],
  ])("收起态仅严格 true 生效（旧存储缺字段 = false）：%s", (raw, collapsed, detailCollapsed) => {
    const parsed = parseWritingRailLayout(raw);
    expect(parsed.collapsed).toBe(collapsed);
    expect(parsed.detailCollapsed).toBe(detailCollapsed);
  });
});

describe("中栏内部保底（正文最小宽 / 动态上限 / 让位回差）", () => {
  it("正文最小宽由中栏保底派生（同一把尺子，不另起数字）", () => {
    expect(WRITING_CONTENT_MIN_WIDTH).toBe(320);
    expect(WRITING_RAIL_YIELD_HYSTERESIS).toBe(24);
  });

  it("writingRailMaxWidth：中栏宽 − 正文最小宽，收敛到 [200, 480]", () => {
    expect(writingRailMaxWidth(null)).toBe(WRITING_RAIL_MAX_WIDTH);
    expect(writingRailMaxWidth(1000)).toBe(WRITING_RAIL_MAX_WIDTH);
    expect(writingRailMaxWidth(600)).toBe(280);
    expect(writingRailMaxWidth(400)).toBe(WRITING_RAIL_MIN_WIDTH);
  });

  it("resolveRailYield：可用宽 < 320 让位；已让位要 ≥ 320 + 24 才恢复（回差锁存）", () => {
    const base = { railWidth: 240, detailCollapsed: false };
    expect(resolveRailYield({ ...base, middleWidth: 596, yielded: false })).toBe(false);
    expect(resolveRailYield({ ...base, middleWidth: 560, yielded: false })).toBe(true);
    expect(resolveRailYield({ ...base, middleWidth: 576, yielded: true })).toBe(true);
    expect(resolveRailYield({ ...base, middleWidth: 596, yielded: true })).toBe(false);
  });

  it("未测到中栏宽 / 详情列收起（rail 吸收全宽）→ 永不让位", () => {
    expect(resolveRailYield({ middleWidth: null, railWidth: 240, detailCollapsed: false, yielded: false })).toBe(false);
    expect(resolveRailYield({ middleWidth: 300, railWidth: 240, detailCollapsed: true, yielded: false })).toBe(false);
  });
});

describe("parseHashRoute", () => {
  it("空 hash 解析为根路由", () => {
    expect(parseHashRoute("")).toEqual({ path: "/", segments: [], isFallback: false });
  });

  it("根 hash 解析为根路由", () => {
    expect(parseHashRoute("#/")).toEqual({ path: "/", segments: [], isFallback: false });
  });

  it("解析二级路由（大纲）", () => {
    expect(parseHashRoute("#/outline")).toEqual({
      path: "/outline",
      segments: ["outline"],
      isFallback: false,
    });
  });

  it("解析实体详情三级路由", () => {
    expect(parseHashRoute("#/entities/character/char-abc")).toEqual({
      path: "/entities/character/char-abc",
      segments: ["entities", "character", "char-abc"],
      isFallback: false,
    });
  });

  it("尾斜杠不产生空段", () => {
    expect(parseHashRoute("#/entities/character/")).toEqual({
      path: "/entities/character",
      segments: ["entities", "character"],
      isFallback: false,
    });
  });

  it("未知 hash 回退根路由", () => {
    const route = parseHashRoute("#/unknown-page");
    expect(route.isFallback).toBe(true);
    expect(route.path).toBe("/");
    expect(route.segments).toEqual([]);
  });

  it.each([
    ["#/characters", ["characters"]],
    ["#/characters/char-abc", ["characters", "char-abc"]],
    ["#/setting", ["setting"]],
    ["#/locations/set-abc", ["locations", "set-abc"]],
    ["#/relations", ["relations"]],
    ["#/hooks/hook-abc", ["hooks", "hook-abc"]],
    ["#/timepoints/tp-abc", ["timepoints", "tp-abc"]],
    ["#/preferences", ["preferences"]],
    ["#/debug", ["debug"]],
    ["#/overview", ["overview"]],
    ["#/writing", ["writing"]],
    ["#/writing/ch-1", ["writing", "ch-1"]],
    ["#/entities/character", ["entities", "character"]],
    ["#/settings", ["settings"]],
    ["#/practice", ["practice"]],
    ["#/practice/sample-1", ["practice", "sample-1"]],
    ["#/author", ["author"]],
    ["#/works", ["works"]],
    ["#/style", ["style"]],
    ["#/free", ["free"]],
    ["#/free/piece-1", ["free", "piece-1"]],
    ["#/deduction", ["deduction"]],
    ["#/deduction/session/dd-1", ["deduction", "session", "dd-1"]],
    ["#/deduction/draft/df-1", ["deduction", "draft", "df-1"]],
  ])("一级化新段解析 %s", (hash, segments) => {
    expect(parseHashRoute(hash)).toEqual({
      path: `/${(segments as string[]).join("/")}`,
      segments,
      isFallback: false,
    });
  });
});

  it("references 参考资料段解析（1 段列表 / 2 段详情）", () => {
    expect(parseHashRoute("#/references")).toEqual({ path: "/references", segments: ["references"], isFallback: false });
    expect(parseHashRoute("#/references/ref-abc")).toEqual({ path: "/references/ref-abc", segments: ["references", "ref-abc"], isFallback: false });
  });

  it("manuscript 章正文段解析（2 段 = #/manuscript/:chapterId）", () => {
    expect(parseHashRoute("#/manuscript/ch-1")).toEqual({
      path: "/manuscript/ch-1",
      segments: ["manuscript", "ch-1"],
      isFallback: false,
    });
    expect(parseHashRoute("#/manuscript").isFallback).toBe(false);
  });
