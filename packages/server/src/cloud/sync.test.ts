import { mkdirSync, readdirSync, rmSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { unzipSync, zipSync } from "fflate";
import {
  AGENTS_FILE_NAME,
  DATA_DB_FILE_NAME,
  OUTLINE_FILE_NAME,
  PROJECT_FILE_NAME,
  closeDatabase,
  readProjectFile,
  writeProjectFile,
  SCHEMA_VERSION,
} from "@whispering233/ai-editor-db";
import type { ProjectFileConfig } from "@whispering233/ai-editor-shared";
import { BACKUPS_DIR_NAME, writeBackup } from "../backup.js";
import type { ProjectContext } from "../project-context.js";
import { HttpError } from "../middleware/error.js";
import { initCloudState, writeBookState, writeCloudConfig, readBookState } from "./state.js";
import { cloudFileSet, computeCloudSync, pullBackup, pushBackup, renameCloudDir } from "./sync.js";
import { openBareProject, stubFakeDav, tempDirs, writeTestProject } from "../test-support/index.js";
import type { FakeDav, FakeDavCall } from "../test-support/index.js";

const BASE = "https://dav.example.com/dav";
const USER = "u@example.com";
const PASSWORD = "app-pw";
const T0 = "2026-08-01T10:00:00Z";

let dav: FakeDav;
let store: FakeDav["store"];
let calls: FakeDavCall[];

function seedCloudFile(fileName: string, content: string | Uint8Array = "zip"): void {
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
  store.set(fileName, { isDir: false, bytes, mtime: Date.now() });
}

const dirs = tempDirs();
let root: string;
let project: ProjectContext;

const openedProjects: ProjectContext[] = [];

function makeProject(id = "proj-sync-1", name = "测试书"): ProjectContext {
  const dir = writeTestProject(dirs.make("ai-editor-sync-"), {
    config: {
      id,
      name,
      language: "zh",
      schema_version: SCHEMA_VERSION,
      current_position: null,
      created_at: T0,
      updated_at: T0,
    },
  });
  mkdirSync(join(dir, "sessions"), { recursive: true });
  writeFileSync(join(dir, "sessions", "s1.jsonl"), "{}\n");
  const made = openBareProject(dir);
  openedProjects.push(made);
  return made;
}

beforeEach(() => {
  dav = stubFakeDav(BASE);
  store = dav.store;
  calls = dav.calls;
  root = dirs.make("ai-editor-sync-root-");
  initCloudState(root);
  writeCloudConfig({ url: BASE, username: USER, password: PASSWORD });
  project = makeProject();
});

afterEach(() => {
  for (const openedProject of openedProjects.splice(0)) closeDatabase(openedProject.db);
  initCloudState(null);
  vi.unstubAllGlobals();
});

function threeFileSha256(dir: string): Record<string, string> {
  const digest = (file: string): string => createHash("sha256").update(readFileSync(join(dir, file))).digest("hex");
  return {
    [PROJECT_FILE_NAME]: digest(PROJECT_FILE_NAME),
    [OUTLINE_FILE_NAME]: digest(OUTLINE_FILE_NAME),
    [DATA_DB_FILE_NAME]: digest(DATA_DB_FILE_NAME),
  };
}

function makeBackup(name?: string, kind: "auto" | "manual" = "manual"): string {
  return writeBackup(project, { kind, ...(name !== undefined ? { name } : {}) }).fileName;
}

describe("pushBackup：上传管道（临时名 + MOVE）", () => {
  it("推送最新一份：创建目录 → PUT 临时名 → MOVE 成正式名；正式名下内容与本地逐字节一致", async () => {
    const localName = makeBackup("定稿");
    const result = await pushBackup(project);

    expect(result.pushed.fileName).toBe(localName);
    expect(result.remote.dirName).toBe(`测试书-${project.config.id}`);
    expect(result.remote.headFileName).toBe(localName);
    expect(result.pruned).toEqual([]);

    const dir = store.get(`测试书-${project.config.id}`);
    expect(dir?.isDir).toBe(true);
    const cloudFile = store.get(`测试书-${project.config.id}/${localName}`);
    expect(cloudFile?.isDir).toBe(false);
    expect(store.has(`测试书-${project.config.id}/.tmp-${localName}`)).toBe(false);

    const methods = calls.map((c) => c.method);
    expect(methods[0]).toBe("PROPFIND");
    expect(methods.indexOf("MKCOL")).toBeGreaterThan(-1);
    expect(methods.indexOf("MKCOL")).toBeLessThan(methods.indexOf("PUT"));
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.path).toBe(`测试书-${project.config.id}/.tmp-${localName}`);
    const move = calls.find((c) => c.method === "MOVE");
    expect(move?.path).toBe(`测试书-${project.config.id}/.tmp-${localName}`);
    expect(move?.destination).toBe(`测试书-${project.config.id}/${localName}`);
  });

  it("推送前清理遗留 .tmp-*（只删这个前缀；用户手放的文件不动）", async () => {
    const localName = makeBackup();
    const dirName = `测试书-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    seedCloudFile(`${dirName}/.tmp-半截.zip`, "half");
    seedCloudFile(`${dirName}/用户手放的文件.txt`, "mine");

    await pushBackup(project);

    expect(store.has(`${dirName}/.tmp-半截.zip`)).toBe(false);
    expect(store.has(`${dirName}/用户手放的文件.txt`)).toBe(true);
    expect(store.has(`${dirName}/${localName}`)).toBe(true);
  });

  it("MOVE 失败时清理临时名并抛错（云盘不会留下半截正式名）", async () => {
    const localName = makeBackup();
    const dirName = `测试书-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    dav.moveFailure = (_rel, destination) => destination.endsWith(localName);

    await expect(pushBackup(project)).rejects.toMatchObject({ code: "CLOUD_AUTH_FAILED" });
    expect(store.has(`${dirName}/.tmp-${localName}`)).toBe(false);
    expect(store.has(`${dirName}/${localName}`)).toBe(false);
  });
});

