import { describe, expect, it } from "vitest";
import { ANNOTATION_QUOTE_MIN_MATCH_CHARS, type DeltaChange, type EntityDirectoryItem, type OutlineScene, type WritingStatsRes } from "@whispering233/ai-editor-shared";
import { findQuoteInBlock, normalizeWithIndex, quoteExistsInText } from "./annotation-anchor";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { chapterHeaderDensity, WRITING_HEADER_FOLD_MIN_WIDTH } from "./chapter-header";
import { describeChange, diffStateFields, formatDeltaValue, targetTypeLabel } from "./delta";
import { KNOWN_ROUTE_SEGMENTS } from "../hooks/use-route";
import { NAV_RAIL_BY_KIND, TRASH_ITEM } from "../components/nav/nav-items";
import { APP_TITLE, PAGE_LABELS, documentTitle, documentTitleForRoute, pageLabelFor } from "./document-title";
import { entityCardPosition, entitySummaryLines } from "./entity-card";
import { entityWordToId, toEntityMarkTargets } from "./entity-highlight";
import { CREATE_FIRST_FIELD, pageCount, SUMMARY_COLUMNS, summaryCellText } from "./entity-list";
import { entityDetailPath, entityListHost, entityListPath } from "./entity-paths";
import { clampQuery, FIND_MAX_MATCHES, FIND_MAX_QUERY_CHARS, findMatches, isEditorTarget, isFindShortcut, nextMatchIndex } from "./find-replace";
import type { SettingsLlmConfig } from "./api";
import { rollbackLlmConfig } from "./llm-config";
import { outlineChapter, outlineVolume } from "../test-fixtures";
import { matchOutlineNodes, OUTLINE_SEARCH_LIMIT } from "./outline-search";
import { OUTLINE_TAG_PREVIEW_LIMIT, outlineTagsFromData, previewOutlineTags } from "./outline-tags";
import { isEditableShortcutTarget, PANEL_SHORTCUT_KEY, panelShortcutFor } from "./panel-shortcuts";
import { buildRelationMetadataPayload, relationMetadataDraft } from "./relation-metadata";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { SAVE_SHORTCUT_KEY } from "./save-shortcut";
import { formatShortcutKey, isApplePlatform, SHORTCUTS } from "./shortcuts";
import { enterBehavior, moveArrayItem } from "./tags-editor";
import { collapseDiff, diffStats, diffTextRows, type DiffRow } from "./text-diff";
import { parseAncestorId, restoreEntityToast, restoreNodeToast } from "./trash";
import { defaultWritingGoalPreference } from "./writing-goal";
import { shouldRefreshProgress, WRITING_PROGRESS_REFRESH_MS, writingProgressMeta } from "./writing-progress";
import { WRITING_HEAT_THRESHOLDS } from "./writing-stats";
import { applyActivity, formatDuration, formatRate, MIN_RATE_WINDOW_MS, TYPING_ACTIVE_GAP_MS, type WritingSessionNumbers } from "./writing-session";

describe("findQuoteInBlock", () => {
  it("精确命中：给出块内区间，normalized = false", () => {
    expect(findQuoteInBlock("他推开门，风灌了进来。", "风灌了进来")).toEqual({
      from: 5,
      to: 10,
      normalized: false,
    });
  });

  it("空白不同（换行 / 空格）两个方向都命中，且区间映射回原文", () => {
    const squeeze = (value: string) => value.replace(/\s+/g, "");
    const text = "他推开门，\n风   灌了进来。";
    const hit = findQuoteInBlock(text, "风 灌了进来")!;
    expect(hit.normalized).toBe(true);
    expect(squeeze(text.slice(hit.from, hit.to))).toBe(squeeze("风 灌了进来"));
  });

  it("引文含换行而正文没有 → 同样归一命中", () => {
    const hit = findQuoteInBlock("落款是三个月前的日期。", "落款是\n三个月前")!;
    expect(hit.normalized).toBe(true);
    expect("落款是三个月前的日期。".slice(hit.from, hit.to)).toBe("落款是三个月前");
  });

  it("短于最小匹配长度的引文一律 null（太短会命中多处）", () => {
    const short = "甲".repeat(ANNOTATION_QUOTE_MIN_MATCH_CHARS - 1);
    expect(findQuoteInBlock(`开头${short}结尾`, short)).toBeNull();
    const ok = "甲".repeat(ANNOTATION_QUOTE_MIN_MATCH_CHARS);
    expect(findQuoteInBlock(`开头${ok}结尾`, ok)).not.toBeNull();
  });

  it("正文里确实没有 → null（不去模糊猜）", () => {
    expect(findQuoteInBlock("他推开门，风灌了进来。", "他推开门，雨灌了进来")).toBeNull();
  });
});

describe("normalizeWithIndex", () => {
  it("空白全部去掉，且索引表指回原文", () => {
    const { text, indexMap } = normalizeWithIndex("甲   乙\n丙");
    expect(text).toBe("甲乙丙");
    expect(indexMap).toEqual([0, 4, 6, 7]);
  });

  it("空串与纯空白：不产生前导空格", () => {
    expect(normalizeWithIndex("").text).toBe("");
    expect(normalizeWithIndex("   ").text).toBe("");
  });
});

describe("quoteExistsInText（抽屉 orphan 判定）", () => {
  it("在正文里 → true（精确或去空白归一后）", () => {
    expect(quoteExistsInText("他推开门，风灌了进来。", "风灌了进来")).toBe(true);
    expect(quoteExistsInText("他推开\n门，风灌了进来。", "他推开门")).toBe(true);
  });

  it("改过字 / 太短 → false（不进高亮，落 orphan 分组）", () => {
    expect(quoteExistsInText("他推开门，风灌了进来。", "他推开门，雨灌了进来")).toBe(false);
    expect(quoteExistsInText("他推开门", "他")).toBe(false);
  });
});

describe("chapterHeaderDensity", () => {
  it("未测到宽度（首帧）→ compact（宁可先少两枚，也不闪一帧裁切）", () => {
    expect(chapterHeaderDensity(null)).toBe("compact");
  });

  it("阈值两侧：340 = full，339 = compact（严格小于才折叠）", () => {
    expect(WRITING_HEADER_FOLD_MIN_WIDTH).toBe(340);
    expect(chapterHeaderDensity(WRITING_HEADER_FOLD_MIN_WIDTH)).toBe("full");
    expect(chapterHeaderDensity(WRITING_HEADER_FOLD_MIN_WIDTH - 1)).toBe("compact");
    expect(chapterHeaderDensity(2000)).toBe("full");
  });

  it("DESIGN.md 登记同值（改阈值必须同步文档）", () => {
    const design = readFileSync(
      new URL("../../../../docs/ui/DESIGN.md", import.meta.url),
      "utf8",
    );
    expect(design).toContain("`WRITING_HEADER_FOLD_MIN_WIDTH`（340");
  });
});

