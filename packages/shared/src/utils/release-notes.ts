// 版本更新说明抽取（**单源**）：把仓库根 `CHANGELOG.md` 切成「版本 → 用户向要点」。
//
// 消费方只有一处：client 的构建配置（构建期切片后内联进 SPA，见 `docs/design/50-desktop.md` §4.2）。
// **不在运行时解析**——服务端与浏览器都不读 CHANGELOG。
//
// 三条口径（都是被真实文件样本逼出来的）：
// - **`version` 一律裸 semver**：CHANGELOG 头写 `## [vX.Y.Z]`，而 `app.getVersion()` 与 electron-updater 的
//   `info.version` 都是 `X.Y.Z`。同一份数据要被「当前版本判定 / 版本头展示 / Release 外链」三处消费，
//   不归一就会出现「当前版本永不展开」和「Release 页 404」这类静默错。**只有展示与 URL 才补 `v`**。
// - **缺 `### Highlights` 的版本保留、给空数组**：由界面显示一行占位（不做硬门禁，`CHANGELOG.md` 头部只写纪律）。
// - **只用 `## [` 切段**：`v0.0.58` 段头在历史里缺失（它的 `### Added` 挂在 `v0.0.59` 段尾），任何「严格
//   逐行状态机」都会在那里抛错或错位——本函数对这类坏样本的态度是「当作上一段的一部分」，不报错。
import { RELEASES_PAGE_URL, REPO_URL } from "../constants/project.js";

/** 一个版本的更新说明（按 CHANGELOG 文档顺序 = 新在前） */
export interface ReleaseNoteEntry {
  /** 裸 semver（无 `v` 前缀），与 `app.getVersion()` / `info.version` 同形 */
  version: string;
  /** 版本头里的日期（`YYYY-MM-DD`）；没有日期时为 `""` */
  date: string;
  /** `### Highlights` 下的条目（已去掉列表前缀与首尾空白）；缺节 = `[]` */
  highlights: string[];
}

const VERSION_HEADING = /^##[ \t]+\[([^\]]+)\](?:[ \t]*-[ \t]*(\S+))?[ \t]*$/;
const SECTION_HEADING = /^###[ \t]+(.+?)[ \t]*$/;
const HIGHLIGHTS_HEADING = /^highlights$/i;
const BULLET = /^[-*][ \t]+(.*\S)[ \t]*$/;

/** 去掉 `v` / `V` 前缀（`v1.2.3` 与 `1.2.3` 归一为同一串；其余原样返回） */
export function normalizeVersion(raw: string): string {
  const trimmed = raw.trim();
  return /^[vV]\d/.test(trimmed) ? trimmed.slice(1) : trimmed;
}

/** 该版本的 Release 页（tag 带 `v` 前缀；`version` 两种写法都接受） */
export function releaseTagUrl(version: string): string {
  return `${REPO_URL}/releases/tag/v${normalizeVersion(version)}`;
}

/** 发布列表页（「完整更新日志」的去处） */
export function releaseNotesPageUrl(): string {
  return RELEASES_PAGE_URL;
}

/**
 * 抽取最近 `limit` 个版本的用户向要点。
 *
 * `limit` 按**版本段**计（含当前版本）：`limit = ABOUT_RELEASE_NOTE_LIMIT` 即「当前版本 + 之前 N−1 版」。
 * `Unreleased` 段永远跳过——它还没发布，出现在「关于」里只会让人以为装上了一个未发布的版本。
 *
 * @param markdown CHANGELOG 全文（构建期由 Node 读盘后传入）
 * @param limit 最多取几个版本段（≤0 → 空数组）
 */
export function extractReleaseNotes(markdown: string, limit: number): ReleaseNoteEntry[] {
  const max = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  if (max === 0) return [];

  const fields: { version: string; date: string; highlights: string[] }[] = [];
  /** 当前段的 `### Highlights` 是否已出现（同段重复出现时只认第一处） */
  let inHighlights = false;
  let collecting = false;

  for (const line of markdown.split(/\r?\n/)) {
    const versionHeading = VERSION_HEADING.exec(line);
    if (versionHeading !== null) {
      const version = normalizeVersion(versionHeading[1]);
      const date = versionHeading[2] ?? "";
      const skip = version.toLowerCase() === "unreleased";
      collecting = !skip;
      inHighlights = false;
      if (collecting) fields.push({ version, date, highlights: [] });
      continue;
    }

    if (!collecting) continue;

    const sectionHeading = SECTION_HEADING.exec(line);
    if (sectionHeading !== null) {
      // 只有 `### Highlights` 后面才是要点；其余小节（Added / Changed / …）一律不进用户视野
      inHighlights = inHighlights === false && HIGHLIGHTS_HEADING.test(sectionHeading[1]);
      continue;
    }

    if (!inHighlights) continue;

    const bullet = BULLET.exec(line);
    if (bullet !== null) {
      const current = fields.at(-1);
      current?.highlights.push(bullet[1].trim());
    }
  }

  return fields.slice(0, max).map((field) => ({
    version: field.version,
    date: field.date,
    highlights: field.highlights,
  }));
}

/** 该段是不是「当前已装版本」（纯函数；`version` 与 `current` 两侧都按裸 semver 归一后比较） */
export function isCurrentVersion(entry: { version: string }, current: string): boolean {
  return entry.version !== "" && normalizeVersion(entry.version) === normalizeVersion(current);
}