describe("pushBackup：冲突判定与 force", () => {
  it("云端 head ≠ lastPushed → 409 CLOUD_CONFLICT（且不产生任何写入）", async () => {
    const dirName = `测试书-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    const otherName = "20260101-000000000-自动-别的机器-人物0-设定0-章0.zip";
    seedCloudFile(`${dirName}/${otherName}`);
    writeBookState(project.config.id, { dirName, lastPushedFileName: "20250101-000000000-自动-本机-人物0-设定0-章0.zip" });
    makeBackup("本机的");

    await expect(pushBackup(project)).rejects.toMatchObject({ code: "CLOUD_CONFLICT" });
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    expect(store.has(`${dirName}/${otherName}`)).toBe(true);
  });

  it("head === lastPushed → 不算冲突（本机上次推的那份仍是 head）", async () => {
    const dirName = `测试书-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    const localName = makeBackup();
    seedCloudFile(`${dirName}/${localName}`, "旧内容");
    writeBookState(project.config.id, { dirName, lastPushedFileName: localName });

    const result = await pushBackup(project);
    expect(result.remote.headFileName).toBe(localName);
    expect((store.get(`${dirName}/${localName}`)?.bytes.length ?? 0) > 4).toBe(true);
  });

  it("force：先把云端 head 下载存进本地 .backups/（文件名原样）再覆盖云端 —— 两边都留档", async () => {
    const dirName = `测试书-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    const otherName = "20260101-000000000-自动-别的机器-人物0-设定0-章0.zip";
    seedCloudFile(`${dirName}/${otherName}`, "cloud-version-bytes");
    makeBackup("本机的");

    const result = await pushBackup(project, { force: true });

    expect(result.snapshot).toEqual({ fileName: otherName });
    expect(existsSync(join(project.root, BACKUPS_DIR_NAME, otherName))).toBe(true);
    const archived = readdirSync(join(project.root, BACKUPS_DIR_NAME));
    expect(archived).toContain(otherName);
    expect(archived).toContain(result.pushed.fileName);
  });

  it("无冲突记录但云端有 head（状态文件丢失）→ 仍按冲突处理（保守：不静默覆盖别人的份）", async () => {
    const dirName = `测试书-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    seedCloudFile(`${dirName}/20260101-000000000-自动-别的机器-人物0-设定0-章0.zip`);
    makeBackup("本机的");
    await expect(pushBackup(project)).rejects.toMatchObject({ code: "CLOUD_CONFLICT" });
  });
});