describe("describeChange（op/field/from→to 紧凑摘要）", () => {
  it("update：field from → to", () => {
    const c: DeltaChange = { field: "combat_power", op: "update", from: "100", to: "150" };
    expect(describeChange(c)).toBe("combat_power 100 → 150");
  });

  it("set：field = to（to 为数字）", () => {
    const c: DeltaChange = { field: "status", op: "set", to: "resolved" };
    expect(describeChange(c)).toBe("status = resolved");
  });

  it("add：field +value（value 优先，to 兜底）", () => {
    expect(describeChange({ field: "abilities", op: "add", value: "御剑" })).toBe(
      "abilities +御剑",
    );
    expect(describeChange({ field: "abilities", op: "add", to: "火球术" })).toBe(
      "abilities +火球术",
    );
  });

  it("remove：field -value", () => {
    expect(describeChange({ field: "abilities", op: "remove", value: "御剑" })).toBe(
      "abilities -御剑",
    );
  });

  it("null 值 → 「空」", () => {
    expect(describeChange({ field: "name", op: "update", from: null, to: "新名" })).toBe(
      "name 空 → 新名",
    );
  });
});

describe("formatDeltaValue", () => {
  it("null/undefined → 「空」", () => {
    expect(formatDeltaValue(null)).toBe("空");
    expect(formatDeltaValue(undefined)).toBe("空");
  });

  it("对象/数组 JSON 化", () => {
    expect(formatDeltaValue(["a", "b"])).toBe('["a","b"]');
  });

  it("字符串/数字原样", () => {
    expect(formatDeltaValue("150")).toBe("150");
    expect(formatDeltaValue(150)).toBe("150");
  });
});

describe("targetTypeLabel", () => {
  it("四类实体与大纲节点 → 中文", () => {
    expect(targetTypeLabel("character")).toBe("人物");
    expect(targetTypeLabel("setting")).toBe("设定");
    expect(targetTypeLabel("location")).toBe("地点");
    expect(targetTypeLabel("hook")).toBe("伏笔");
    expect(targetTypeLabel("outline_node")).toBe("大纲节点");
  });

  it("未知类型原样显示", () => {
    expect(targetTypeLabel("weird_type")).toBe("weird_type");
  });
});

describe("diffStateFields（compute state vs 当前 data）", () => {
  it("值变化 → 差异条目（有序，原 data 键序优先）", () => {
    const diffs = diffStateFields(
      { name: "张三", combat_power: 100, status: "active" },
      { name: "张三", combat_power: 850, status: "active" },
    );
    expect(diffs).toEqual([{ field: "combat_power", from: 100, to: 850 }]);
  });

  it("无差异 → 空数组", () => {
    expect(diffStateFields({ a: 1, b: ["x"] }, { a: 1, b: ["x"] })).toEqual([]);
  });

  it("计算态新增字段 → from undefined（展示「（无）」）", () => {
    const diffs = diffStateFields({ a: 1 }, { a: 1, b: 2 });
    expect(diffs).toEqual([{ field: "b", from: undefined, to: 2 }]);
  });

  it("当前态独有字段 → to undefined（展示「（已移除）」）", () => {
    const diffs = diffStateFields({ a: 1, b: 2 }, { a: 1 });
    expect(diffs).toEqual([{ field: "b", from: 2, to: undefined }]);
  });

  it("undefined 与缺失等价（null 归一比较）", () => {
    expect(diffStateFields({ a: undefined }, {})).toEqual([]);
    expect(diffStateFields({ a: null }, {})).toEqual([]);
  });
});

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

const viewport = { width: 1000, height: 800 };
const cardSize = { width: 280, height: 120 };

describe("entityCardPosition", () => {
  it("下方放得下 → below，left 对齐锚点", () => {
    expect(
      entityCardPosition({
        anchorRect: { left: 100, top: 100, width: 50, height: 20 },
        cardSize,
        viewport,
      }),
    ).toEqual({ top: 126, left: 100, placement: "below" });
  });

  it("下方放不下 → above", () => {
    expect(
      entityCardPosition({
        anchorRect: { left: 100, top: 700, width: 50, height: 20 },
        cardSize,
        viewport,
      }),
    ).toEqual({ top: 574, left: 100, placement: "above" });
  });

  it("左贴边 clamp 到 margin", () => {
    expect(
      entityCardPosition({
        anchorRect: { left: 2, top: 100, width: 50, height: 20 },
        cardSize,
        viewport,
      }).left,
    ).toBe(8);
  });

  it("右贴边 clamp 到视口内", () => {
    expect(
      entityCardPosition({
        anchorRect: { left: 900, top: 100, width: 50, height: 20 },
        cardSize,
        viewport,
      }).left,
    ).toBe(712);
  });
});

const item = (type: EntityDirectoryItem["type"], summary: Record<string, unknown>): EntityDirectoryItem => ({
  id: "x",
  type,
  name: "名字",
  summary,
  createdAt: "",
  updatedAt: "",
});

describe("entitySummaryLines", () => {
  it("人物：定位 / 简介 / 动机，空字段不出现", () => {
    expect(
      entitySummaryLines(item("character", { role: "主角", description: "剑客", motivation: "" })),
    ).toEqual([
      { label: "定位", value: "主角" },
      { label: "简介", value: "剑客" },
    ]);
  });

  it("设定：分类（数组用顿号）+ 简介", () => {
    expect(
      entitySummaryLines(item("setting", { tags: ["世界", "", "规则"], description: "纹路" })),
    ).toEqual([
      { label: "分类", value: "世界、规则" },
      { label: "简介", value: "纹路" },
    ]);
  });

  it("地点：类型 + 简介；空摘要 → []", () => {
    expect(entitySummaryLines(item("location", { type: "塔", description: "塔内无风" }))).toEqual([
      { label: "类型", value: "塔" },
      { label: "简介", value: "塔内无风" },
    ]);
    expect(entitySummaryLines(item("location", {}))).toEqual([]);
  });
});

