// 桌面桥契约守卫：三处各自声明的形状 + 通道名 + 桥方法名，任一处漂移都要在这里红。
//
// 为什么需要它：`AboutInfo` / `ZoomState` / `ZoomIntent` 在主进程、preload、client 三处
// 各写一份（preload 是沙箱 CJS，只能 `require("electron")`；client 不依赖 desktop 包），
// `desktop:*` 通道名也在 `preload.cts` 与 `main.ts` 各写一遍。漏改一处**不会报错**：
// 轻则那一侧静默拿到 `undefined`，重则直到打包态才撞 `No handler registered`。
//
// 扫描面只有这五个文件，全部按 interface / 对象字面量边界切片（不按前缀猜）：
// 顶层键用 2 空格缩进识别；`main.ts` 的通道实参先解析同文件 `const`，解析不到即失败
// （新增写法必须回来扩守卫，而不是让断言静默缩小）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERE = new URL("./", import.meta.url);

function read(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, HERE)), "utf8");
}

/** 取 `interface <name> { ... }` 的体（`\b` 避开 `AboutInfoInput` 这类同前缀名） */
function interfaceBody(src: string, name: string): string {
  const match = new RegExp(`interface ${name}\\b`).exec(src);
  if (match === null) expect.fail(`找不到 interface ${name}`);
  const brace = src.indexOf("{", match.index);
  const end = src.indexOf("\n}", brace);
  if (brace < 0 || end < 0) expect.fail(`interface ${name} 未闭合`);
  return src.slice(brace + 1, end);
}

/** 接口体里的字段名（2 空格缩进 + `name:` / `name?:`；JSDoc 与嵌套结构不参与） */
function fieldsOf(body: string): string[] {
  return body
    .split("\n")
    .map((line) => /^ {2}(\w+)\??:/.exec(line)?.[1])
    .filter((value): value is string => value !== undefined)
    .sort();
}

/** `DesktopBridge` 的方法名（2 空格缩进 + `name(`） */
function methodsOf(body: string): string[] {
  return body
    .split("\n")
    .map((line) => /^ {2}(\w+)\(/.exec(line)?.[1])
    .filter((value): value is string => value !== undefined)
    .sort();
}

/** `exposeInMainWorld("aiEditorDesktop", { ... })` 的顶层键（2 空格缩进 + `name:`；内层函数体是 4+ 空格） */
function exposedKeys(src: string): string[] {
  const head = src.indexOf('exposeInMainWorld("aiEditorDesktop"');
  if (head < 0) expect.fail("找不到 exposeInMainWorld 桥");
  const brace = src.indexOf("{", head);
  const end = src.indexOf("\n});", brace);
  if (brace < 0 || end < 0) expect.fail("exposeInMainWorld 对象未闭合");
  return src
    .slice(brace + 1, end)
    .split("\n")
    .map((line) => /^ {2}(\w+):/.exec(line)?.[1])
    .filter((value): value is string => value !== undefined)
    .sort();
}

/** `export type <name> = "a" | "b";` 的字面量集合 */
function unionOfType(src: string, name: string): string[] {
  const match = new RegExp(`export type ${name} = ([^;]+);`).exec(src);
  if (match === null) expect.fail(`找不到 type ${name}`);
  return [...match[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]).sort();
}

/** preload 里 `setZoom: (intent: "in" | "out" | "reset")` 的内联联合 */
function preloadZoomIntent(src: string): string[] {
  const match = /setZoom:\s*\(intent:\s*([^)]+)\)/.exec(src);
  if (match === null) expect.fail("preload 里找不到 setZoom(intent: ...)");
  return [...match[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]).sort();
}