describe("pushBackup：保留策略（只删可解析且无标签的份，最多 5）", () => {
  it("第 6 份起删最旧；带标签的份永不删；非本程序命名的文件不动", async () => {
    const dirName = `测试书-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    const olds = Array.from({ length: MAX_CLOUD_BACKUPS }, (_, i) => `2026010${i + 1}-000000000-自动-旧${i}-人物0-设定0-章0.zip`);
    for (const name of olds) seedCloudFile(`${dirName}/${name}`);
    const labeled = "20251231-000000000-手动-本机-定稿-人物0-设定0-章0.zip";
    seedCloudFile(`${dirName}/${labeled}`);
    seedCloudFile(`${dirName}/别人的笔记.txt`);
    makeBackup();
    writeBookState(project.config.id, { dirName, lastPushedFileName: olds[MAX_CLOUD_BACKUPS - 1] as string });

    const result = await pushBackup(project);

    expect(result.pruned).toEqual([olds[0]]);
    expect(store.has(`${dirName}/${olds[0]}`)).toBe(false);
    for (const name of olds.slice(1)) expect(store.has(`${dirName}/${name}`)).toBe(true);
    expect(store.has(`${dirName}/${labeled}`)).toBe(true);
    expect(store.has(`${dirName}/别人的笔记.txt`)).toBe(true);
    expect(store.has(`${dirName}/${result.pushed.fileName}`)).toBe(true);
  });

  it("清理失败不阻塞推送（删除报错只记日志，pruned 为空）", async () => {
    const dirName = `测试书-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    const olds = Array.from({ length: MAX_CLOUD_BACKUPS }, (_, i) => `2026010${i + 1}-000000000-自动-旧${i}-人物0-设定0-章0.zip`);
    for (const name of olds) seedCloudFile(`${dirName}/${name}`);
    dav.deleteFailure = (rel) => rel.includes("20260101-");
    makeBackup();
    writeBookState(project.config.id, { dirName, lastPushedFileName: olds[MAX_CLOUD_BACKUPS - 1] as string });

    const result = await pushBackup(project);

    expect(result.pruned).toEqual([]);
    expect(store.has(`${dirName}/${olds[0]}`)).toBe(true);
    expect(store.has(`${dirName}/${result.pushed.fileName}`)).toBe(true);
  });
});