describe("entity-highlight（隔离作用域）", () => {
const item = (id: string, name: string, alias?: string): EntityDirectoryItem => ({
  id,
  type: "character",
  name,
  alias,
  summary: {},
  createdAt: "",
  updatedAt: "",
});

describe("toEntityMarkTargets", () => {
  it("保留 name、alias 去空白；空 alias 不传", () => {
    expect(
      toEntityMarkTargets([item("c1", "温河清", "  阿河 "), item("c2", "苏初霁", "  ")]),
    ).toEqual([
      { id: "c1", name: "温河清", alias: "阿河" },
      { id: "c2", name: "苏初霁" },
    ]);
  });
});

describe("entityWordToId", () => {
  it("name + alias 都进映射；重复词先到先得（名录顺序 = id 升序）", () => {
    const map = entityWordToId([
      { id: "c1", name: "顾明", alias: "小明" },
      { id: "c2", name: "顾明远" },
      { id: "c3", name: "小明" },
    ]);
    expect(map.get("顾明")).toBe("c1");
    expect(map.get("顾明远")).toBe("c2");
    expect(map.get("小明")).toBe("c1");
  });
});
});

describe("pageCount（分页页数计算）", () => {
  it("total 0 → 1 页（空态仍显示「第 1 / 1 页」）", () => {
    expect(pageCount(0, 20)).toBe(1);
  });

  it("整除：total 恰为 limit 倍数", () => {
    expect(pageCount(20, 20)).toBe(1);
    expect(pageCount(40, 20)).toBe(2);
  });

  it("有余数：向上取整", () => {
    expect(pageCount(21, 20)).toBe(2);
    expect(pageCount(1, 20)).toBe(1);
  });
});

describe("SUMMARY_COLUMNS（摘要列配置——原型信息层级表）", () => {
  it("四类型都有列 1（character→role、setting→tags、location→type、hook→status）", () => {
    expect(SUMMARY_COLUMNS.character.key1).toBe("role");
    expect(SUMMARY_COLUMNS.setting.key1).toBe("tags");
    expect(SUMMARY_COLUMNS.location.key1).toBe("type");
    expect(SUMMARY_COLUMNS.hook.key1).toBe("status");
  });

  it("character 角色/性格/能力独立成列（用户修订）；hook 有列 2（payoff_timing）；setting 有列 3 描述；location 无列 2", () => {
    expect(SUMMARY_COLUMNS.character.key2).toBe("personality");
    expect(SUMMARY_COLUMNS.character.label2).toBe("性格");
    expect(SUMMARY_COLUMNS.character.key3).toBe("ability_panel");
    expect(SUMMARY_COLUMNS.character.label3).toBe("能力");
    expect(SUMMARY_COLUMNS.hook.key2).toBe("payoff_timing");
    expect(SUMMARY_COLUMNS.setting.key2).toBeUndefined();
    expect(SUMMARY_COLUMNS.setting.key3).toBe("description");
    expect(SUMMARY_COLUMNS.setting.label3).toBe("描述");
    expect(SUMMARY_COLUMNS.location.key2).toBeUndefined();
  });

  it("timepoint（时间标签点）：无专属摘要字段——空 key（摘要列渲染「—」占位）", () => {
    expect(SUMMARY_COLUMNS.timepoint.key1).toBe("");
    expect(SUMMARY_COLUMNS.timepoint.key2).toBeUndefined();
  });
});

describe("summaryCellText（摘要单元格文案）", () => {
  it("hook status 枚举 → 中文（planted → 已埋设）", () => {
    expect(summaryCellText("hook", "status", "planted")).toBe("已埋设");
    expect(summaryCellText("hook", "status", "progressing")).toBe("推进中");
    expect(summaryCellText("hook", "status", "resolved")).toBe("已回收");
    expect(summaryCellText("hook", "status", "abandoned")).toBe("已弃用");
  });

  it("hook payoff_timing 枚举 → 中文（slow_burn → 慢热）；未收录枚举原样显示", () => {
    expect(summaryCellText("hook", "payoff_timing", "slow_burn")).toBe("慢热");
    expect(summaryCellText("hook", "payoff_timing", "endgame")).toBe("终局");
    expect(summaryCellText("hook", "status", "custom_state")).toBe("custom_state");
  });

  it("非 hook 类型字符串原样；缺失/空值 → 「—」", () => {
    expect(summaryCellText("character", "role", "主角")).toBe("主角");
    expect(summaryCellText("setting", "tags", ["世界", "法则"])).toBe("世界、法则");
    expect(summaryCellText("setting", "tags", [])).toBe("—");
    expect(summaryCellText("character", "role", undefined)).toBe("—");
    expect(summaryCellText("character", "role", null)).toBe("—");
    expect(summaryCellText("character", "role", "")).toBe("—");
  });
});

describe("CREATE_FIRST_FIELD（创建对话框首字段配置——原型「name + 该类型首字段」）", () => {
  it("四类型都有首字段配置", () => {
    expect(CREATE_FIRST_FIELD.character.key).toBe("role");
    expect(CREATE_FIRST_FIELD.setting.key).toBe("tags");
    expect(CREATE_FIRST_FIELD.setting.input).toBe("tags");
    expect(CREATE_FIRST_FIELD.location.key).toBe("type");
    expect(CREATE_FIRST_FIELD.hook.key).toBe("status");
  });

  it("hook 用枚举下拉（status 受控枚举）；其余自由文本", () => {
    expect(CREATE_FIRST_FIELD.hook.input).toBe("select");
    expect(CREATE_FIRST_FIELD.hook.options).toEqual([
      "planted",
      "progressing",
      "resolved",
      "abandoned",
    ]);
    expect(CREATE_FIRST_FIELD.character.input).toBe("text");
  });

  it("timepoint（时间标签点）：空 key = 无 data 首字段（名称即时间标签文本）", () => {
    expect(CREATE_FIRST_FIELD.timepoint.key).toBe("");
  });
});

describe("entity-paths 一级化映射", () => {
  it("列表路径：人物/设定/地点 → 各自一级段", () => {
    expect(entityListPath("character")).toBe("/characters");
    expect(entityListPath("setting")).toBe("/setting");
    expect(entityListPath("location")).toBe("/locations");
  });

  it("详情路径：各类型落宿主段（event→timeline、reference→references 为宿主详情页）", () => {
    expect(entityDetailPath("character", "char-1")).toBe("/characters/char-1");
    expect(entityDetailPath("setting", "set-1")).toBe("/setting/set-1");
    expect(entityDetailPath("location", "loc-1")).toBe("/locations/loc-1");
    expect(entityDetailPath("hook", "hook-1")).toBe("/hooks/hook-1");
    expect(entityDetailPath("event", "ev-1")).toBe("/timeline/ev-1");
    expect(entityDetailPath("timepoint", "tp-1")).toBe("/timepoints/tp-1");
    expect(entityDetailPath("reference", "ref-1")).toBe("/references/ref-1");
  });

  it("宿主返回路径：有列表 → 列表；无列表（hook/event/timepoint）→ 富页宿主", () => {
    expect(entityListHost("character")).toBe("/characters");
    expect(entityListHost("setting")).toBe("/setting");
    expect(entityListHost("location")).toBe("/locations");
    expect(entityListHost("hook")).toBe("/hooks");
    expect(entityListHost("event")).toBe("/timeline");
    expect(entityListHost("timepoint")).toBe("/timeline");
  });
});

