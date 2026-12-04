// 桌面版配置层单测：解析防御、建议路径、原子写往返。
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  desktopConfigPath,
  libraryMarkerPath,
  libraryRootCandidates,
  parseDesktopConfig,
  readDesktopConfig,
  suggestedLibraryDir,
  writeDesktopConfig,
  writeLibraryMarker,
} from "./config.js";

/** 建一个临时目录（每个用例独立，避免互相污染） */
function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "ai-editor-desktop-"));
}

/** 路径断言归一：`join()` 在 Windows 出反斜杠，这些用例只关心逻辑路径 */
function posix(p: string): string {
  return p.replaceAll("\\", "/");
}

describe("parseDesktopConfig", () => {
  it("接受绝对路径的 projectRoot", () => {
    expect(parseDesktopConfig('{"projectRoot":"/home/me/AI Editor"}')).toEqual({
      projectRoot: "/home/me/AI Editor",
      zoom: 1,
      window: null,
    });
  });

  it("接受阶梯上的 zoom（读回的就是写的那个值）", () => {
    expect(parseDesktopConfig('{"projectRoot":"/x","zoom":1.5}')).toEqual({
      projectRoot: "/x",
      zoom: 1.5,
      window: null,
    });
  });

  it("缺 zoom 键 → 1（不影响 projectRoot 有效性）", () => {
    expect(parseDesktopConfig('{"projectRoot":"/x"}')?.zoom).toBe(1);
  });

  it("zoom 不在阶梯上（1.37）或坏类型（字符串 / null）→ 1，且不因此丢掉 projectRoot", () => {
    expect(parseDesktopConfig('{"projectRoot":"/x","zoom":1.37}')).toEqual({
      projectRoot: "/x",
      zoom: 1,
      window: null,
    });
    expect(parseDesktopConfig('{"projectRoot":"/x","zoom":"1.1"}')).toEqual({
      projectRoot: "/x",
      zoom: 1,
      window: null,
    });
    expect(parseDesktopConfig('{"projectRoot":"/x","zoom":null}')?.zoom).toBe(1);
  });

  it("忽略未知键", () => {
    expect(parseDesktopConfig('{"projectRoot":"/x","future":1}')).toEqual({
      projectRoot: "/x",
      zoom: 1,
      window: null,
    });
  });

  it("非法 JSON / 非对象 / 缺键 / 空串 / 相对路径 一律 null", () => {
    expect(parseDesktopConfig("{not json")).toBeNull();
    expect(parseDesktopConfig("null")).toBeNull();
    expect(parseDesktopConfig('"str"')).toBeNull();
    expect(parseDesktopConfig("{}")).toBeNull();
    expect(parseDesktopConfig('{"projectRoot":""}')).toBeNull();
    expect(parseDesktopConfig('{"projectRoot":"   "}')).toBeNull();
    expect(parseDesktopConfig('{"projectRoot":"relative/path"}')).toBeNull();
    expect(parseDesktopConfig('{"projectRoot":123}')).toBeNull();
  });
});

describe("readDesktopConfig / writeDesktopConfig", () => {
  it("写后读回同一值，且不留临时文件", () => {
    const dir = tempDir();
    const file = desktopConfigPath(dir);
    writeDesktopConfig(file, { projectRoot: "/books/mine", zoom: 1 });
    expect(readDesktopConfig(file)).toEqual({ projectRoot: "/books/mine", zoom: 1, window: null });
    const raw = readFileSync(file, "utf-8");
    expect(raw.endsWith("\n")).toBe(true);
    expect(() => readFileSync(`${file}.tmp`, "utf-8")).toThrow();
  });

  it("写后读回保留合法 zoom（未传的键不被覆写）", () => {
    const dir = tempDir();
    const file = desktopConfigPath(dir);
    writeDesktopConfig(file, { projectRoot: "/books/mine", zoom: 1.5 });
    expect(readDesktopConfig(file)).toEqual({ projectRoot: "/books/mine", zoom: 1.5, window: null });
  });

  it("文件不存在 / 内容损坏 → null（不抛）", () => {
    const dir = tempDir();
    expect(readDesktopConfig(desktopConfigPath(dir))).toBeNull();
    const file = desktopConfigPath(dir);
    writeFileSync(file, "{broken", "utf-8");
    expect(readDesktopConfig(file)).toBeNull();
  });

  it("父目录不存在时自动创建（userData 首次可能尚未落盘）", () => {
    const dir = tempDir();
    const file = join(dir, "nested", "deeper", "desktop.json");
    writeDesktopConfig(file, { projectRoot: "/books/x", zoom: 1 });
    expect(readDesktopConfig(file)).toEqual({ projectRoot: "/books/x", zoom: 1, window: null });
  });
});

describe("路径助手", () => {
  it("desktopConfigPath 落在 userData 下", () => {
    expect(posix(desktopConfigPath("/ud"))).toBe("/ud/desktop.json");
  });

  it("建议书库位置 = 文档目录下的 AI Editor", () => {
    expect(posix(suggestedLibraryDir("/home/me/Documents"))).toBe("/home/me/Documents/AI Editor");
  });
});

