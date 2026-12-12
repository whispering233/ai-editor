import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AGENTS_FILE_NAME,
  closeDatabase,
  OUTLINE_FILE_NAME,
  SCHEMA_VERSION,
  writeOutlineFile,
} from "@whispering233/ai-editor-db";
import {
  hasFileChangesSince,
  hasUnbackedChanges,
  latestParseableBackupTime,
  setProjectTick,
  startAutoBackup,
  stopAutoBackup,
  writeBackup,
} from "../backup.js";
import type { ProjectContext } from "../project-context.js";
import { initCloudState, readBookState, writeBookState, writeCloudConfig } from "./state.js";
import { pushBackup } from "./sync.js";
import { autoPushAfterManualBackup, autoPushOnClose, maybeAutoPush } from "./auto-push.js";
import { openBareProject, stubFakeDav, tempDirs, writeTestProject } from "../test-support/index.js";
import type { FakeDav } from "../test-support/index.js";

const BASE = "https://dav.example.com/dav";
const USER = "u@example.com";
const PASSWORD = "app-pw";
const T0 = "2026-08-01T10:00:00Z";

let dav: FakeDav;

function putCount(): number {
  return dav.calls.filter((c) => c.method === "PUT").length;
}

const dirs = tempDirs();
let cloudRoot: string;
let project: ProjectContext;