function targetIn(matches: boolean): { closest: (selector: string) => object | null } {
  return { closest: (selector) => (matches && selector === ".bn-container" ? {} : null) };
}

describe("isEditorTarget：接管面只认块编辑器", () => {
  it("命中 .bn-container 为真；null / 无命中为假", () => {
    expect(isEditorTarget(targetIn(true))).toBe(true);
    expect(isEditorTarget(targetIn(false))).toBe(false);
    expect(isEditorTarget(null)).toBe(false);
    expect(isEditorTarget(undefined)).toBe(false);
  });
});

describe("isFindShortcut：Ctrl/Cmd + F，且焦点在编辑器内", () => {
  const base = { key: "f", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };

  it("Ctrl 与 Meta 都算；编辑器外的 Ctrl+F 不接管（放行浏览器查找）", () => {
    expect(isFindShortcut({ ...base, ctrlKey: true, target: targetIn(true) })).toBe(true);
    expect(isFindShortcut({ ...base, metaKey: true, target: targetIn(true) })).toBe(true);
    expect(isFindShortcut({ ...base, ctrlKey: true, target: targetIn(false) })).toBe(false);
  });

  it("Alt / Shift 组合、其它主键、大小写变体", () => {
    expect(isFindShortcut({ ...base, ctrlKey: true, altKey: true, target: targetIn(true) })).toBe(false);
    expect(isFindShortcut({ ...base, ctrlKey: true, shiftKey: true, target: targetIn(true) })).toBe(false);
    expect(isFindShortcut({ ...base, key: "k", ctrlKey: true, target: targetIn(true) })).toBe(false);
    expect(isFindShortcut({ ...base, key: "F", ctrlKey: true, target: targetIn(true) })).toBe(true);
  });
});

describe("findMatches：块内纯文本匹配", () => {
  it("按出现顺序、不重叠；中文与大小写两态", () => {
    expect(findMatches("abc ABC abc", "abc")).toEqual([
      { from: 0, to: 3 },
      { from: 4, to: 7 },
      { from: 8, to: 11 },
    ]);
    expect(findMatches("abc ABC abc", "abc", { caseSensitive: true })).toEqual([
      { from: 0, to: 3 },
      { from: 8, to: 11 },
    ]);
    expect(findMatches("风灌进来，风又走了", "风")).toEqual([
      { from: 0, to: 1 },
      { from: 5, to: 6 },
    ]);
  });

  it("不重叠：aaa 里查 aa 只有一处", () => {
    expect(findMatches("aaa", "aa")).toEqual([{ from: 0, to: 2 }]);
  });

  it("正则元字符按字面量处理", () => {
    expect(findMatches("a.b axb", "a.b")).toEqual([{ from: 0, to: 3 }]);
    expect(findMatches("(测试) [x] *y*", "[x]")).toEqual([{ from: 5, to: 8 }]);
  });

  it("空查询 / 空文本 = 零命中；超上限截断", () => {
    expect(findMatches("", "a")).toEqual([]);
    expect(findMatches("abc", "")).toEqual([]);
    const many = "a".repeat(FIND_MAX_MATCHES + 5);
    expect(findMatches(many, "a")).toHaveLength(FIND_MAX_MATCHES);
  });

  it("clampQuery：只按上限截断，不 trim", () => {
    expect(clampQuery("  风  ")).toBe("  风  ");
    expect(clampQuery("x".repeat(FIND_MAX_QUERY_CHARS + 10))).toHaveLength(FIND_MAX_QUERY_CHARS);
  });
});

describe("nextMatchIndex：循环取下一处", () => {
  it("前后循环；越界 / 未选回落首尾", () => {
    expect(nextMatchIndex(0, 3, 1)).toBe(1);
    expect(nextMatchIndex(2, 3, 1)).toBe(0);
    expect(nextMatchIndex(0, 3, -1)).toBe(2);
    expect(nextMatchIndex(-1, 3, 1)).toBe(0);
    expect(nextMatchIndex(-1, 3, -1)).toBe(2);
    expect(nextMatchIndex(9, 3, 1)).toBe(0);
  });

  it("无命中返回 -1", () => {
    expect(nextMatchIndex(0, 0, 1)).toBe(-1);
    expect(nextMatchIndex(-1, 0, -1)).toBe(-1);
  });
});

const base: SettingsLlmConfig = {
  provider: "p1",
  model: "m1",
  thinkingLevel: "max",
  providers: [],
};

describe("rollbackLlmConfig（配置行失败回滚）", () => {
  it("model 失败：只写回 provider + model，思考强度保留界面当前值", () => {
    const current: SettingsLlmConfig = { ...base, provider: "p2", model: "m2", thinkingLevel: "low" };
    const fresh: SettingsLlmConfig = { ...base, provider: "p1", model: "m1", thinkingLevel: "max" };
    const next = rollbackLlmConfig("model", current, fresh);
    expect(next.provider).toBe("p1");
    expect(next.model).toBe("m1");
    expect(next.thinkingLevel).toBe("low");
  });

  it("thinking 失败：只写回 thinkingLevel，模型保留界面当前值", () => {
    const current: SettingsLlmConfig = { ...base, provider: "p2", model: "m2", thinkingLevel: "low" };
    const fresh: SettingsLlmConfig = { ...base, provider: "p1", model: "m1", thinkingLevel: "max" };
    const next = rollbackLlmConfig("thinking", current, fresh);
    expect(next.thinkingLevel).toBe("max");
    expect(next.provider).toBe("p2");
    expect(next.model).toBe("m2");
  });

  it("回读失败（调用方传写入前快照）：退回快照，而不是留在乐观值", () => {
    const prev: SettingsLlmConfig = { ...base, provider: "p1", model: "m1" };
    const current: SettingsLlmConfig = { ...base, provider: "p9", model: "m9" };
    const next = rollbackLlmConfig("model", current, prev);
    expect(next.provider).toBe("p1");
    expect(next.model).toBe("m1");
  });
});

function scene(id: string, title: string, extra: Partial<OutlineScene> = {}): OutlineScene {
  return { id, type: "scene", title, updatedAt: "t", ...extra };
}

const tree = [
  outlineVolume("vol-1", "第一卷 风起", [
    outlineChapter("ch-1", "雨夜相遇", { children: [scene("sc-1", "城门下的对峙")] }),
    outlineChapter("ch-2", "旧信", { children: [], summary: "主角读到父亲留下的信" }),
  ]),
  outlineVolume("vol-2", "第二卷 云涌", [outlineChapter("ch-3", "Chapter One", { children: [] })]),
];

