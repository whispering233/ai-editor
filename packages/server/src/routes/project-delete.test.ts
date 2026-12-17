import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readProjectFile } from "@whispering233/ai-editor-db";
import { getCurrentProject } from "../project-context.js";
import { initCloudState, readBookState, writeBookState } from "../cloud/state.js";
import { readLastProject } from "../last-project.js";
import { projectRoutes } from "./project.js";
import { configureCloud, createTestApp, HOST_HEADERS, projectCycle, readEnvelope, stubStoreDav, tempDirs, trySymlink } from "../test-support/index.js";
import { expectHttpError, type HttpErrorCase } from "../test-support/http-error-table.js";
import { setProjectRoot } from "../workspace.js";


projectCycle();

const app = createTestApp({ path: "/api/v1/project", routes: projectRoutes });

const buildApp = () => app;

let root: string;

function request(url: string, body?: unknown): Promise<Response> {
  return app.request(url, {
    method: "POST",
    headers: HOST_HEADERS,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function errorCode(res: Response): Promise<string> {
  const body = (await res.json()) as { error: { code: string } };
  return body.error.code;
}

async function createBook(name: string): Promise<string> {
  const dir = join(root, "books", name);
  expect((await request("/api/v1/project/create", { path: dir })).status).toBe(200);
  return dir;
}

async function createPractice(name: string): Promise<string> {
  const dir = join(root, "practice", name);
  expect(
    (await request("/api/v1/project/create", { path: dir, config: { name, kind: "practice" } })).status,
  ).toBe(200);
  return dir;
}

async function listedPaths(): Promise<string[]> {
  const res = await app.request("/api/v1/project/list", { headers: HOST_HEADERS });
  expect(res.status).toBe(200);
  return (await (await readEnvelope(res)).data as { books: Array<{ path: string }> }).books.map((b) => b.path);
}

async function openBook(dir: string): Promise<Response> {
  return request("/api/v1/project/open", { path: dir });
}

function bookId(dir: string): string {
  const config = readProjectFile(dir);
  if (config === null) throw new Error(`不是项目: ${dir}`);
  return config.id;
}

const EXISTING_BACKUP = "20260801-100000000-手动-测试机-人物0-设定0-章0.zip";

beforeEach(() => {
  root = tempDirs().make("ai-editor-project-delete-");
  setProjectRoot(root);
  initCloudState(root);
});

afterEach(() => {
  setProjectRoot(null);
  initCloudState(null);
  vi.unstubAllGlobals();
});

describe("POST /project/delete —— 无云状态", () => {
  it("未配置云盘 → 直接删目录且零云端请求（响应不带 pushed/remote）", async () => {
    const dir = await createBook("无云书");
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);

    const res = await request("/api/v1/project/delete", { path: dir });

    expect(res.status).toBe(200);
    expect(await (await readEnvelope(res)).data).toEqual({ deleted: true, path: dir });
    expect(existsSync(dir)).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });

  it("云盘已配置但该书无同步记录（从未推过）→ 同样零云端请求", async () => {
    const dir = await createBook("未上云");
    configureCloud();
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);

    const res = await request("/api/v1/project/delete", { path: dir });

    expect(res.status).toBe(200);
    expect(await (await readEnvelope(res)).data).toEqual({ deleted: true, path: dir });
    expect(existsSync(dir)).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("POST /project/delete —— 云端前置推送", () => {
  it("有同步记录（未打开的书）→ 新备份落地后才 PUT，推送在本地删除之前，云端目录保留", async () => {
    const dir = await createBook("待删");
    configureCloud();
    const id = bookId(dir);
    const dirName = `待删-${id}`;
    writeBookState(id, { dirName });
    const dav = stubStoreDav({ localBookDir: dir });

    const res = await request("/api/v1/project/delete", { path: dir });
    const data = await (await readEnvelope(res)).data as { deleted: true; path: string; pushed: { fileName: string } };

    expect(res.status).toBe(200);
    expect(data.deleted).toBe(true);
    expect(data.path).toBe(dir);
    expect(data.pushed.fileName).toMatch(/\.zip$/);
    const put = dav.calls.find((call) => call.method === "PUT");
    expect(put?.path).toBe(`${dirName}/.tmp-${data.pushed.fileName}`);
    expect(put?.backupCount).toBeGreaterThan(0);
    expect(put?.localDirExists).toBe(true);
    expect(dav.calls.some((call) => call.method === "MOVE")).toBe(true);
    expect(existsSync(dir)).toBe(false);
    expect(dav.calls.some((call) => call.method === "DELETE")).toBe(false);
  });

  it("删除前推送失败 → 不删且回原错误码；force:true 才继续删", async () => {
    const dir = await createBook("推送失败");
    configureCloud();
    const id = bookId(dir);
    writeBookState(id, { dirName: `推送失败-${id}` });
    const dav = stubStoreDav({ localBookDir: dir });
    dav.failPut = true;

    const blocked = await request("/api/v1/project/delete", { path: dir });

    expect(blocked.status).toBe(502);
    expect(await errorCode(blocked)).toBe("CLOUD_AUTH_FAILED");
    expect(existsSync(dir)).toBe(true);
    expect(readBookState(id)).not.toBeNull();

    const forced = await request("/api/v1/project/delete", { path: dir, force: true });

    expect(forced.status).toBe(200);
    expect(existsSync(dir)).toBe(false);
    expect(readBookState(id)).not.toBeNull();
  });
});

describe("POST /project/delete —— 当前书收尾", () => {
  it("删当前书：关连接 + 清 currentProject + 抹 lastProject（保留同文件其他键），config 回 409", async () => {
    mkdirSync(join(root, ".ai-editor"), { recursive: true });
    writeFileSync(join(root, ".ai-editor", "config.json"), JSON.stringify({ debug: { enabled: true } }), "utf8");
    const dir = await createBook("当前书");
    expect((await openBook(dir)).status).toBe(200);
    expect(readLastProject(root)).toBe(dir);
    const id = bookId(dir);
    configureCloud();
    writeBookState(id, { dirName: `当前书-${id}` });
    const dav = stubStoreDav({ localBookDir: dir });

    const res = await request("/api/v1/project/delete", { path: dir });
    const data = await (await readEnvelope(res)).data as { pushed?: { fileName: string } };

    expect(res.status).toBe(200);
    expect(data.pushed?.fileName).toMatch(/\.zip$/);
    expect(dav.calls.some((call) => call.method === "PUT")).toBe(true);
    expect(existsSync(dir)).toBe(false);
    expect(getCurrentProject()).toBeNull();
    expect((await buildApp().request("/api/v1/project/config", { headers: HOST_HEADERS })).status).toBe(409);
    const rootConfig = JSON.parse(readFileSync(join(root, ".ai-editor", "config.json"), "utf8")) as Record<string, unknown>;
    expect(rootConfig.lastProject).toBeUndefined();
    expect(rootConfig.debug).toEqual({ enabled: true });
  });

  it("删非当前书：当前项目保持打开、连接不动（零云端请求）", async () => {
    const dirA = await createBook("打开的书");
    const dirB = await createBook("被删的书");
    expect((await openBook(dirA)).status).toBe(200);
    const projectA = getCurrentProject();
    if (projectA === null) throw new Error("open 后应有当前项目");
    const dirBSpy = stubStoreDav({ localBookDir: dirB }).spy;

    const res = await request("/api/v1/project/delete", { path: dirB });

    expect(res.status).toBe(200);
    expect(existsSync(dirB)).toBe(false);
    expect(getCurrentProject()).toBe(projectA);
    expect(projectA.db.open).toBe(true);
    expect((await buildApp().request("/api/v1/project/config", { headers: HOST_HEADERS })).status).toBe(200);
    expect(dirBSpy).not.toHaveBeenCalled();
  });
});

describe("POST /project/delete —— 练习工作区（kind = practice）", () => {
  it("练习工作区可删：目录消失 + 书架刷新不再列出；小说侧不受影响", async () => {
    const novelDir = await createBook("保留小说");
    const practiceDir = await createPractice("删掉的练习区");
    expect(await listedPaths()).toContain(practiceDir);

    const res = await request("/api/v1/project/delete", { path: practiceDir });

    expect(res.status).toBe(200);
    expect(await (await readEnvelope(res)).data).toEqual({ deleted: true, path: practiceDir });
    expect(existsSync(practiceDir)).toBe(false);
    expect(await listedPaths()).toEqual([novelDir]);
    expect(existsSync(novelDir)).toBe(true);
  });

  it("删当前练习工作区：关连接 + 清 currentProject + 抹 lastProject（同小说口径）", async () => {
    const dir = await createPractice("当前练习区");
    expect((await openBook(dir)).status).toBe(200);
    expect(readLastProject(root)).toBe(dir);

    const res = await request("/api/v1/project/delete", { path: dir });

    expect(res.status).toBe(200);
    expect(existsSync(dir)).toBe(false);
    expect(getCurrentProject()).toBeNull();
    expect(readLastProject(root)).toBeNull();
    expect((await buildApp().request("/api/v1/project/config", { headers: HOST_HEADERS })).status).toBe(409);
    expect(await listedPaths()).toEqual([]);
  });
});

describe("POST /project/delete —— delete_remote（best-effort）", () => {
  it("删除云端目录成功：本地删完后 DELETE 集合（Depth: infinity），并清掉该书 state", async () => {
    const dir = await createBook("删云端");
    configureCloud();
    const id = bookId(dir);
    const dirName = `删云端-${id}`;
    writeBookState(id, { dirName, lastPushedFileName: EXISTING_BACKUP });
    const dav = stubStoreDav({ localBookDir: dir });
    dav.dirs.add(dirName);
    dav.files.set(`${dirName}/${EXISTING_BACKUP}`, new Uint8Array([1]));

    const res = await request("/api/v1/project/delete", { path: dir, delete_remote: true });
    const data = await (await readEnvelope(res)).data as { remoteDeleted?: true; remoteError?: unknown };

    expect(res.status).toBe(200);
    expect(data.remoteDeleted).toBe(true);
    expect(data.remoteError).toBeUndefined();
    const del = dav.calls.find((call) => call.method === "DELETE");
    expect(del?.path).toBe(dirName);
    expect(del?.depth).toBe("infinity");
    expect(del?.localDirExists).toBe(false);
    expect(dav.dirs.has(dirName)).toBe(false);
    expect(existsSync(dir)).toBe(false);
    expect(readBookState(id)).toBeNull();
  });

  it("云端删除失败：本地已删（200 + remoteError），state 保留可重试", async () => {
    const dir = await createBook("云端删不掉");
    configureCloud();
    const id = bookId(dir);
    const dirName = `云端删不掉-${id}`;
    writeBookState(id, { dirName, lastPushedFileName: EXISTING_BACKUP });
    const dav = stubStoreDav({ localBookDir: dir });
    dav.dirs.add(dirName);
    dav.files.set(`${dirName}/${EXISTING_BACKUP}`, new Uint8Array([1]));
    dav.failDelete = true;

    const res = await request("/api/v1/project/delete", { path: dir, delete_remote: true });
    const data = await (await readEnvelope(res)).data as { deleted: true; remoteDeleted?: true; remoteError: { code: string } };

    expect(res.status).toBe(200);
    expect(data.deleted).toBe(true);
    expect(data.remoteDeleted).toBeUndefined();
    expect(data.remoteError.code).toBe("CLOUD_AUTH_FAILED");
    expect(existsSync(dir)).toBe(false);
    expect(readBookState(id)?.dirName).toBe(dirName);
  });

  it("state 无 dirName + 云端原本没有目录 → 前置推送建目录后按写回的 dirName 发 DELETE（不猜名、不漏删）", async () => {
    const dir = await createBook("无目录记录");
    configureCloud();
    const id = bookId(dir);
    writeBookState(id, {});
    const dav = stubStoreDav({ localBookDir: dir });

    const res = await request("/api/v1/project/delete", { path: dir, delete_remote: true });
    const data = await (await readEnvelope(res)).data as { remoteDeleted?: true; remoteError?: { code: string } };

    expect(res.status).toBe(200);
    expect(data.remoteError).toBeUndefined();
    expect(data.remoteDeleted).toBe(true);
    const del = dav.calls.find((call) => call.method === "DELETE");
    expect(del?.path).toBe(`无目录记录-${id}`);
    expect(del?.localDirExists).toBe(false);
    expect(dav.dirs.has(`无目录记录-${id}`)).toBe(false);
    expect(existsSync(dir)).toBe(false);
    expect(readBookState(id)).toBeNull();
  });

  it("delete_remote 只清该书的 state：另一本书的同步状态原样保留", async () => {
    const dirA = await createBook("保留的书");
    const dirB = await createBook("删掉的书");
    configureCloud();
    const idA = bookId(dirA);
    const idB = bookId(dirB);
    const stateA = { dirName: `保留的书-${idA}`, lastPushedFileName: EXISTING_BACKUP };
    writeBookState(idA, stateA);
    const dirNameB = `删掉的书-${idB}`;
    writeBookState(idB, { dirName: dirNameB, lastPushedFileName: EXISTING_BACKUP });
    const dav = stubStoreDav({ localBookDir: dirB });
    dav.dirs.add(dirNameB);
    dav.files.set(`${dirNameB}/${EXISTING_BACKUP}`, new Uint8Array([1]));

    const res = await request("/api/v1/project/delete", { path: dirB, delete_remote: true });
    const data = await (await readEnvelope(res)).data as { remoteDeleted?: true };

    expect(res.status).toBe(200);
    expect(data.remoteDeleted).toBe(true);
    expect(dav.dirs.has(dirNameB)).toBe(false);
    expect(readBookState(idB)).toBeNull();
    expect(readBookState(idA)).toEqual(stateA);
    expect(existsSync(dirA)).toBe(true);
  });
});

describe("POST /project/delete —— 路径与入参校验", () => {
  it("相对路径 / books 之外 / 缺 project.json / 符号链接 / 重复删除 → 400 INVALID_PROJECT_PATH", async () => {
    const dir = await createBook("合法书");
    const outside = join(root, "outside");
    expect((await request("/api/v1/project/create", { path: outside })).status).toBe(200);
    const draft = join(root, "books", "草稿");
    mkdirSync(draft, { recursive: true });
    const link = join(root, "books", "链接书");
    const hasLink = trySymlink(outside, link);
    const misplaced = join(root, "books", "错位练习区");
    expect(
      (await request("/api/v1/project/create", { path: misplaced, config: { name: "错位练习区", kind: "practice" } })).status,
    ).toBe(200);

    const rows: HttpErrorCase[] = [
      { name: "相对路径", method: "POST", path: "/api/v1/project/delete", body: { path: "books/合法书" }, status: 400, code: "INVALID_PROJECT_PATH", message: null, fields: "any" },
      { name: "books 之外", method: "POST", path: "/api/v1/project/delete", body: { path: outside }, status: 400, code: "INVALID_PROJECT_PATH", message: null, fields: "any" },
      { name: "路径逃逸", method: "POST", path: "/api/v1/project/delete", body: { path: join(root, "books", "合法书", "..", "..", "outside") }, status: 400, code: "INVALID_PROJECT_PATH", message: null, fields: "any" },
      { name: "缺 project.json", method: "POST", path: "/api/v1/project/delete", body: { path: draft }, status: 400, code: "INVALID_PROJECT_PATH", message: null, fields: "any" },
      ...(hasLink ? [{ name: "符号链接", method: "POST" as const, path: "/api/v1/project/delete", body: { path: link }, status: 400, code: "INVALID_PROJECT_PATH", message: null, fields: "any" }] : []),
      { name: "错位练习区", method: "POST", path: "/api/v1/project/delete", body: { path: misplaced }, status: 400, code: "INVALID_PROJECT_PATH", message: null, fields: "any" },
    ];
    for (const row of rows) await expectHttpError(app, row);
    expect(existsSync(outside)).toBe(true);
    expect(existsSync(misplaced)).toBe(true);

    expect((await request("/api/v1/project/delete", { path: dir })).status).toBe(200);
    await expectHttpError(app, { name: "重复删除", method: "POST", path: "/api/v1/project/delete", body: { path: dir }, status: 400, code: "INVALID_PROJECT_PATH", message: null, fields: "any" });
  });

  it("缺 path / force 非布尔 / 未知字段 → 400 VALIDATION_ERROR（strict schema）", async () => {
    const dir = await createBook("入参校验");
    const cases = [{}, { path: dir, force: "yes" }, { path: dir, deleteRemote: true }];
    for (const body of cases) {
      const res = await request("/api/v1/project/delete", body);
      expect(res.status).toBe(400);
      expect(await errorCode(res)).toBe("VALIDATION_ERROR");
    }
    expect(existsSync(dir)).toBe(true);
    expect((await request("/api/v1/project/delete", { path: dir })).status).toBe(200);
  });
});
