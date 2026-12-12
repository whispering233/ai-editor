import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  applyPiConfigChange,
  DEFAULT_PI_AGENT_DIR,
  initPiAgentDir,
  readConfiguredAgentDir,
  resolvePiAgentDir,
  writeConfiguredAgentDir,
} from "./pi-agent-dir.js";
import { getSettingsManager, resetModelRuntime } from "./model-runtime.js";

const dirs: string[] = [];
let originalEnv: string | undefined;

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "ai-editor-pi-dir-"));
  dirs.push(dir);
  return dir;
}

function configFile(content: string): string {
  const path = join(tempDir(), "pi.json");
  writeFileSync(path, content);
  return path;
}

beforeEach(() => {
  originalEnv = process.env.PI_CODING_AGENT_DIR;
});

afterEach(() => {
  resetModelRuntime();
  if (originalEnv === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = originalEnv;
  originalEnv = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("解析：配置值 → 缺省", () => {
  it("配置不存在 → 缺省 ~/.ai-editor/pi-agent", () => {
    const path = join(tempDir(), "missing.json");
    expect(readConfiguredAgentDir(path)).toBeNull();
    expect(resolvePiAgentDir(path)).toBe(DEFAULT_PI_AGENT_DIR);
  });

  it("绝对路径的 agentDir 生效", () => {
    const target = join(tempDir(), "pi-agent");
    const path = configFile(JSON.stringify({ agentDir: target }));
    expect(readConfiguredAgentDir(path)).toBe(target);
    expect(resolvePiAgentDir(path)).toBe(target);
  });

  it("相对路径 / 空串 / 非字符串 / 顶层数组 / 坏 JSON → 一律回落缺省（不抛错）", () => {
    const cases = [
      JSON.stringify({ agentDir: "relative/dir" }),
      JSON.stringify({ agentDir: "   " }),
      JSON.stringify({ agentDir: 42 }),
      JSON.stringify(["agentDir"]),
      "{ 坏 JSON",
    ];
    for (const content of cases) {
      const path = configFile(content);
      expect(readConfiguredAgentDir(path)).toBeNull();
      expect(resolvePiAgentDir(path)).toBe(DEFAULT_PI_AGENT_DIR);
    }
  });
});

describe("写：合并写 + 原子写", () => {
  it("只改 agentDir，保留未知键，并自动创建父目录", () => {
    const target = join(tempDir(), "pi-agent");
    const path = join(tempDir(), "nested", ".ai-editor", "pi.json");
    writeConfiguredAgentDir(target, path);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ agentDir: target });

    writeFileSync(path, JSON.stringify({ agentDir: "/old", keepMe: { a: 1 } }));
    writeConfiguredAgentDir(target, path);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ agentDir: target, keepMe: { a: 1 } });
  });
});

describe("落地：env 与生效点", () => {
  it("initPiAgentDir(override) 写 env，且 pi 的 getAgentDir() 认这个变量（反验常量字面量）", () => {
    const target = join(tempDir(), "pi-agent");
    expect(initPiAgentDir(target)).toBe(target);
    expect(process.env.PI_CODING_AGENT_DIR).toBe(target);
    expect(getAgentDir()).toBe(target);
  });

  it("initPiAgentDir() 无参 = 配置值（本机无 pi.json 时为缺省）", () => {
    const dir = initPiAgentDir();
    expect(dir).toBe(resolvePiAgentDir());
    expect(process.env.PI_CODING_AGENT_DIR).toBe(dir);
  });

  it("applyPiConfigChange 换目录后，SettingsManager 立即读新目录的 settings.json", () => {
    const first = tempDir();
    const second = tempDir();
    writeFileSync(join(first, "settings.json"), JSON.stringify({ defaultProvider: "deepseek", defaultModel: "m-1" }));
    writeFileSync(join(second, "settings.json"), JSON.stringify({ defaultProvider: "opencode-go", defaultModel: "m-2" }));

    applyPiConfigChange(first);
    expect(getSettingsManager().getDefaultModel()).toBe("m-1");

    applyPiConfigChange(second);
    expect(getSettingsManager().getDefaultModel()).toBe("m-2");
    expect(process.env.PI_CODING_AGENT_DIR).toBe(second);
  });
});