describe("matchOutlineNodes", () => {
  it("按标题命中卷 / 章 / 场，结果按阅读序（树序）", () => {
    expect(matchOutlineNodes(tree, "风起").map((h) => h.id)).toEqual(["vol-1"]);
    expect(matchOutlineNodes(tree, "雨夜").map((h) => [h.id, h.type])).toEqual([
      ["ch-1", "chapter"],
    ]);
    expect(matchOutlineNodes(tree, "对峙").map((h) => [h.id, h.type])).toEqual([
      ["sc-1", "scene"],
    ]);
    expect(matchOutlineNodes(tree, "第").map((h) => h.id)).toEqual(["vol-1", "vol-2"]);
  });

  it("按摘要命中，field 标记为 summary（标题命中的节点不重复出现）", () => {
    expect(matchOutlineNodes(tree, "父亲")).toEqual([
      {
        id: "ch-2",
        type: "chapter",
        title: "旧信",
        field: "summary",
        path: ["vol-1", "ch-2"],
      },
    ]);
  });

  it("大小写不敏感", () => {
    expect(matchOutlineNodes(tree, "chapter one").map((h) => h.id)).toEqual(["ch-3"]);
    expect(matchOutlineNodes(tree, "CHAPTER ONE").map((h) => h.id)).toEqual(["ch-3"]);
  });

  it("空查询 / 纯空白 → 空数组（不显示命中列表）", () => {
    expect(matchOutlineNodes(tree, "")).toEqual([]);
    expect(matchOutlineNodes(tree, "   ")).toEqual([]);
  });

  it("跳过软删节点及其子树", () => {
    const withDeleted = [
      outlineVolume("vol-1", "第一卷", [
        outlineChapter("ch-1", "雨夜", { children: [], deleted: true }),
        outlineChapter("ch-2", "晴日", { children: [] }),
      ]),
      outlineVolume("vol-2", "第二卷", [], { deleted: true }),
    ];
    expect(matchOutlineNodes(withDeleted, "第").map((h) => h.id)).toEqual(["vol-1"]);
    expect(matchOutlineNodes(withDeleted, "雨夜")).toEqual([]);
    expect(matchOutlineNodes(withDeleted, "晴日").map((h) => h.id)).toEqual(["ch-2"]);
  });

  it("types 收窄：写作 rail 只要卷 / 章，画布只要章", () => {
    expect(matchOutlineNodes(tree, "对峙", { types: ["volume", "chapter"] })).toEqual([]);
    expect(matchOutlineNodes(tree, "对峙", { types: ["chapter", "scene"] }).map((h) => h.id)).toEqual([
      "sc-1",
    ]);
    expect(matchOutlineNodes(tree, "雨夜", { types: ["chapter"] }).map((h) => h.id)).toEqual(["ch-1"]);
  });

  it("path 含祖先链与自身（跳转时据此展开折叠祖先）", () => {
    const hit = matchOutlineNodes(tree, "对峙")[0]!;
    expect(hit.path).toEqual(["vol-1", "ch-1", "sc-1"]);
  });

  it("命中上限常量是 UI 约定（纯函数返回全部命中）", () => {
    expect(OUTLINE_SEARCH_LIMIT).toBe(8);
    expect(matchOutlineNodes(tree, "第").length).toBeLessThan(OUTLINE_SEARCH_LIMIT);
  });
});

describe("outlineTagsFromData", () => {
  it("无 data / data 无 tags / tags 非数组 → []", () => {
    expect(outlineTagsFromData(undefined)).toEqual([]);
    expect(outlineTagsFromData(null)).toEqual([]);
    expect(outlineTagsFromData({})).toEqual([]);
    expect(outlineTagsFromData({ tags: "复仇" })).toEqual([]);
    expect(outlineTagsFromData({ tags: { 0: "复仇" } })).toEqual([]);
  });

  it("只留非空字符串：非字符串元素与空串丢弃，不改写 / 不去重", () => {
    expect(outlineTagsFromData({ tags: ["复仇", "", 42, null, " 成长线 ", "复仇"] })).toEqual([
      "复仇",
      " 成长线 ",
      "复仇",
    ]);
  });
});

describe("previewOutlineTags", () => {
  it("0 / 1 / 2 个：全部可见、无溢出", () => {
    expect(previewOutlineTags([])).toEqual({ visible: [], overflow: 0 });
    expect(previewOutlineTags(["a"])).toEqual({ visible: ["a"], overflow: 0 });
    expect(previewOutlineTags(["a", "b"])).toEqual({ visible: ["a", "b"], overflow: 0 });
  });

  it(`${OUTLINE_TAG_PREVIEW_LIMIT} 个以上：只给前 ${OUTLINE_TAG_PREVIEW_LIMIT} 个 + 溢出计数`, () => {
    expect(previewOutlineTags(["a", "b", "c"])).toEqual({ visible: ["a", "b"], overflow: 1 });
    expect(previewOutlineTags(["a", "b", "c", "d", "e"])).toEqual({
      visible: ["a", "b"],
      overflow: 3,
    });
  });
});

const plainTarget = { closest: () => null };
const editableTarget = { closest: (selector: string) => ({ selector }) };

const key = (over: Partial<Parameters<typeof panelShortcutFor>[0]> = {}) => ({
  key: PANEL_SHORTCUT_KEY,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  target: plainTarget,
  ...over,
});

describe("panelShortcutFor", () => {
  it("Ctrl+B = 左栏、Cmd+B = 左栏、大写 B 同样命中", () => {
    expect(panelShortcutFor(key({ ctrlKey: true }))).toBe("sidebar");
    expect(panelShortcutFor(key({ metaKey: true }))).toBe("sidebar");
    expect(panelShortcutFor(key({ ctrlKey: true, key: "B" }))).toBe("sidebar");
  });

  it("Ctrl+Shift+B / Cmd+Shift+B = 右栏", () => {
    expect(panelShortcutFor(key({ ctrlKey: true, shiftKey: true }))).toBe("chat");
    expect(panelShortcutFor(key({ metaKey: true, shiftKey: true }))).toBe("chat");
  });

  it("Alt 组合、无修饰键、非 b 键、非 ctrl/cmd 均不命中", () => {
    expect(panelShortcutFor(key({ ctrlKey: true, altKey: true }))).toBeNull();
    expect(panelShortcutFor(key({ metaKey: true, altKey: true, shiftKey: true }))).toBeNull();
    expect(panelShortcutFor(key())).toBeNull();
    expect(panelShortcutFor(key({ ctrlKey: true, key: "n" }))).toBeNull();
  });

  it("可编辑区内不抢键（块编辑器 Mod+B 保持加粗）；普通目标照常命中", () => {
    expect(panelShortcutFor(key({ ctrlKey: true, target: editableTarget }))).toBeNull();
    expect(panelShortcutFor(key({ metaKey: true, target: null }))).toBe("sidebar");
  });

  it("isEditableShortcutTarget：命中返回真，未命中 / 无目标返回假", () => {
    expect(isEditableShortcutTarget(editableTarget)).toBe(true);
    expect(isEditableShortcutTarget(plainTarget)).toBe(false);
    expect(isEditableShortcutTarget(null)).toBe(false);
    expect(isEditableShortcutTarget(undefined)).toBe(false);
  });

  it("目标选择器覆盖 input / textarea / contenteditable", () => {
    let seen = "";
    isEditableShortcutTarget({ closest: (selector) => (seen = selector) });
    expect(seen).toContain("input");
    expect(seen).toContain("textarea");
    expect(seen).toContain("[contenteditable='true']");
  });
});

