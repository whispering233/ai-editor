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

/**
 * 项目级故事前提的字数上限（`project.json` 的 `premise`，见 `docs/design/10-data-model.md` §17）。
 *
 * 为什么给上限：它**每轮都在系统提示里**（固定预算层，不是聚焦段）——写成一整章就变成
 * 「每轮都付一遍这份长文的钱」，而这件事本来该写成大纲摘要。写入侧校验（越界 400），
 * 读侧不夹逼（旧文件原样读）。
 */
export const MAX_PROJECT_PREMISE_CHARS = 1000;

/**
 * 一句话主线的字数上限（`project.json` 的 `logline`，见 `docs/design/10-data-model.md` §17）。
 *
 * 比故事前提收得更窄：它同样**每轮都在系统提示里**，但这一格要求的是一句话——写成一段就说明
 * 内容该进 `premise`。写入侧校验（越界 400），读侧不夹逼（旧文件原样读）。
 */
export const MAX_PROJECT_LOGLINE_CHARS = 80;

/**
 * 故事构思的字数上限（`project.json` 的 `story_concept`，见 `docs/design/10-data-model.md` §17）。
 *
 * 给到与提示无关的宽档：它**不进系统提示**（每轮付一遍长文的成本不可接受），只给作者留足写作空间。
 * 写入侧校验（越界 400），读侧不夹逼（旧文件原样读）。
 */
export const MAX_PROJECT_STORY_CONCEPT_CHARS = 5000;