/** 文件里出现的全部 `desktop:*` 字面量（去重排序） */
function allChannels(src: string): string[] {
  return [...new Set([...src.matchAll(/"desktop:[^"]+"/g)].map((item) => item[0].slice(1, -1)))].sort();
}

/** `main.ts` 里指定调用（如 `ipcMain.handle`）的通道实参；实参是 `const` 时先解析常量 */
function mainArgs(src: string, call: string): string[] {
  const constants = new Map<string, string>();
  for (const match of src.matchAll(/const\s+(\w+)\s*=\s*"(desktop:[^"]+)"/g)) {
    constants.set(match[1], match[2]);
  }
  const out: string[] = [];
  for (const match of src.matchAll(new RegExp(`${call}\\(\\s*([^,)]+)`, "g"))) {
    const raw = match[1].trim();
    if (raw.startsWith('"')) {
      out.push(raw.slice(1, -1));
    } else if (constants.has(raw)) {
      out.push(constants.get(raw) as string);
    } else {
      expect.fail(`无法解析通道实参: ${raw}（新增写法请更新守卫）`);
    }
  }
  return out.sort();
}

/** preload 里指定 `ipcRenderer.<method>("desktop:…")` 的通道实参 */
function preloadArgs(src: string, method: "invoke" | "on" | "send"): string[] {
  return [...src.matchAll(new RegExp(`ipcRenderer\\.${method}\\(\\s*"([^"]+)"`, "g"))]
    .map((item) => item[1])
    .sort();
}

const aboutInfoTs = read("about-info.ts");
const zoomTs = read("zoom.ts");
const preload = read("preload.cts");
const main = read("main.ts");
const clientDesktop = read("../../client/src/lib/desktop.ts");

describe("三处形状", () => {
  it("AboutInfo 键集相同", () => {
    const mainKeys = fieldsOf(interfaceBody(aboutInfoTs, "AboutInfo"));
    expect(mainKeys.length).toBeGreaterThan(0);
    expect(fieldsOf(interfaceBody(preload, "AboutInfo"))).toEqual(mainKeys);
    expect(fieldsOf(interfaceBody(clientDesktop, "AboutInfo"))).toEqual(mainKeys);
  });

  it("ZoomState 键集相同", () => {
    const mainKeys = fieldsOf(interfaceBody(zoomTs, "ZoomState"));
    expect(mainKeys.length).toBeGreaterThan(0);
    expect(fieldsOf(interfaceBody(preload, "ZoomState"))).toEqual(mainKeys);
    expect(fieldsOf(interfaceBody(clientDesktop, "ZoomState"))).toEqual(mainKeys);
  });

  it("ZoomIntent 字面量联合相同", () => {
    const mainIntent = unionOfType(zoomTs, "ZoomIntent");
    expect(mainIntent.length).toBeGreaterThan(0);
    expect(unionOfType(clientDesktop, "ZoomIntent")).toEqual(mainIntent);
    expect(preloadZoomIntent(preload)).toEqual(mainIntent);
  });
});

describe("通道与桥方法", () => {
  it("desktop:* 字面量集合 preload ≡ main", () => {
    const preloadChannels = allChannels(preload);
    expect(preloadChannels.length).toBeGreaterThan(0);
    expect(allChannels(main)).toEqual(preloadChannels);
  });

  it("DesktopBridge 方法名 ≡ preload 暴露键", () => {
    const exposed = exposedKeys(preload);
    expect(exposed.length).toBeGreaterThan(0);
    expect(methodsOf(interfaceBody(clientDesktop, "DesktopBridge"))).toEqual(exposed);
  });

  it("三个方向的通道配对", () => {
    // invoke：渲染层调用 → 主进程 handle
    const invokes = preloadArgs(preload, "invoke");
    expect(invokes.length).toBeGreaterThan(0);
    expect(mainArgs(main, "ipcMain\\.handle")).toEqual(invokes);
    // 推送：主进程 send → 渲染层 on
    const listened = preloadArgs(preload, "on");
    expect(listened.length).toBeGreaterThan(0);
    expect(mainArgs(main, "webContents\\.send")).toEqual(listened);
    // 回执：渲染层 send → 主进程 on
    const sent = preloadArgs(preload, "send");
    expect(sent.length).toBeGreaterThan(0);
    expect(mainArgs(main, "ipcMain\\.on")).toEqual(sent);
  });
});