describe("buildRelationMetadataPayload", () => {
  it("保留 base 里的其它键（自由袋未被收走）", () => {
    expect(
      buildRelationMetadataPayload(
        { label: "旧标签", description: "旧说明", style: "dashed", weight: 2 },
        { label: "师徒反目", description: "第一次交锋" },
      ),
    ).toEqual({ label: "师徒反目", description: "第一次交锋", style: "dashed", weight: 2 });
  });

  it("label / description 各自 trim", () => {
    expect(
      buildRelationMetadataPayload(undefined, { label: "  主公  ", description: "  誓约\n" }),
    ).toEqual({ label: "主公", description: "誓约" });
  });

  it("空串原样发（删键口径属服务端 normalizeRelationMetadata）", () => {
    expect(buildRelationMetadataPayload({}, { label: "", description: "  " })).toEqual({
      label: "",
      description: "",
    });
  });

  it("base 为 undefined → 只含两个约定键", () => {
    expect(buildRelationMetadataPayload(undefined, { label: "a", description: "b" })).toEqual({
      label: "a",
      description: "b",
    });
  });
});

describe("relationMetadataDraft", () => {
  it("缺键 / 非字符串值 → 空串", () => {
    expect(relationMetadataDraft(undefined)).toEqual({ label: "", description: "" });
    expect(relationMetadataDraft({ label: 42, description: null })).toEqual({
      label: "",
      description: "",
    });
  });

  it("存量值原样回填", () => {
    expect(relationMetadataDraft({ label: "师徒", description: "反目" })).toEqual({
      label: "师徒",
      description: "反目",
    });
  });
});

const SRC = fileURLToPath(new URL("..", import.meta.url));
const DIALOG = "components/entity/create-relation-dialog.tsx";

function sourceFiles(dir: string = SRC): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full));
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry) || /\.test\.(ts|tsx)$/.test(entry)) continue;
    out.push({ path: relative(SRC, full).split(sep).join("/"), text: readFileSync(full, "utf8") });
  }
  return out;
}

function code(text: string): string {
  return text
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join("\n");
}

const FILES = sourceFiles();

describe("关系提交接线（源码扫描）", () => {
  it("建立关联对话框调用 relationSubmitError（提交判定唯一入口）", () => {
    const dialog = FILES.find((file) => file.path === DIALOG);
    expect(dialog, `${DIALOG} 不存在`).toBeDefined();
    expect(code(dialog!.text)).toContain("relationSubmitError(");
  });

  it("relationTypeSyntaxError 调用点只在 lib/relation-types.ts（对话框不自己查语法）", () => {
    const callers = FILES.filter((file) => code(file.text).includes("relationTypeSyntaxError(")).map(
      (file) => file.path,
    );
    expect(callers).toEqual(["lib/relation-types.ts"]);
  });
});