function makeProject(id = "proj-autopush-1", name = "自动推送测试书"): ProjectContext {
  const dir = dirs.make("ai-editor-autopush-");
  writeTestProject(dir, {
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
  return openBareProject(dir);
}

function writeAfter(rel: string, baseMs: number, deltaMs = 60_000): void {
  const full = join(project.root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, `x-${rel}`);
  const at = new Date(baseMs + deltaMs);
  utimesSync(full, at, at);
}

function makeBackupAndBaseline(): number {
  writeBackup(project, { kind: "manual" });
  const base = Date.now();
  writeBookState(project.config.id, { lastSyncAt: new Date(base).toISOString() });
  return base;
}

function changeOutlineAfter(baseMs: number, deltaMs = 60_000): void {
  const at = new Date(baseMs + deltaMs);
  writeOutlineFile(project.root, { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] });
  utimesSync(join(project.root, OUTLINE_FILE_NAME), at, at);
}

function changeCoveredByBackup(rel: string): void {
  const now = Date.now();
  writeBookState(project.config.id, { lastSyncAt: new Date(now - 300_000).toISOString() });
  if (rel === OUTLINE_FILE_NAME) changeOutlineAfter(now - 120_000, 0);
  else writeAfter(rel, now - 120_000, 0);
  writeBackup(project, { kind: "auto" });
}

beforeEach(() => {
  dav = stubFakeDav(BASE);
  cloudRoot = dirs.make("ai-editor-autopush-root-");
  initCloudState(cloudRoot);
  writeCloudConfig({ url: BASE, username: USER, password: PASSWORD, autoPush: true });
  project = makeProject();
});

afterEach(() => {
  stopAutoBackup();
  setProjectTick({});
  closeDatabase(project.db);
  initCloudState(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("自动推送：开关与三条触发路径", () => {
  it("autoPush 关：三条路径都不推（零网络请求，也不写任何自动推送状态）", async () => {
    writeCloudConfig({ autoPush: false });
    const base = makeBackupAndBaseline();
    writeAfter(AGENTS_FILE_NAME, base);

    expect(await maybeAutoPush(project)).toBe(false);
    await autoPushOnClose(project);
    await autoPushAfterManualBackup(project);

    expect(dav.calls).toEqual([]);
    expect(readBookState(project.config.id)?.lastAutoPushAt).toBeUndefined();
    expect(readBookState(project.config.id)?.lastAutoPushError).toBeUndefined();
  });

  it("纯聊天变更（只动 sessions/）不触发定时推送；AGENTS.md（创作数据）变更即推一次", async () => {
    makeBackupAndBaseline();
    writeAfter(join("sessions", "s2.jsonl"), Date.now() - 60_000, 0);

    expect(await maybeAutoPush(project)).toBe(false);
    expect(putCount()).toBe(0);
    expect(readBookState(project.config.id)?.lastAutoPushAt).toBeUndefined();

    changeCoveredByBackup(AGENTS_FILE_NAME);

    expect(await maybeAutoPush(project)).toBe(true);
    expect(putCount()).toBe(1);
    expect(readBookState(project.config.id)?.lastAutoPushAt).toBeTypeOf("string");
    expect(readBookState(project.config.id)?.lastAutoPushError).toBeUndefined();
  });

  it("节流（注入 throttleMs 与假时钟）：窗口内的第二次变更不推，越过窗口即推", async () => {
    changeCoveredByBackup(AGENTS_FILE_NAME);
    let clock = Date.now();
    const push = (): Promise<boolean> => maybeAutoPush(project, { throttleMs: 1000, now: () => clock });

    expect(await push()).toBe(true);
    expect(readBookState(project.config.id)?.lastAutoPushAt).toBe(new Date(clock).toISOString());
    expect(putCount()).toBe(1);

    changeCoveredByBackup(AGENTS_FILE_NAME);
    expect(await push()).toBe(false);
    expect(putCount()).toBe(1);

    clock += 1000;
    expect(await push()).toBe(true);
    expect(putCount()).toBe(2);
  });

  it("关闭项目：三文件改动未进最新备份则跳过；已被备份涵盖则推一次（不受节流、不推进 lastAutoPushAt）；纯聊天不推", async () => {
    changeCoveredByBackup(AGENTS_FILE_NAME);
    expect(await maybeAutoPush(project, { throttleMs: 10 * 60_000 })).toBe(true);
    const throttledAt = readBookState(project.config.id)?.lastAutoPushAt;

    const backupAt = latestParseableBackupTime(project);
    expect(backupAt).not.toBeNull();
    changeOutlineAfter(backupAt!.getTime(), 1);
    const beforeSkip = putCount();
    await autoPushOnClose(project);
    expect(putCount()).toBe(beforeSkip);
    expect(readBookState(project.config.id)?.lastAutoPushError).toBeUndefined();

    changeCoveredByBackup(OUTLINE_FILE_NAME);
    await autoPushOnClose(project);
    expect(putCount()).toBe(beforeSkip + 1);
    expect(readBookState(project.config.id)?.lastAutoPushAt).toBe(throttledAt);
    expect(readBookState(project.config.id)?.lastAutoPushError).toBeUndefined();

    writeBookState(project.config.id, { lastSyncAt: new Date(Date.now() + 10_000).toISOString() });
    writeAfter(join("sessions", "s2.jsonl"), Date.now());
    const beforeChat = putCount();
    await autoPushOnClose(project);
    expect(putCount()).toBe(beforeChat);

    changeCoveredByBackup(AGENTS_FILE_NAME);
    await autoPushOnClose(project);
    expect(putCount()).toBe(beforeChat + 1);
  });

  it("关闭项目：云盘不可达时不抛，只写 lastAutoPushError（关闭语义不受影响）", async () => {
    changeCoveredByBackup(AGENTS_FILE_NAME);
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("network down"))),
    );

    await expect(autoPushOnClose(project)).resolves.toBeUndefined();

    const err = readBookState(project.config.id)?.lastAutoPushError;
    expect(err?.code).toBe("CLOUD_UNREACHABLE");
    expect(err?.message).toContain("无法连接云盘");
    expect(err?.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("手动备份后：无条件立刻推一次（未到节流），不推进节流基准；**同一份重复推 = 零上传**", async () => {
    changeCoveredByBackup(AGENTS_FILE_NAME);
    expect(await maybeAutoPush(project, { throttleMs: 10 * 60_000 })).toBe(true);
    const throttledAt = readBookState(project.config.id)?.lastAutoPushAt;

    await autoPushAfterManualBackup(project);
    expect(putCount()).toBe(1);
    expect(readBookState(project.config.id)?.lastAutoPushAt).toBe(throttledAt);

    writeBackup(project, { kind: "manual", name: "新一份" });
    await autoPushAfterManualBackup(project);
    expect(putCount()).toBe(2);
    expect(readBookState(project.config.id)?.lastAutoPushAt).toBe(throttledAt);
  });

  it("本机没有任何备份：跳过（不写 lastAutoPushError、零网络请求）", async () => {
    const base = Date.now();
    writeBookState(project.config.id, { lastSyncAt: new Date(base).toISOString() });
    writeAfter(AGENTS_FILE_NAME, base);

    expect(await maybeAutoPush(project)).toBe(false);
    await autoPushOnClose(project);
    await autoPushAfterManualBackup(project);

    expect(dav.calls).toEqual([]);
    expect(readBookState(project.config.id)?.lastAutoPushError).toBeUndefined();
    expect(readBookState(project.config.id)?.lastAutoPushAt).toBeUndefined();
  });
});

  it("失败标记的清除是**任何一次推送成功**就清（手动推送成功后台账不再残留）", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("ECONNREFUSED")));
    await maybeAutoPush(project);
    dav = stubFakeDav(BASE);
    writeBookState(project.config.id, {
      lastAutoPushError: { code: "CLOUD_UNREACHABLE", message: "旧失败", at: T0 },
    });
    expect(readBookState(project.config.id)?.lastAutoPushError?.code).toBe("CLOUD_UNREACHABLE");

    writeBackup(project, { kind: "manual" });
    await pushBackup(project);
    expect(readBookState(project.config.id)?.lastAutoPushError).toBeUndefined();
  });

  it("卡 B：有改动未进最新备份（backupStale）→ 定时与关闭项目路径都跳过（零网络请求、不写失败标记）", async () => {
    makeBackupAndBaseline();
    const backupAt = latestParseableBackupTime(project);
    expect(backupAt).not.toBeNull();
    changeOutlineAfter(backupAt!.getTime(), 1);
    expect(hasUnbackedChanges(project)).toBe(true);

    const before = putCount();
    expect(await maybeAutoPush(project)).toBe(false);
    await autoPushOnClose(project);
    expect(putCount()).toBe(before);
    expect(readBookState(project.config.id)?.lastAutoPushError).toBeUndefined();
    changeOutlineAfter(Date.now() - 60_000, 0);
    writeBackup(project, { kind: "manual" });
    expect(hasUnbackedChanges(project)).toBe(false);
  });

  it("卡 B：手动备份后的路径不受 backupStale 限制（刚生成的份必然最新）", async () => {
    makeBackupAndBaseline();
    writeBackup(project, { kind: "manual" });
    expect(hasUnbackedChanges(project)).toBe(false);
    const before = putCount();
    await autoPushAfterManualBackup(project);
    expect(putCount()).toBeGreaterThan(before);
  });

describe("hasFileChangesSince：唯一一把尺子（三文件 + data.db-wal + 可选项目文件，排除 sessions/）", () => {
  it("只动 sessions/ → **不算**变更（会话是纯本地目录，不进包）", () => {
    const base = makeBackupAndBaseline();
    writeAfter(join("sessions", "s2.jsonl"), base);

    expect(hasFileChangesSince(project, new Date(base))).toBe(false);
  });

  it("动 outline.json / data.db-wal → 算变更", () => {
    const base = makeBackupAndBaseline();
    changeOutlineAfter(base);

    expect(hasFileChangesSince(project, new Date(base))).toBe(true);
  });

  it("动 AGENTS.md（项目规则）→ 算变更（改规则等同写正文）", () => {
    const base = makeBackupAndBaseline();
    writeAfter(AGENTS_FILE_NAME, base);

    expect(hasFileChangesSince(project, new Date(base))).toBe(true);
  });

  it("AGENTS.md 缺失（从未有规则）→ 不算变更（不能每 tick 都备份/推送）", () => {
    const base = makeBackupAndBaseline();

    expect(hasFileChangesSince(project, new Date(base))).toBe(false);
  });

  it("动 prompts.json（书级提示词）→ 算变更（改提示词等同写正文）", () => {
    const base = makeBackupAndBaseline();
    writeAfter("prompts.json", base);

    expect(hasFileChangesSince(project, new Date(base))).toBe(true);
  });

  it("prompts.json 缺失 → 不算变更", () => {
    const base = makeBackupAndBaseline();

    expect(hasFileChangesSince(project, new Date(base))).toBe(false);
  });
});

describe("排程钩子：自动推送挂在自动备份的同一条 tick 链上（不新增定时器）", () => {
  it("备份频率关闭 → 不排程（连定时器都不挂）", () => {
    const freqOff: ProjectContext = { ...project, config: { ...project.config, backup_frequency_minutes: null } };
    let ticks = 0;
    setProjectTick({
      onTick: () => {
        ticks += 1;
      },
    });

    vi.useFakeTimers();
    startAutoBackup(freqOff);
    try {
      expect(vi.getTimerCount()).toBe(0);
      vi.advanceTimersByTime(24 * 60 * 60_000);
      expect(ticks).toBe(0);
    } finally {
      stopAutoBackup();
      vi.useRealTimers();
    }
  });

  it("备份频率开启 → 按频率排程", () => {
    const freqOn: ProjectContext = { ...project, config: { ...project.config, backup_frequency_minutes: 5 } };
    let ticks = 0;
    setProjectTick({
      onTick: () => {
        ticks += 1;
      },
    });

    vi.useFakeTimers();
    startAutoBackup(freqOn);
    try {
      vi.advanceTimersByTime(80);
      expect(ticks).toBe(0);
      vi.advanceTimersByTime(5 * 60_000);
      expect(ticks).toBe(1);
    } finally {
      stopAutoBackup();
      vi.useRealTimers();
    }
  });
});
