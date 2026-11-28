// 版本更新说明抽取（`docs/design/50-desktop.md` §4.2「内容通道 / 版本号口径」）
//
// 这里守的三件事都是**会静默出错**的：① 版本号不归一 ⇒ 关于页「当前版本永不展开」；② 把 Added / Changed
// 也抽进去 ⇒ 用户看到 `hooks/use-unsaved-guard.ts` 这类工程语言；③ 历史坏样本（v0.0.58 缺段头）让解析抛错。
import { describe, expect, it } from "vitest";
import { ABOUT_RELEASE_NOTE_LIMIT, RELEASES_PAGE_URL, REPO_URL } from "../constants/project.js";
import {
  extractReleaseNotes,
  isCurrentVersion,
  normalizeVersion,
  releaseNotesPageUrl,
  releaseTagUrl,
} from "./release-notes.js";

const SAMPLE = `# Changelog

格式基于 Keep a Changelog。

## [Unreleased]

### Added

- 未发布的条目：不该出现在「关于」里。

## [v0.0.74] - 2026-11-28

### Highlights

- 新增「关于」页，能看到最近几版的更新要点。
- 聊天可以就地停止生成。

### Added

- **离开闸门单一入口**：\`hooks/use-unsaved-guard.ts\` 的 \`useUnsavedGuard(dirty, confirm)\`……

## [v0.0.73] - 2026-11-26

### Fixed

- 只有工程条目，没有用户向说明。

## [v0.0.72] - 2026-11-26

### Highlights

- 码字目标与本机偏好按书隔离。

## [0.0.71] - 2026-11-25

### Highlights

- 版本头不带 \`v\` 也要能解析。
`;

describe("extractReleaseNotes", () => {
  it("只取 ### Highlights 下的条目，且版本号是裸 semver", () => {
    const [latest] = extractReleaseNotes(SAMPLE, ABOUT_RELEASE_NOTE_LIMIT);
    expect(latest).toEqual({
      version: "0.0.74",
      date: "2026-11-28",
      highlights: ["新增「关于」页，能看到最近几版的更新要点。", "聊天可以就地停止生成。"],
    });
    // Added 段里的工程条目不得混进来
    expect(latest.highlights.join()).not.toContain("useUnsavedGuard");
  });

  it("Unreleased 段永远跳过（不按 `v` 前缀判断）", () => {
    const versions = extractReleaseNotes(SAMPLE, ABOUT_RELEASE_NOTE_LIMIT).map((e) => e.version);
    expect(versions).not.toContain("Unreleased");
    expect(versions).not.toContain("unreleased");
  });

  it("缺 Highlights 的版本保留一条，给空数组（由界面显示占位）", () => {
    const entry = extractReleaseNotes(SAMPLE, ABOUT_RELEASE_NOTE_LIMIT).find((e) => e.version === "0.0.73");
    expect(entry).toEqual({ version: "0.0.73", date: "2026-11-26", highlights: [] });
  });

  it("limit 按版本段计，且按文档顺序（新在前）截断", () => {
    expect(extractReleaseNotes(SAMPLE, 2).map((e) => e.version)).toEqual(["0.0.74", "0.0.73"]);
    expect(extractReleaseNotes(SAMPLE, 0)).toEqual([]);
    expect(extractReleaseNotes(SAMPLE, -3)).toEqual([]);
    expect(extractReleaseNotes(SAMPLE, 99).map((e) => e.version)).toEqual(["0.0.74", "0.0.73", "0.0.72", "0.0.71"]);
  });

  it("版本头不带 v 时同样归一为裸 semver", () => {
    const entry = extractReleaseNotes(SAMPLE, ABOUT_RELEASE_NOTE_LIMIT).find((e) => e.version === "0.0.71");
    expect(entry?.highlights).toEqual(["版本头不带 `v` 也要能解析。"]);
  });

  it("历史坏样本（v0.0.58 缺段头，条目挂在上一段尾）不抛错、不错位", () => {
    const broken = [
      "## [v0.0.59] - 2026-10-16",
      "",
      "### Fixed",
      "",
      "- 属于 59 的条目",
      "",
      "- 属于缺失段头的 58 的条目",
      "",
      "### Added",
      "",
      "- 也属于 58",
      "",
      "## [v0.0.57] - 2026-10-10",
      "",
      "### Highlights",
      "",
      "- 57 的要点",
      "",
    ].join("\n");
    expect(extractReleaseNotes(broken, 5)).toEqual([
      { version: "0.0.59", date: "2026-10-16", highlights: [] },
      { version: "0.0.57", date: "2026-10-10", highlights: ["57 的要点"] },
    ]);
  });

  it("Highlights 段存在但无条目 → 空数组（不是占位文案）", () => {
    const empty = "## [v0.0.10] - 2026-01-02\n\n### Highlights\n\n### Added\n\n- 工程条目\n";
    expect(extractReleaseNotes(empty, 5)[0]?.highlights).toEqual([]);
  });

  it("`*` 列表前缀与 CRLF 换行同样认", () => {
    const crlf = "## [v0.1.0] - 2026-02-03\r\n\r\n### Highlights\r\n\r\n* 星号条目\r\n* 第二条\r\n";
    expect(extractReleaseNotes(crlf, 5)[0]?.highlights).toEqual(["星号条目", "第二条"]);
  });

  it("版本头没有日期时 date 为空串（不臆造今天）", () => {
    expect(extractReleaseNotes("## [v0.0.9]\n\n### Highlights\n\n- 一条\n", 5)[0]).toEqual({
      version: "0.0.9",
      date: "",
      highlights: ["一条"],
    });
  });
});

describe("版本号与链接口径", () => {
  it("normalizeVersion 去掉 v/V 前缀，其余原样", () => {
    expect(normalizeVersion("v0.0.74")).toBe("0.0.74");
    expect(normalizeVersion("0.0.74")).toBe("0.0.74");
    expect(normalizeVersion("V1.2.3")).toBe("1.2.3");
    expect(normalizeVersion(" 0.1.0 ")).toBe("0.1.0");
  });

  it("releaseTagUrl 补 v 前缀，两种输入同结果（防 /releases/tag/0.0.75 这类 404）", () => {
    expect(releaseTagUrl("0.0.75")).toBe(`${REPO_URL}/releases/tag/v0.0.75`);
    expect(releaseTagUrl("v0.0.75")).toBe(releaseTagUrl("0.0.75"));
  });

  it("「完整更新日志」指向发布列表页，不是 CHANGELOG 源码", () => {
    expect(releaseNotesPageUrl()).toBe(RELEASES_PAGE_URL);
    expect(releaseNotesPageUrl()).not.toContain("blob");
  });

  it("isCurrentVersion 两侧都归一后比较", () => {
    expect(isCurrentVersion({ version: "0.0.74" }, "0.0.74")).toBe(true);
    expect(isCurrentVersion({ version: "0.0.74" }, "v0.0.74")).toBe(true);
    expect(isCurrentVersion({ version: "v0.0.73" }, "0.0.74")).toBe(false);
    expect(isCurrentVersion({ version: "" }, "0.0.74")).toBe(false);
  });
});