describe("isApplePlatform", () => {
  it("Mac / iPhone / iPad 命中；Windows / Linux / 空串不命中", () => {
    expect(isApplePlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe(true);
    expect(isApplePlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBe(true);
    expect(isApplePlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe(false);
    expect(isApplePlatform("Mozilla/5.0 (X11; Linux x86_64)")).toBe(false);
    expect(isApplePlatform("")).toBe(false);
  });
});

describe("formatShortcutKey", () => {
  it("Apple = ⌘，其余 = Ctrl；主键大写", () => {
    expect(formatShortcutKey("s", false)).toBe("Ctrl + S");
    expect(formatShortcutKey("s", true)).toBe("⌘ + S");
  });

  it("界面缩放的符号键原样保留（大小写不变形）", () => {
    expect(formatShortcutKey("=", false)).toBe("Ctrl + =");
    expect(formatShortcutKey("=", true)).toBe("⌘ + =");
  });
});

describe("快捷键清单", () => {
  it("保存项的键位引用真实绑定常量（清单与绑定不允许各写一份字面量）", () => {
    const save = SHORTCUTS.find((item) => item.id === "save");
    expect(save).toBeDefined();
    expect(save?.key).toBe(SAVE_SHORTCUT_KEY);
    expect(save?.description).not.toBe("");
  });

  it("id 唯一（React key 与测试定位都依赖它）", () => {
    const ids = SHORTCUTS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("界面缩放三条登记为 desktopOnly，且文案为契约值", () => {
    const zoom = SHORTCUTS.filter((item) => item.desktopOnly === true);
    expect(zoom.map((item) => [item.id, item.key, item.description])).toEqual([
      ["zoom-in", "=", "放大界面"],
      ["zoom-out", "-", "缩小界面"],
      ["zoom-reset", "0", "界面缩放恢复 100%"],
    ]);
  });

  it("界面缩放三条排在整栏快捷键之后（顺序 = 展示序）", () => {
    const ids = SHORTCUTS.map((item) => item.id);
    const firstZoomIndex = Math.min(
      ids.indexOf("zoom-in"),
      ids.indexOf("zoom-out"),
      ids.indexOf("zoom-reset"),
    );
    expect(ids.indexOf("toggle-chat")).toBeLessThan(firstZoomIndex);
    expect(firstZoomIndex).toBe(ids.length - 3);
  });
});

describe("enterBehavior（标签行内回车行为决策——M1「输入后回车添加下一项」）", () => {
  it("非末行：不追加，聚焦下一行", () => {
    expect(enterBehavior(["a", "b", "c"], 0)).toEqual({ append: false, focusIndex: 1 });
    expect(enterBehavior(["a", "b", "c"], 1)).toEqual({ append: false, focusIndex: 2 });
  });

  it("末行且当前值非空：追加空行并聚焦新行", () => {
    expect(enterBehavior(["a", "b"], 1)).toEqual({ append: true, focusIndex: 2 });
    expect(enterBehavior(["规则一"], 0)).toEqual({ append: true, focusIndex: 1 });
    expect(enterBehavior(["a", "   "], 1)).toBeNull();
  });

  it("末行且当前值为空：无操作（防空行跑马灯）", () => {
    expect(enterBehavior(["a", ""], 1)).toBeNull();
    expect(enterBehavior([""], 0)).toBeNull();
  });

  it("边界防御：下标越界 / 空数组 → null", () => {
    expect(enterBehavior([], 0)).toBeNull();
    expect(enterBehavior(["a"], -1)).toBeNull();
    expect(enterBehavior(["a"], 2)).toBeNull();
  });
});

describe("moveArrayItem（拖拽排序数组移动——M3）", () => {
  it("向后移：0 → 2", () => {
    expect(moveArrayItem(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
  });

  it("向前移：3 → 1", () => {
    expect(moveArrayItem(["a", "b", "c", "d"], 3, 1)).toEqual(["a", "d", "b", "c"]);
  });

  it("原地放下（from === to）：顺序不变，返回副本", () => {
    const src = ["规则一", "规则二"];
    expect(moveArrayItem(src, 1, 1)).toEqual(src);
    expect(moveArrayItem(src, 1, 1)).not.toBe(src);
  });

  it("下标越界：防御返回副本不抛错", () => {
    expect(moveArrayItem(["a"], -1, 0)).toEqual(["a"]);
    expect(moveArrayItem(["a"], 0, 5)).toEqual(["a"]);
    expect(moveArrayItem([], 0, 0)).toEqual([]);
  });

  it("单元素：原地放下不变", () => {
    expect(moveArrayItem(["x"], 0, 0)).toEqual(["x"]);
  });
});

const kinds = (rows: readonly DiffRow[]): string => rows.map((row) => row.type).join(",");

const changedText = (row: DiffRow): string =>
  row.segments.filter((segment) => segment.changed).map((segment) => segment.text).join("");

describe("diffTextRows · 行级差异", () => {
  it("两段相同 → 全是 same，没有增删", () => {
    const rows = diffTextRows("第一行\n第二行", "第一行\n第二行");
    expect(kinds(rows)).toBe("same,same");
    expect(diffStats(rows)).toEqual({ added: 0, removed: 0, same: 2 });
  });

  it("末尾新增一行 → 一个 add（行序保持先删后增）", () => {
    const rows = diffTextRows("甲", "甲\n乙");
    expect(kinds(rows)).toBe("same,add");
    expect(rows[1]!.text).toBe("乙");
  });

  it("删除一行 → 一个 del", () => {
    const rows = diffTextRows("甲\n乙", "甲");
    expect(kinds(rows)).toBe("same,del");
    expect(rows[1]!.text).toBe("乙");
  });

  it("空内置 → 全文都是 add（首次自定义的真实形态）", () => {
    const rows = diffTextRows("", "甲\n乙");
    expect(kinds(rows)).toBe("add,add");
    for (const row of rows) expect(row.segments).toEqual([]);
  });
});

describe("diffTextRows · 字符级分段", () => {
  it("改一行中间几个字：删除行与新增行配对，只有改动的字符被标出来", () => {
    const builtin = "5. 只依据注入的事实：光标前正文与章摘要。";
    const custom = "5. 只依据注入的事实：光标前正文与章摘要，外加实体名录。";
    const rows = diffTextRows(builtin, custom);
    expect(kinds(rows)).toBe("del,add");
    const [removed, added] = rows;
    expect(changedText(added!)).toContain("外加实体名录");
    expect(removed!.segments.some((segment) => !segment.changed && segment.text.includes("只依据注入的事实"))).toBe(true);
    expect(changedText(removed!)).toBe("");
  });

  it("删除块比新增块长时，多出来的删除行没有配对分段（不猜）", () => {
    const rows = diffTextRows("甲\n乙\n丙", "甲\n丙X");
    expect(kinds(rows)).toBe("same,del,del,add");
    expect(rows[1]!.segments.length).toBeGreaterThan(0);
    expect(rows[2]!.segments).toEqual([]);
  });

  it("`same` 行不带分段（整行未变，不需要端点标记）", () => {
    const rows = diffTextRows("甲\n乙", "甲\n丙");
    expect(rows[0]!.segments).toEqual([]);
  });
});

describe("collapseDiff · 未变段折叠", () => {
  const same = (text: string): DiffRow => ({ type: "same", text, segments: [] });
  const add = (text: string): DiffRow => ({ type: "add", text, segments: [] });

  it("连续未变行超过 2×context+1 时只留首尾各 context 行，中间给 gap", () => {
    const rows = [add("改"), ...Array.from({ length: 5 }, (_, index) => same(`未变${index}`)), add("再改")];
    const items = collapseDiff(rows, 1);
    expect(items.map((item) => (item.type === "gap" ? `gap:${item.count}` : item.row.type)).join(",")).toBe(
      "add,same,gap:3,same,add",
    );
  });

  it("未变段不长于 2×context+1 时不折叠（短上下文留着更好读）", () => {
    const rows = [add("改"), same("未变1"), same("未变2"), same("未变3"), add("再改")];
    const items = collapseDiff(rows, 1);
    expect(items.every((item) => item.type === "row")).toBe(true);
    expect(items).toHaveLength(5);
  });

  it("整份都是未变行（与内置一致）：全留下、不出 gap", () => {
    const rows = [same("甲"), same("乙")];
    expect(collapseDiff(rows, 1).every((item) => item.type === "row")).toBe(true);
  });
});

describe("restoreEntityToast（还原实体 toast 文案，计数 0 省略）", () => {
  it("关系与变更记录均为 0 → 仅「已还原」", () => {
    expect(restoreEntityToast(0, 0)).toBe("已还原");
  });

  it("单侧计数 → 只含对应部分", () => {
    expect(restoreEntityToast(3, 0)).toBe("已还原，连带恢复 3 条关系");
    expect(restoreEntityToast(0, 2)).toBe("已还原，连带恢复 2 条变更记录");
  });

  it("双侧计数 → 顿号连接", () => {
    expect(restoreEntityToast(3, 2)).toBe("已还原，连带恢复 3 条关系、2 条变更记录");
  });
});

describe("restoreNodeToast（还原节点 toast 文案，子节点 0 省略）", () => {
  it("无子节点 → 「已还原」", () => {
    expect(restoreNodeToast(0)).toBe("已还原");
  });

  it("有子节点 → 含计数", () => {
    expect(restoreNodeToast(5)).toBe("已还原（含 5 个子节点）");
  });
});

describe("parseAncestorId（409 OUTLINE_ANCESTOR_DELETED message → 祖先 id）", () => {
  it("服务端标准格式 → 提取 id（卷/章/场前缀均可）", () => {
    expect(parseAncestorId("存在软删祖先 ch-3，请先还原祖先再还原本节点")).toBe("ch-3");
    expect(parseAncestorId("存在软删祖先 vol-1，请先还原祖先再还原本节点")).toBe("vol-1");
    expect(parseAncestorId("存在软删祖先 sc-42，请先还原祖先再还原本节点")).toBe("sc-42");
  });

  it("格式变化（解析失败）→ null（页面降级为纯提示无快捷按钮）", () => {
    expect(parseAncestorId("上级节点已在回收站")).toBeNull();
    expect(parseAncestorId("")).toBeNull();
  });
});

const TODAY = "2026-11-16";
const GOAL = WRITING_HEAT_THRESHOLDS[1];

function stats(days: Array<{ date: string; chars: number }>): WritingStatsRes {
  return {
    today: TODAY,
    totalChars: days.reduce((sum, entry) => sum + entry.chars, 0),
    totalDays: days.length,
    days,
  };
}

const preference = (patch: Partial<ReturnType<typeof defaultWritingGoalPreference>> = {}) => ({
  ...defaultWritingGoalPreference(),
  goal: GOAL,
  ...patch,
});

describe("刷新节流", () => {
  it("从未拉过 → 刷新", () => {
    expect(shouldRefreshProgress(null, 1_000)).toBe(true);
  });

  it("窗口内 → 不刷新（含窗口前一毫秒）；恰到窗口 → 刷新", () => {
    const last = 10_000;
    expect(shouldRefreshProgress(last, last)).toBe(false);
    expect(shouldRefreshProgress(last, last + WRITING_PROGRESS_REFRESH_MS - 1)).toBe(false);
    expect(shouldRefreshProgress(last, last + WRITING_PROGRESS_REFRESH_MS)).toBe(true);
    expect(shouldRefreshProgress(last, last + WRITING_PROGRESS_REFRESH_MS * 3)).toBe(true);
  });

  it("时钟回拨（now 早于上次）按窗口内处理", () => {
    expect(shouldRefreshProgress(10_000, 9_000)).toBe(false);
  });
});

describe("元信息行文案", () => {
  it("未达标 → 今日已写 / 目标 + 连续天数，reached = false", () => {
    expect(writingProgressMeta(stats([{ date: TODAY, chars: GOAL - 1 }]), preference())).toEqual({
      text: `今日 ${GOAL - 1} / ${GOAL} 字 · 连续 0 天`,
      reached: false,
    });
  });

  it("恰好达标 → reached，连续天数从今天算起", () => {
    const days = [
      { date: "2026-11-14", chars: GOAL },
      { date: "2026-11-15", chars: GOAL },
      { date: TODAY, chars: GOAL },
    ];
    expect(writingProgressMeta(stats(days), preference())).toEqual({
      text: `今日 ${GOAL} / ${GOAL} 字 · 连续 3 天`,
      reached: true,
    });
  });

  it("数字走 formatChars（千分位），目标与字数同源格式化", () => {
    const goal = 1000;
    const meta = writingProgressMeta(stats([{ date: TODAY, chars: 1234 }]), preference({ goal }));
    expect(meta?.text).toBe("今日 1,234 / 1,000 字 · 连续 1 天");
  });

  it("目标关闭 → null（整行不渲染）", () => {
    expect(
      writingProgressMeta(stats([{ date: TODAY, chars: GOAL }]), preference({ enabled: false })),
    ).toBeNull();
  });

  it("无数据（days 为空）→ null", () => {
    expect(writingProgressMeta(stats([]), preference())).toBeNull();
  });

  it("未打开项目 / 拉取失败（数据为 null）→ null", () => {
    expect(writingProgressMeta(null, preference())).toBeNull();
  });
});

const idle: WritingSessionNumbers = { chars: 0, typingMs: 0, lastEditAt: null };

describe("applyActivity", () => {
  it("正增量计入字数；首次变更（无上次时刻）不计码字时间", () => {
    const state = applyActivity(idle, 12, 1_000);
    expect(state).toEqual({ chars: 12, typingMs: 0, lastEditAt: 1_000 });
  });

  it("负增量不扣字数，但仍推进最后变更时刻（删除也重置空闲时间）", () => {
    const state = applyActivity({ chars: 120, typingMs: 2_000, lastEditAt: 1_000 }, -30, 4_000);
    expect(state.chars).toBe(120);
    expect(state.lastEditAt).toBe(4_000);
    expect(state.typingMs).toBe(5_000);
  });

  it("间隔超阈值不计入码字时间（离开后重新起算）", () => {
    const state = applyActivity(
      { chars: 10, typingMs: 500, lastEditAt: 1_000 },
      1,
      1_000 + TYPING_ACTIVE_GAP_MS + 1,
    );
    expect(state.typingMs).toBe(500);
  });

  it("精确边界：间隔 = 阈值计入，阈值 + 1 不计", () => {
    const atThreshold = applyActivity(
      { chars: 10, typingMs: 500, lastEditAt: 1_000 },
      1,
      1_000 + TYPING_ACTIVE_GAP_MS,
    );
    expect(atThreshold.typingMs).toBe(500 + TYPING_ACTIVE_GAP_MS);
  });

  it("时钟回拨（now 小于上次时刻）不计负间隔", () => {
    const state = applyActivity({ chars: 5, typingMs: 700, lastEditAt: 2_000 }, 1, 1_500);
    expect(state.typingMs).toBe(700);
  });
});

describe("formatRate", () => {
  it("窗口短于阈值 → —（含恰好差 1ms）", () => {
    expect(formatRate(100, MIN_RATE_WINDOW_MS - 1)).toBe("—");
  });

  it("窗口 = 阈值即可算，四舍五入 + 千分位", () => {
    expect(formatRate(10, MIN_RATE_WINDOW_MS)).toBe("7,200");
    expect(formatRate(1_234, 3_600_000)).toBe("1,234");
    expect(formatRate(0, 60_000)).toBe("0");
  });
});

describe("formatDuration", () => {
  it("HH:MM:SS", () => {
    expect(formatDuration(0)).toBe("00:00:00");
    expect(formatDuration(61_000)).toBe("00:01:01");
    expect(formatDuration(3_661_000)).toBe("01:01:01");
    expect(formatDuration(100 * 3_600_000)).toBe("100:00:00");
  });

  it("负数按 0（时钟回拨不出现负时长）", () => {
    expect(formatDuration(-5_000)).toBe("00:00:00");
  });
});
