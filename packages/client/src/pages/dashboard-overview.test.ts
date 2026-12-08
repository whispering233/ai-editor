// 项目概览页（`#/overview`）结构守卫（2026-12 重做）：
// 单栅格 bento（故事卡 hero + 右列 + 栅格外状态行）、页头常驻与「继续写作」、故事卡草稿的保存 /
// 离开守卫、页内出口先确认、大纲带统计口径。
//
// 为什么扫源码不 SSR：Dashboard 的数据来自 zustand store（SSR 拿不到），且布局契约是**类名与接线**
// 而不是渲染文本；派生口径本身由 `lib/overview.test.ts` 覆盖，这里只钉住「页面确实用了那一份口径 +
// 结构不被改回去」。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OVERVIEW_THREE_COLUMN_MIN_WIDTH } from "../lib/overview";

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");

const dashboard = read("./Dashboard.tsx");
const overviewLib = read("../lib/overview.ts");
const storyCard = read("../components/overview/story-card.tsx");
const continueCard = read("../components/overview/continue-writing-card.tsx");
const sessionsCard = read("../components/overview/recent-sessions-card.tsx");
const statusRow = read("../components/overview/status-row.tsx");
const guardedExit = read("../components/overview/guarded-exit.ts");

describe("概览页的栅格（单栅格 bento）", () => {
  it("一套容器栅格：`@min-[460px]:grid-cols-3` + 故事卡 `col-span-2` + 右列 `col-span-1`", () => {
    const bp = `@min-[${OVERVIEW_THREE_COLUMN_MIN_WIDTH}px]`;
    expect(dashboard).toContain("@container");
    expect(dashboard).toContain(`${bp}:grid-cols-3`);
    expect(dashboard).toContain(`${bp}:col-span-2`);
    expect(dashboard).toContain(`${bp}:col-span-1`);
    // 旧的两列布局（右侧留空的根因）不得回退；视口断点也不得回退（聊天展开时中栏只有 ~309px）
    expect(dashboard).not.toContain("lg:grid-cols-3");
    expect(dashboard).not.toContain("lg:grid-cols-2");
  });

  it("底部状态行在栅格之外（不占 col-span），条目来自 overviewStatusItems", () => {
    expect(statusRow).toContain('items.join(" · ")');
    expect(dashboard).toContain("<OverviewStatusRow items={statusItems} />");
    expect(dashboard).toContain("overviewStatusItems({");
    expect(dashboard).not.toContain("col-span-3");
  });

  it("故事卡是唯一 hero：跨列卡只有它一张（不存在第二处 col-span-2）", () => {
    expect(dashboard.match(/@min-\[\d+px\]:col-span-2/g)).toHaveLength(1);
  });
});

