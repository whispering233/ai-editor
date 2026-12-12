import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HERE = new URL("./", import.meta.url);

function read(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, HERE)), "utf8");
}

function interfaceBody(src: string, name: string): string {
  const match = new RegExp(`interface ${name}\\b`).exec(src);
  if (match === null) expect.fail(`找不到 interface ${name}`);
  const brace = src.indexOf("{", match.index);
  const end = src.indexOf("\n}", brace);
  if (brace < 0 || end < 0) expect.fail(`interface ${name} 未闭合`);
  return src.slice(brace + 1, end);
}

function fieldsOf(body: string): string[] {
  return body
    .split("\n")
    .map((line) => /^ {2}(\w+)\??:/.exec(line)?.[1])
    .filter((value): value is string => value !== undefined)
    .sort();
}

function methodsOf(body: string): string[] {
  return body
    .split("\n")
    .map((line) => /^ {2}(\w+)\(/.exec(line)?.[1])
    .filter((value): value is string => value !== undefined)
    .sort();
}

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

function unionOfType(src: string, name: string): string[] {
  const match = new RegExp(`export type ${name} = ([^;]+);`).exec(src);
  if (match === null) expect.fail(`找不到 type ${name}`);
  return [...match[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]).sort();
}

function preloadZoomIntent(src: string): string[] {
  const match = /setZoom:\s*\(intent:\s*([^)]+)\)/.exec(src);
  if (match === null) expect.fail("preload 里找不到 setZoom(intent: ...)");
  return [...match[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]).sort();
}

function allChannels(src: string): string[] {
  return [...new Set([...src.matchAll(/"desktop:[^"]+"/g)].map((item) => item[0].slice(1, -1)))].sort();
}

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
    const invokes = preloadArgs(preload, "invoke");
    expect(invokes.length).toBeGreaterThan(0);
    expect(mainArgs(main, "ipcMain\\.handle")).toEqual(invokes);
    const listened = preloadArgs(preload, "on");
    expect(listened.length).toBeGreaterThan(0);
    expect(mainArgs(main, "webContents\\.send")).toEqual(listened);
    const sent = preloadArgs(preload, "send");
    expect(sent.length).toBeGreaterThan(0);
    expect(mainArgs(main, "ipcMain\\.on")).toEqual(sent);
  });
});
