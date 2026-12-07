// 窗口 / 标签标题的派生（`AppShell` 是唯一设置点；桌面版 BrowserWindow 不传 title，跟随页面标题）
//
// 口径（DESIGN.md §导航与外壳「窗口 / 标签标题」）：
// - 书架（`#/`，无首段）不挂书名——那一页列的是全部书，挂「上次打开的书」只会误导；
// - 有书 + 有页名/章名 → 「书名 · 页名或章名」；有书无页名 → 书名；
// - 无书 → 应用名。
//
// `PAGE_LABELS` 覆盖 `KNOWN_ROUTE_SEGMENTS` 的每个首段（导航页与非导航页共一张表）；
// 导航项的 label 与它同值，守卫 = `document-title.test.ts`（枚举全部首段 + 逐个比对导航项）。
export const APP_TITLE = "AI 小说编辑器";

/** 首段 → 页名（与左栏导航项 label 同值；旧址重定向段也给它要去的那一页的名字） */
export const PAGE_LABELS: Readonly<Record<string, string>> = {
  writing: "写作",
  reading: "阅读",
  outline: "大纲",
  canvas: "大纲画布",
  deduction: "剧情推演",
  overview: "概览",
  entities: "书架", // 旧址重定向（#/entities/* → 根首页）
  characters: "人物",
  setting: "设定",
  locations: "地点",
  relations: "关联",
  hooks: "伏笔",
  timeline: "时间轴",
  timepoints: "时间点",
  references: "参考资料",
  manuscript: "写作", // 旧址重定向（#/manuscript/:id → 写作页）
  stats: "码字统计",
  analysis: "小说分析",
  health: "作品体检",
  trash: "回收站",
  settings: "设置",
  preferences: "设置",
  debug: "调试模式",
  author: "作家介绍",
  works: "作品介绍",
  style: "作家风格说明",
  practice: "文风练习",
  free: "自由练习",
};

/** 路由首段 → 页名；无首段 = 书架；未知首段返回 null（由 documentTitle 回落成书名 / 应用名） */
export function pageLabelFor(segments: readonly string[]): string | null {
  const first = segments[0];
  if (first === undefined) return "书架";
  return PAGE_LABELS[first] ?? null;
}

/** 组合最终标题（纯函数；空串 / 纯空白一律按「没有」处理） */
export function documentTitle(input: {
  bookName?: string | null;
  section?: string | null;
  chapterTitle?: string | null;
}): string {
  const book = input.bookName?.trim() ?? "";
  if (book === "") return APP_TITLE;
  const detail = (input.chapterTitle?.trim() ?? "") || (input.section?.trim() ?? "");
  return detail === "" ? book : `${book} · ${detail}`;
}

/** 路由 + 书 → 标题（外壳只传数据；「书架不挂书名」这条规则在这里，可单测） */
export function documentTitleForRoute(input: {
  segments: readonly string[];
  bookName?: string | null;
  chapterTitle?: string | null;
}): string {
  // 书架（无首段）列的是全部书，挂「上次打开的书」会误导
  const bookName = input.segments.length === 0 ? null : input.bookName;
  return documentTitle({
    bookName,
    section: pageLabelFor(input.segments),
    chapterTitle: input.chapterTitle,
  });
}