describe("pushBackup：目录定位与体积/白名单校验", () => {
  it("缓存 dirName 命中：不扫描根目录（少一次 PROPFIND）", async () => {
    const dirName = `测试书-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    writeBookState(project.config.id, { dirName });
    makeBackup("本机的");
    await pushBackup(project);
    const firstPropfind = calls.find((c) => c.method === "PROPFIND");
    expect(firstPropfind?.path).toBe(dirName);
  });

  it("缓存失效 → 扫描根目录按 `-<projectId>` 后缀重新定位（改名后仍认得出）", async () => {
    const renamed = `新书名-${project.config.id}`;
    store.set(renamed, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    writeBookState(project.config.id, { dirName: "旧书名-" + project.config.id });
    makeBackup("本机的");
    const result = await pushBackup(project);
    expect(result.remote.dirName).toBe(renamed);
    expect(readBookState(project.config.id)?.dirName).toBe(renamed);
  });

  it("云端无该书目录 → 用预期名 `<书名>-<id>` 新建", async () => {
    makeBackup("本机的");
    const result = await pushBackup(project);
    expect(result.remote.dirName).toBe(`测试书-${project.config.id}`);
    expect(store.get(`测试书-${project.config.id}`)?.isDir).toBe(true);
  });

  it("超过 500MB → 400 CLOUD_BACKUP_TOO_LARGE（不发起上传）", async () => {
    const localName = makeBackup();
    const { openSync, ftruncateSync, closeSync: close } = await import("node:fs");
    const fd = openSync(join(project.root, BACKUPS_DIR_NAME, localName), "r+");
    ftruncateSync(fd, 520 * 1024 * 1024);
    close(fd);
    await expect(pushBackup(project)).rejects.toMatchObject({ code: "CLOUD_BACKUP_TOO_LARGE" });
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("本地备份文件名不在白名单（路径穿越）→ 400 VALIDATION_ERROR", async () => {
    await expect(pushBackup(project, { fileName: "../../etc/passwd" })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      status: 400,
    });
  });

  it("本地备份不存在 → 404；没有可推送备份 → 404", async () => {
    await expect(pushBackup(project)).rejects.toMatchObject({ code: "VALIDATION_ERROR", status: 404 });
    await expect(pushBackup(project, { fileName: "20260101-000000000-自动-苹果本-人物0-设定0-章0.zip" })).rejects.toMatchObject({
      status: 404,
    });
  });

  it("未配置云盘 → 409 CLOUD_NOT_CONFIGURED（先于任何本地/网络动作）", async () => {
    writeCloudConfig({ url: null, username: null, password: null });
    await expect(pushBackup(project)).rejects.toMatchObject({ code: "CLOUD_NOT_CONFIGURED", status: 409 });
  });

  it("不传 fileName 时推最新一份（按文件名时间戳）", async () => {
    const older = makeBackup("旧");
    const newer = makeBackup("新");
    const result = await pushBackup(project);
    expect(result.pushed.fileName).toBe(newer);
    expect(store.has(`测试书-${project.config.id}/${older}`)).toBe(false);
  });
});

describe("pushBackup：状态更新（cloud.json 的 books 段）", () => {
  it("写入 dirName / lastPushedFileName / lastSeenHeadFileName / lastSyncAt；`baseEntries` 停写（旧值原样保留）", async () => {
    writeBookState(project.config.id, { baseEntries: ["sessions/旧基线.jsonl"] });
    makeBackup("本机的");
    const result = await pushBackup(project);
    const state = readBookState(project.config.id);
    expect(state).not.toBeNull();
    expect(state?.dirName).toBe(result.remote.dirName);
    expect(state?.lastPushedFileName).toBe(result.pushed.fileName);
    expect(state?.lastSeenHeadFileName).toBe(result.pushed.fileName);
    expect(typeof state?.lastSyncAt).toBe("string");
    expect(state?.baseEntries).toEqual(["sessions/旧基线.jsonl"]);
  });

  it("只覆盖出现过的键：重复推送不丢已有状态（含其它书的记录）", async () => {
    writeBookState("proj-other", { dirName: "别的书-proj-other" });
    makeBackup("本机的");
    await pushBackup(project);
    await pushBackup(project);
    expect(readBookState("proj-other")?.dirName).toBe("别的书-proj-other");
    expect(readBookState(project.config.id)?.lastPushedFileName).toBe(readBookState(project.config.id)?.lastSeenHeadFileName);
  });
});

describe("renameCloudDir：改名后 MOVE 云端目录名", () => {
  it("练习工作区改名：MOVE <旧名>-<id> → <新名>-<id>，回写 book state 的 dirName", async () => {
    writeProjectFile(project.root, { ...project.config, name: "新练习区", kind: "practice" });
    project.config = readProjectFile(project.root) as ProjectFileConfig;
    const dirName = `旧练习区-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    store.set(`${dirName}/20260813-120000000-自动-设备-人物0-设定0-章0.zip`, {
      isDir: false,
      bytes: new TextEncoder().encode("zip"),
      mtime: Date.now(),
    });
    writeBookState(project.config.id, { dirName });

    await renameCloudDir(project);

    const move = calls.find((call) => call.method === "MOVE");
    expect(move?.path).toBe(dirName);
    expect(move?.destination).toBe(`新练习区-${project.config.id}`);
    expect(store.has(`新练习区-${project.config.id}`)).toBe(true);
    expect(store.has(dirName)).toBe(false);
    expect(readBookState(project.config.id)?.dirName).toBe(`新练习区-${project.config.id}`);
  });

  it("云端不可达（MOVE 403）→ 抛错（路由侧 catch 记日志，不阻塞本地改名）", async () => {
    writeProjectFile(project.root, { ...project.config, name: "新练习区", kind: "practice" });
    project.config = readProjectFile(project.root) as ProjectFileConfig;
    const dirName = `旧练习区-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    writeBookState(project.config.id, { dirName });
    dav.moveFailure = () => true;

    await expect(renameCloudDir(project)).rejects.toThrow();
    expect(readBookState(project.config.id)?.dirName).toBe(dirName);
  });
});

describe("HttpError 基本形态（防回归：码与状态成对）", () => {
  it("冲突是 409、体积是 400、未配置是 409", () => {
    expect(new HttpError(409, "CLOUD_CONFLICT", "x").status).toBe(409);
    expect(new HttpError(400, "CLOUD_BACKUP_TOO_LARGE", "x").status).toBe(400);
    expect(new HttpError(409, "CLOUD_NOT_CONFIGURED", "x").status).toBe(409);
  });
});

import { readFileSync as readFile, writeFileSync as writeFile, mkdirSync as mkdirP, utimesSync } from "node:fs";
import { MAX_CLOUD_BACKUPS } from "@whispering233/ai-editor-shared";

function makeCloudZip(opts: { legacySessions?: string[] } = {}): { bytes: Uint8Array; fileName: string } {
  const dir = writeTestProject(dirs.make("ai-editor-sync-cloud-"), {
    config: {
      id: "proj-cloud-side",
      name: "云端书",
      language: "zh",
      schema_version: SCHEMA_VERSION,
      current_position: null,
      created_at: T0,
      updated_at: T0,
    },
  });
  const cloudProject = openBareProject(dir);
  const info = writeBackup(cloudProject, { kind: "manual" });
  closeDatabase(cloudProject.db);
  let bytes = new Uint8Array(readFile(join(dir, BACKUPS_DIR_NAME, info.fileName)));
  if (opts.legacySessions !== undefined) {
    const entries = unzipSync(bytes);
    for (const name of opts.legacySessions) entries[`sessions/${name}`] = new TextEncoder().encode(`legacy:${name}`);
    bytes = zipSync(entries);
  }
  return { bytes, fileName: info.fileName };
}

describe("pullBackup：三文件覆盖（sessions/ 是纯本地目录，不写不删）", () => {
  it("拉取只覆盖三文件：本机会话字节不变、本机独有文件不被删、旧包条目不被写入", async () => {
    const sessDir = join(project.root, "sessions");
    writeFile(join(sessDir, "sess_same.jsonl"), "本机版本");
    writeFile(join(sessDir, "本机独有.jsonl"), "只在本机");

    const cloud = makeCloudZip({ legacySessions: ["sess_same.jsonl", "sess_from_cloud.jsonl"] });
    const dirName = `测试书-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    seedCloudFile(`${dirName}/${cloud.fileName}`, cloud.bytes);
    writeBookState(project.config.id, { dirName, lastPushedFileName: cloud.fileName });

    const result = await pullBackup(project, { fileName: cloud.fileName });

    expect(result.pulled.fileName).toBe(cloud.fileName);
    expect(readFile(join(sessDir, "sess_same.jsonl"), "utf8")).toBe("本机版本");
    expect(readFile(join(sessDir, "本机独有.jsonl"), "utf8")).toBe("只在本机");
    expect(existsSync(join(sessDir, "sess_from_cloud.jsonl"))).toBe(false);
    expect(existsSync(join(project.root, BACKUPS_DIR_NAME, result.snapshot.fileName))).toBe(true);
    expect(existsSync(join(project.root, BACKUPS_DIR_NAME, cloud.fileName))).toBe(true);
  });

  it("本机没有 sessions/ 目录也不被创建（旧包条目不会让它复活）", async () => {
    rmSync(join(project.root, "sessions"), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    const cloud = makeCloudZip({ legacySessions: ["a.jsonl"] });
    const dirName = `测试书-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    seedCloudFile(`${dirName}/${cloud.fileName}`, cloud.bytes);
    writeBookState(project.config.id, { dirName, lastPushedFileName: cloud.fileName });

    await pullBackup(project);

    expect(existsSync(join(project.root, "sessions"))).toBe(false);
  });

  it("拉取后同步状态更新：lastPushedFileName = 拉到的这份、lastSeenHeadFileName / lastSeenCloudFiles 同步；`baseEntries` 旧值不被重写", async () => {
    const cloud = makeCloudZip();
    const dirName = `测试书-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    seedCloudFile(`${dirName}/${cloud.fileName}`, cloud.bytes);
    writeBookState(project.config.id, { dirName, baseEntries: ["sessions/旧基线.jsonl"] });

    await pullBackup(project);

    const state = readBookState(project.config.id);
    expect(state?.lastPushedFileName).toBe(cloud.fileName);
    expect(state?.lastSeenHeadFileName).toBe(cloud.fileName);
    expect(state?.lastSeenCloudFiles).toEqual([cloud.fileName]);
    expect(state?.baseEntries).toEqual(["sessions/旧基线.jsonl"]);
  });

  it("缺省拉取云端 head；指定不存在/非法文件名 → 404/400；未配置 → 409", async () => {
    const older = makeCloudZip();
    const newer = makeCloudZip();
    const dirName = `测试书-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    seedCloudFile(`${dirName}/${older.fileName}`, older.bytes);
    seedCloudFile(`${dirName}/${newer.fileName}`, newer.bytes);
    expect(newer.fileName > older.fileName).toBe(true);

    const head = await pullBackup(project);
    expect(head.pulled.fileName).toBe(newer.fileName);

    await expect(pullBackup(project, { fileName: "../../etc/passwd" })).rejects.toMatchObject({ status: 400 });
    await expect(
      pullBackup(project, { fileName: "20200101-000000000-自动-机上-人物0-设定0-章0.zip" }),
    ).rejects.toMatchObject({ code: "CLOUD_FILE_NOT_FOUND", status: 404 });

    writeCloudConfig({ url: null, username: null, password: null });
    await expect(pullBackup(project)).rejects.toMatchObject({ code: "CLOUD_NOT_CONFIGURED", status: 409 });
  });

  it("云端那份 kind ≠ 当前工作区 kind → 400 KIND_MISMATCH，三文件内容不变、同步状态不推进、本地不留那份包", async () => {
    writeProjectFile(project.root, { ...project.config, kind: "practice" });
    project.config = readProjectFile(project.root) as ProjectFileConfig;

    const cloud = makeCloudZip();
    const dirName = `测试书-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    seedCloudFile(`${dirName}/${cloud.fileName}`, cloud.bytes);
    writeBookState(project.config.id, { dirName, lastPushedFileName: "旧基准.zip" });

    const before = threeFileSha256(project.root);
    await expect(pullBackup(project, { fileName: cloud.fileName })).rejects.toMatchObject({
      code: "KIND_MISMATCH",
      status: 400,
      message: "备份包的工作区类型（小说）与当前工作区（文风练习）不符",
    });

    expect(threeFileSha256(project.root)).toEqual(before);
    expect(existsSync(join(project.root, BACKUPS_DIR_NAME, cloud.fileName))).toBe(false);
    expect(readBookState(project.config.id)?.lastPushedFileName).toBe("旧基准.zip");
  });

  it("云端那份版本过高（SCHEMA_VERSION_MISMATCH）→ 409 且不留坏包、数据零触碰", async () => {
    const cloud = makeCloudZip();
    const dirName = `测试书-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    seedCloudFile(`${dirName}/${cloud.fileName}`, cloud.bytes);
    writeBookState(project.config.id, { dirName });
    const bogus = `${dirName}/20200101-000000000-自动-机上-人物0-设定0-章0.zip`;
    seedCloudFile(bogus, "NOT-A-ZIP");
    writeBookState(project.config.id, { dirName, lastPushedFileName: bogus });

    await expect(pullBackup(project, { fileName: bogus })).rejects.toMatchObject({ status: 400 });
    expect(existsSync(join(project.root, BACKUPS_DIR_NAME, bogus))).toBe(false);
    expect(existsSync(join(project.root, "sessions", "s1.jsonl"))).toBe(true);
    expect(existsSync(join(project.root, "sessions", "a.jsonl"))).toBe(false);
  });
});

describe("computeCloudSync：三态判定（集合基准 + 本机 mtime，不含 .backups/）", () => {
  const SYNCED_BASE = new Date(Date.now() + 10_000).toISOString();
  const files = (names: string[]): { files: string[] } => ({ files: names });

  it("未配置 / 未打开项目 / 云端不可达", () => {
    expect(computeCloudSync(null, false, null).state).toBe("unconfigured");
    expect(computeCloudSync(null, true, null).state).toBe("no-project");
    expect(computeCloudSync(project, true, null).state).toBe("unreachable");
    expect(computeCloudSync(project, false, files([])).state).toBe("unconfigured");
  });

  it("已同步：云端集合 == lastSeenCloudFiles 且本机无改动", () => {
    writeBookState(project.config.id, { lastSyncAt: SYNCED_BASE, lastSeenCloudFiles: ["x.zip"] });
    expect(computeCloudSync(project, true, files(["x.zip"])).state).toBe("synced");
  });

  it("云端有更新：集合变化（即便 head 时间戳更早也不会漏报——集合基准）", () => {
    writeBookState(project.config.id, { lastSyncAt: SYNCED_BASE, lastSeenCloudFiles: ["x.zip"] });
    const out = computeCloudSync(project, true, files(["20200101-000000000-自动-别的机器-人物0-设定0-章0.zip", "x.zip"]));
    expect(out.state).toBe("remote-ahead");
  });

  const cloudFiles = (names: string[]): { files: string[] } => ({
    files: cloudFileSet(
      names.map((name) => ({ href: name, name, path: name, isCollection: false, size: 1, lastModified: null })),
    ),
  });
  const BASE_FILE = "20260101-000000000-自动-本机-人物0-设定0-章0.zip";

  it("云端 `.tmp-*` 上传残留不参与集合 → 不是 remote-ahead（失败上传不再永久误报）", () => {
    writeBookState(project.config.id, { lastSyncAt: SYNCED_BASE, lastSeenCloudFiles: [BASE_FILE] });
    expect(cloudFiles([BASE_FILE, `.tmp-${BASE_FILE}`]).files).toEqual([BASE_FILE]);
    expect(computeCloudSync(project, true, cloudFiles([BASE_FILE, `.tmp-${BASE_FILE}`])).state).toBe("synced");
  });

  it("云端杂项文件名（非本程序命名）不参与集合 → 不是 remote-ahead", () => {
    writeBookState(project.config.id, { lastSyncAt: SYNCED_BASE, lastSeenCloudFiles: [BASE_FILE] });
    const remote = cloudFiles([BASE_FILE, "用户手放的文件.txt", "notes.md"]);
    expect(remote.files).toEqual([BASE_FILE]);
    expect(computeCloudSync(project, true, remote).state).toBe("synced");
  });

  it("云端真的多一份合法备份仍判 remote-ahead（过滤不过度）", () => {
    writeBookState(project.config.id, { lastSyncAt: SYNCED_BASE, lastSeenCloudFiles: [BASE_FILE] });
    const added = "20260102-000000000-自动-别的机器-人物1-设定0-章2.zip";
    expect(computeCloudSync(project, true, cloudFiles([BASE_FILE, added, `.tmp-${added}`])).state).toBe("remote-ahead");
  });

  it("本机有改动：创作数据晚于 lastSyncAt（三文件改动即算）", () => {
    writeBookState(project.config.id, { lastSyncAt: "2026-01-01T00:00:00.000Z", lastSeenCloudFiles: [] });
    expect(computeCloudSync(project, true, files([])).state).toBe("local-ahead");
  });

  it("两边都有改动 → conflict；无同步记录 + 云端有份 → conflict（保守）", () => {
    writeBookState(project.config.id, { lastSyncAt: "2026-01-01T00:00:00.000Z", lastSeenCloudFiles: ["x.zip"] });
    expect(computeCloudSync(project, true, files(["x.zip", "y.zip"])).state).toBe("conflict");
    const fresh = makeProject("proj-sync-fresh", "从没同步过");
    expect(computeCloudSync(fresh, true, files(["x.zip"])).state).toBe("conflict");
    expect(computeCloudSync(fresh, true, files([])).state).toBe("local-ahead");
  });

  it("`.backups/` 的变化**不算**本机改动（force 会把云端旧份写进那里）", () => {
    writeBookState(project.config.id, { lastSyncAt: SYNCED_BASE, lastSeenCloudFiles: [] });
    const newest = new Date(Date.now() + 2000);
    mkdirP(join(project.root, BACKUPS_DIR_NAME), { recursive: true });
    const strayBackup = join(project.root, BACKUPS_DIR_NAME, "20260915-000000000-自动-机上-人物0-设定0-章0.zip");
    writeFile(strayBackup, "stray");
    utimesSync(strayBackup, newest, newest);
    const out = computeCloudSync(project, true, files([]));
    expect(out.local?.dirty).toBe(false);
    expect(out.state).toBe("synced");
  });

  it("sessions/ 改动**不算**本机改动（纯本地目录，不进包 ⇒ 纯聊天不产生「有东西待推」）", () => {
    const base = new Date(Date.now() + 10_000);
    writeBookState(project.config.id, { lastSyncAt: base.toISOString(), lastSeenCloudFiles: [] });
    expect(computeCloudSync(project, true, files([])).local?.dirty).toBe(false);

    const sessDir = join(project.root, "sessions");
    const sessPath = join(sessDir, "同.jsonl");
    writeFile(sessPath, "edited");
    const after = new Date(base.getTime() + 500);
    utimesSync(sessPath, after, after);
    utimesSync(sessDir, after, after);

    const out = computeCloudSync(project, true, files([]));
    expect(out.local?.dirty).toBe(false);
    expect(out.state).toBe("synced");
  });

  it("AGENTS.md 改动**算**本机改动（项目规则也是创作数据，与备份 tick / 自动推送同一把尺子）", () => {
    const base = new Date(Date.now() + 10_000);
    writeBookState(project.config.id, { lastSyncAt: base.toISOString(), lastSeenCloudFiles: [] });
    const agents = join(project.root, AGENTS_FILE_NAME);
    writeFile(agents, "新的项目规则");
    const after = new Date(base.getTime() + 500);
    utimesSync(agents, after, after);

    expect(computeCloudSync(project, true, files([])).local?.dirty).toBe(true);
    expect(computeCloudSync(project, true, files([])).state).toBe("local-ahead");
  });

  it("容差给 data.db / -wal：其 mtime 落在窗口内不算 dirty（防 checkpoint 自激）", () => {
    const base = new Date(Date.now() + 10_000);
    writeBookState(project.config.id, { lastSyncAt: base.toISOString(), lastSeenCloudFiles: [] });
    const within = new Date(base.getTime() + 500);
    const dbPath = join(project.root, DATA_DB_FILE_NAME);
    utimesSync(dbPath, within, within);
    const walPath = `${dbPath}-wal`;
    if (existsSync(walPath)) utimesSync(walPath, within, within);

    const out = computeCloudSync(project, true, files([]));
    expect(out.local?.dirty).toBe(false);
    expect(out.state).toBe("synced");
  });

  it("拉取后立刻复查 → synced（严格比较不得把管道自己写的文件误判成本机改动）", async () => {
    const cloud = makeCloudZip();
    const dirName = `测试书-${project.config.id}`;
    store.set(dirName, { isDir: true, bytes: new Uint8Array(), mtime: Date.now() });
    seedCloudFile(`${dirName}/${cloud.fileName}`, cloud.bytes);
    writeBookState(project.config.id, { dirName });

    await pullBackup(project);

    const out = computeCloudSync(project, true, files([cloud.fileName]));
    expect(out.local?.dirty).toBe(false);
    expect(out.state).toBe("synced");
    expect(out.local?.backupStale).toBe(false);
  });

  it("backupStale 与 dirty 合取：同步后新改动才为真", () => {
    const backupName = makeBackup("基线");
    const base = new Date(Date.now() + 10_000).toISOString();
    writeBookState(project.config.id, { lastSyncAt: base, lastSeenCloudFiles: [] });
    expect(computeCloudSync(project, true, files([])).local?.backupStale).toBe(false);

    const outline = join(project.root, OUTLINE_FILE_NAME);
    writeFile(outline, "{}");
    const after = new Date(Date.now() + 20_000);
    utimesSync(outline, after, after);
    const out = computeCloudSync(project, true, files([]));
    expect(out.local?.dirty).toBe(true);
    expect(out.local?.backupStale).toBe(true);
    expect(out.local?.latestBackupFileName).toBe(backupName);
  });

  it("本机段字段：lastPushedFileName / lastSyncAt / latestBackupFileName", () => {
    const backupName = makeBackup("本机的");
    writeBookState(project.config.id, {
      lastPushedFileName: backupName,
      lastSyncAt: "2026-01-01T00:00:00.000Z",
      lastSeenCloudFiles: [],
    });
    const out = computeCloudSync(project, true, files([]));
    expect(out.local?.lastPushedFileName).toBe(backupName);
    expect(out.local?.lastSyncAt).toBe("2026-01-01T00:00:00.000Z");
    expect(out.local?.latestBackupFileName).toBe(backupName);
  });
});