describe("libraryMarker（卸载器的删除依据）", () => {
  it("路径 = <书库>/.ai-editor/library.json", () => {
    expect(posix(libraryMarkerPath("/books/mine"))).toBe("/books/mine/.ai-editor/library.json");
  });

  it("写入幂等：已存在则不改（保留首次 createdAt）", () => {
    const root = tempDir();
    writeLibraryMarker(root, new Date("2026-01-02T03:04:05.000Z"));
    const file = libraryMarkerPath(root);
    expect(JSON.parse(readFileSync(file, "utf-8"))).toEqual({
      app: "ai-editor",
      createdAt: "2026-01-02T03:04:05.000Z",
    });
    writeLibraryMarker(root, new Date("2030-01-01T00:00:00.000Z"));
    expect(JSON.parse(readFileSync(file, "utf-8")).createdAt).toBe("2026-01-02T03:04:05.000Z");
    expect(() => readFileSync(`${file}.tmp`, "utf-8")).toThrow(); // 不留临时文件
  });
});

describe("libraryRootCandidates（3 级回退）", () => {
  const dirs = { documents: "/home/me/Documents", home: "/home/me", userData: "/cfg/app" };

  it("顺序 = 文档 → 主目录 → userData", () => {
    expect(libraryRootCandidates(dirs).map(posix)).toEqual([
      "/home/me/Documents/AI Editor",
      "/home/me/AI Editor",
      "/cfg/app/AI Editor",
    ]);
  });

  it("文档目录被 OneDrive 重定向 → 跳过它（不把 SQLite/备份放实时同步盘）", () => {
    const c = libraryRootCandidates({
      documents: "/home/me/OneDrive/Documents",
      home: "/home/me",
      userData: "/cfg/app",
    });
    expect(c.map(posix)).toEqual(["/home/me/AI Editor", "/cfg/app/AI Editor"]);
  });

  it("去重（home 与 documents 同值时不留重复项）", () => {
    const c = libraryRootCandidates({ documents: "/x", home: "/x", userData: "/x" });
    expect(c.map(posix)).toEqual(["/x/AI Editor"]);
  });
});

describe("parseDesktopConfig 的 window 键", () => {
  it("接受完整几何；maximized 缺失按 false", () => {
    expect(
      parseDesktopConfig('{"projectRoot":"/x","window":{"x":10,"y":20,"width":1200,"height":800,"maximized":true}}')
        ?.window,
    ).toEqual({ x: 10, y: 20, width: 1200, height: 800, maximized: true });
    expect(
      parseDesktopConfig('{"projectRoot":"/x","window":{"x":10,"y":20,"width":1200,"height":800}}')?.window,
    ).toEqual({ x: 10, y: 20, width: 1200, height: 800, maximized: false });
  });

  it("window 坏掉只丢 window，不连累 projectRoot 与 zoom", () => {
    expect(parseDesktopConfig('{"projectRoot":"/x","zoom":1.5,"window":{"width":0}}')).toEqual({
      projectRoot: "/x",
      zoom: 1.5,
      window: null,
    });
  });
});

describe("写入契约：省略的键从盘上携带", () => {
  const WIN = { x: 100, y: 50, width: 1200, height: 800, maximized: true };

  it("只传 projectRoot：zoom 与 window 原样保留（启动自愈 / 换书库）", () => {
    const file = desktopConfigPath(tempDir());
    writeDesktopConfig(file, { projectRoot: "/a", zoom: 1.5, window: WIN });
    writeDesktopConfig(file, { projectRoot: "/b" });
    expect(readDesktopConfig(file)).toEqual({ projectRoot: "/b", zoom: 1.5, window: WIN });
  });

  it("只传 zoom：window 不受影响（改界面缩放）", () => {
    const file = desktopConfigPath(tempDir());
    writeDesktopConfig(file, { projectRoot: "/a", zoom: 1, window: WIN });
    writeDesktopConfig(file, { projectRoot: "/a", zoom: 1.25 });
    expect(readDesktopConfig(file)).toEqual({ projectRoot: "/a", zoom: 1.25, window: WIN });
  });

  it("只传 window：zoom 不受影响（窗口几何落盘）", () => {
    const file = desktopConfigPath(tempDir());
    writeDesktopConfig(file, { projectRoot: "/a", zoom: 1.5 });
    writeDesktopConfig(file, { projectRoot: "/a", window: WIN });
    expect(readDesktopConfig(file)).toEqual({ projectRoot: "/a", zoom: 1.5, window: WIN });
  });

  it("显式传 window: null 会清掉旧值（入参优先于盘上值）", () => {
    const file = desktopConfigPath(tempDir());
    writeDesktopConfig(file, { projectRoot: "/a", window: WIN });
    writeDesktopConfig(file, { projectRoot: "/a", window: null });
    expect(readDesktopConfig(file)?.window).toBeNull();
  });

  it("盘上文件读不出时，未提供的键回落缺省（不抛）", () => {
    const dir = tempDir();
    const file = desktopConfigPath(dir);
    writeFileSync(file, "{broken", "utf-8");
    writeDesktopConfig(file, { projectRoot: "/a" });
    expect(readDesktopConfig(file)).toEqual({ projectRoot: "/a", zoom: 1, window: null });
  });
});
