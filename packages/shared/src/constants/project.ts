// 项目元信息（**单源**）：仓库地址、「关于」页取多少段更新说明。
//
// 为什么要有这个文件：仓库地址此前只出现在 `electron-builder.yml` 的 publish 段、README 与文档散文里，
// 代码侧零引用——一旦「关于」的外链与「更新提示」的 Release 页各写一份字面量，就是两份事实源
// （改仓库名/转移组织时必然漏一处，而漏掉的那处表现为「按钮点了打不开」）。
export const REPO_URL = "https://github.com/whispering233/ai-editor";

/** 发布页（「完整更新日志」的去处：CHANGELOG 即 Release 正文，见 `docs/design/50-desktop.md` §4.2） */
export const RELEASES_PAGE_URL = `${REPO_URL}/releases`;

/**
 * 「关于」里展示的更新说明段数（**含当前版本**）。
 *
 * 取 5 的理由：桌面自动更新天然跨版本（真机记录有 0.0.44 → 0.0.48 的连跳），只给当前版本会漏掉中间
 * 版本的要点；而多切几段是零运行时代价（构建期切片），叠再多则变成一份翻不动的历史。
 */
export const ABOUT_RELEASE_NOTE_LIMIT = 5;