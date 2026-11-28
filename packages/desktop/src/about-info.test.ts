// 「关于」环境块（`docs/design/50-desktop.md` §4.2）
//
// 纯函数才可测：`electron` 的 API 在 vitest 里不可用（只有 CJS 路径字符串），所以组装逻辑必须在这里，
// 主进程只负责把 `app.getVersion()` / `process.versions` / 书库路径 / 日志路径喂进来。
import { describe, expect, it } from "vitest";
import { buildAboutInfo } from "./about-info.js";

const FULL = {
  appVersion: "0.0.74",
  versions: { electron: "44.3.0", chrome: "142.0.7444.175", node: "24.18.1" },
  libraryRoot: "C:/books",
  logFile: "C:/Users/u/AppData/Roaming/AI Editor/logs/ai-editor.log",
};

describe("buildAboutInfo", () => {
  it("四个版本字段各就各位（chromium 取 process.versions.chrome）", () => {
    expect(buildAboutInfo(FULL)).toEqual({
      appVersion: "0.0.74",
      electron: "44.3.0",
      chromium: "142.0.7444.175",
      node: "24.18.1",
      libraryRoot: "C:/books",
      logFile: FULL.logFile,
    });
  });

  it("缺字段给空串，不给 \"undefined\"（界面按空串隐藏该行）", () => {
    const info = buildAboutInfo({ ...FULL, versions: {} });
    expect(info.electron).toBe("");
    expect(info.chromium).toBe("");
    expect(info.node).toBe("");
    expect(JSON.stringify(info)).not.toContain("undefined");
  });

  it("路径原样透传（不做任何 basename / 反转义，排障要的是可直接粘贴的绝对路径）", () => {
    const info = buildAboutInfo({
      ...FULL,
      libraryRoot: "D:/写作/小说 库",
      logFile: "D:/tmp/a b.log",
    });
    expect(info.libraryRoot).toBe("D:/写作/小说 库");
    expect(info.logFile).toBe("D:/tmp/a b.log");
  });

  it("appVersion 原样透传（主进程给的就是裸 semver，不在这里补 v）", () => {
    expect(buildAboutInfo({ ...FULL, appVersion: "1.2.3" }).appVersion).toBe("1.2.3");
  });
});