describe("页头常驻 + 继续写作", () => {
  it("页头固定、只有内容区滚动（section + 内层 overflow-y-auto）", () => {
    expect(dashboard).toContain('className="flex h-full min-h-0 flex-col"');
    expect(dashboard).toContain("flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto");
  });

  it("页头 action = 「继续写作」，目标解析单源 = resolveWritingTarget（null 时 disabled）", () => {
    expect(dashboard).toContain("继续写作");
    expect(dashboard).toContain("disabled={writingChapter === null}");
    expect(dashboard).toContain('title={writingChapter === null ? "还没有可继续的章" : undefined}');
    // 目标不是页面自己拼的：单源在 lib/overview.ts，后者只经 resolveWritingTarget 解析
    expect(overviewLib).toContain('from "./writing"');
    expect(overviewLib.match(/resolveWritingTarget\(/g)).toHaveLength(1);
    expect(dashboard).toContain("continueWritingInfo(outline, readLastOpenedChapter(config.id))");
  });
});

describe("旧的四张计数大卡与「项目信息」卡已删", () => {
  it("没有项目信息 / 创作要素 / 大纲概览三块", () => {
    expect(dashboard).not.toContain('title="项目信息"');
    expect(dashboard).not.toContain('title="创作要素"');
    expect(dashboard).not.toContain('title="大纲概览"');
    // 概览不再用区块卡（故事卡 / 右列两卡都在 components/overview 里）
    expect(dashboard).not.toContain("SectionCard");
    // 实体卡原来的跳转列表也不再需要
    expect(dashboard).not.toContain("entityListHost");
  });

  it("计数仍走既有请求（四个 listEntities 并行，不新增端点），只喂状态行", () => {
    expect(dashboard).toContain("OVERVIEW_ENTITY_ORDER.map(");
    expect(dashboard).toContain("listEntities(type, { limit: 1 })");
    expect(overviewLib).toContain(
      'OVERVIEW_ENTITY_ORDER: readonly EntityType[] = [\n  "character",\n  "setting",\n  "location",\n  "hook",\n]',
    );
  });
});

describe("大纲要带统计（章字数）", () => {
  it("首拉 / 刷新 / 补拉都是 withMetadata（否则「继续写作」的字数永远没有）", () => {
    expect(dashboard.match(/loadOutline\(\{ withMetadata: true \}\)/g)).toHaveLength(3);
    expect(dashboard).toContain("outlineWithMetadata");
  });
});

describe("故事卡：只发变更键 + 草稿守卫", () => {
  it("保存走 storyPatch（只带变更键），请求体经 store 的 updateConfig", () => {
    expect(storyCard).toContain("storyPatch(baseline, draft)");
    expect(storyCard).toContain("updateConfig(patch)");
    expect(storyCard).not.toContain("updateProjectConfig(");
  });

  it("dirty 时：卡头 SaveStatus + Ctrl/Cmd+S 注册栈 + 离开守卫", () => {
    expect(storyCard).toContain('const saveState = saving ? "saving" : dirty ? "pending" : "idle";');
    expect(storyCard).toContain("<SaveStatus state={saveState} />");
    expect(storyCard).toContain("useSaveShortcut(handleSave, editing)");
    expect(storyCard).toContain("useUnsavedGuard(dirty, confirmDiscard)");
    expect(storyCard).toContain("useUiStore.getState().confirm({");
  });

  it("保存失败落卡底（不弹成功 toast）", () => {
    expect(storyCard).toContain("<SaveError className=\"mt-2\">{saveError}</SaveError>");
    expect(storyCard).not.toContain("showToast");
  });

  it("三字段在编辑态都是输入控件（标签走 Field）", () => {
    expect(storyCard.match(/<Field /g)).toHaveLength(3);
    expect(storyCard.match(/<Input.TextArea/g)).toHaveLength(2);
  });
});

describe("页内出口先过 confirmLeave（与左栏导航 / 后退共用同一个在途确认）", () => {
  it("单一入口 = guarded-exit 的 leaveAfterConfirm（内部才调 confirmLeave）", () => {
    expect(guardedExit).toContain('import { confirmLeave } from "@/lib/leave-guard"');
    expect(guardedExit).toContain("void confirmLeave().then(");
  });

  it("继续写作（页头 + 卡内）/ 阅读进度 / 最近会话行都经它", () => {
    expect(dashboard).toContain("leaveAfterConfirm(");
    expect(continueCard).toContain("leaveAfterConfirm(");
    expect(sessionsCard).toContain("leaveAfterConfirm(");
    // 组件不得绕过闸门自己问
    for (const source of [dashboard, continueCard, sessionsCard]) {
      expect(source).not.toContain("useLeaveGuard(");
      expect(source).not.toContain("useBackGuard(");
    }
  });

  it("阅读进度链接仍是真实锚点（修饰键 / 中键交给浏览器）：判据单源 = isPlainLeftClick", () => {
    expect(continueCard).toContain('href={`#/outline/${readingProgress.id}`}');
    expect(continueCard).toContain("isPlainLeftClick(event)");
  });
});

describe("右列两张卡", () => {
  it("继续写作：章标题 + 章号徽标 + 字数（formatTextLength）+ [去写作] + 阅读进度行", () => {
    expect(continueCard).toContain("{chapter.title}");
    expect(continueCard).toContain("{chapter.label}");
    expect(continueCard).toContain("formatTextLength(chapter.textLength)");
    expect(continueCard).toContain("去写作");
    expect(continueCard).toContain("未设置阅读进度");
  });

  it("最近会话：3 条 + 相对时间 + 三态落在卡内 + 底部「开始新对话」", () => {
    expect(dashboard).toContain("recentSessionItems(sessions ?? [])");
    expect(sessionsCard).toContain("formatRelativeTime(session.updatedAt)");
    expect(sessionsCard).toContain("<ErrorBanner");
    expect(sessionsCard).toContain("<EmptyState");
    expect(sessionsCard).toContain("开始新对话");
    expect(sessionsCard).toContain("setCurrentSession(session.id)");
  });
});
