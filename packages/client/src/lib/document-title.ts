export const APP_TITLE = "AI 小说编辑器";

export const PAGE_LABELS: Readonly<Record<string, string>> = {
  writing: "写作",
  reading: "阅读",
  outline: "大纲",
  canvas: "大纲画布",
  deduction: "剧情推演",
  overview: "概览",
  entities: "书架",
  characters: "人物",
  setting: "设定",
  locations: "地点",
  relations: "关联",
  hooks: "伏笔",
  timeline: "时间轴",
  timepoints: "时间点",
  references: "参考资料",
  manuscript: "写作",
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
  copy: "抄写练习",
};

export function pageLabelFor(segments: readonly string[]): string | null {
  const first = segments[0];
  if (first === undefined) return "书架";
  return PAGE_LABELS[first] ?? null;
}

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

export function documentTitleForRoute(input: {
  segments: readonly string[];
  bookName?: string | null;
  chapterTitle?: string | null;
}): string {
  const bookName = input.segments.length === 0 ? null : input.bookName;
  return documentTitle({
    bookName,
    section: pageLabelFor(input.segments),
    chapterTitle: input.chapterTitle,
  });
}
