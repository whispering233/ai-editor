#!/usr/bin/env node
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const versionArg = process.argv[2];

const READY_MARKER = "服务已启动";
const SMOKE_TIMEOUT_MS = 20_000;

const SMOKE_KILL_TIMEOUT_MS = 5_000;

const PUBLISHED_PACKAGES = ["shared", "db", "tools", "agent", "server"];
const VISIBILITY_POLLS = 20;
const VISIBILITY_POLL_INTERVAL_MS = 30_000;

function readServerVersion() {
  const path = join(workspaceRoot, "packages", "server", "package.json");
  let raw;
  try {
    raw = readFileSync(path, "utf-8");
  } catch (error) {
    throw new Error(`读不到 server 包 package.json（${path}）：${String(error)}`);
  }
  try {
    return JSON.parse(raw).version;
  } catch (error) {
    throw new Error(`server 包 package.json 不是合法 JSON（${path}）：${String(error)}`);
  }
}

function assert(cond, message) {
  if (!cond) {
    console.error(`[verify] FAIL: ${message}`);
    process.exit(1);
  }
}

function allPackagesVisible() {
  return PUBLISHED_PACKAGES.every((p) => {
    try {
      const out = execFileSync(
        "npm",
        ["view", `@whispering233/ai-editor-${p}@${version}`, "version"],
        { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 },
      );
      return out.trim() === version;
    } catch {
      return false;
    }
  });
}

const version = versionArg ?? readServerVersion();
console.log(`[verify] 安装态验证 @whispering233/ai-editor-server@${version}`);

const installDir = mkdtempSync(join(tmpdir(), "ai-editor-verify-install-"));
const projectDir = mkdtempSync(join(tmpdir(), "ai-editor-verify-proj-"));

try {
  let visible = false;
  for (let attempt = 1; attempt <= VISIBILITY_POLLS && !visible; attempt++) {
    visible = allPackagesVisible();
    if (!visible) {
      if (attempt < VISIBILITY_POLLS) {
        console.warn(
          `[verify] registry 可见性轮询（第 ${attempt}/${VISIBILITY_POLLS} 次：5 包未全部可见 @${version}，${VISIBILITY_POLL_INTERVAL_MS / 1000}s 后重试）`,
        );
        await new Promise((r) => setTimeout(r, VISIBILITY_POLL_INTERVAL_MS));
      }
    }
  }
  if (!visible) {
    console.error(
      `[verify] FAIL: ${PUBLISHED_PACKAGES.length} 包在 ${(VISIBILITY_POLLS * VISIBILITY_POLL_INTERVAL_MS) / 60_000} 分钟内未全部可见 @${version}——版本未发布或网络问题`,
    );
    process.exit(1);
  }
  console.log(`[verify] OK: 5 包 @${version} 已在 registry 可见`);

  console.log(`[verify] npm install --prefix ${installDir} @whispering233/ai-editor-server@${version}`);
  let installOk = false;
  for (let attempt = 1; attempt <= 10 && !installOk; attempt++) {
    try {
      execFileSync(
        "npm",
        ["install", "--prefix", installDir, "--no-fund", "--no-audit", "--loglevel", "error", `@whispering233/ai-editor-server@${version}`],
        { stdio: "inherit", timeout: 300_000 },
      );
      installOk = true;
    } catch {
      if (attempt < 10) {
        console.warn(`[verify] npm install 失败（第 ${attempt} 次，30s 后重试）`);
        await new Promise((r) => setTimeout(r, 30_000));
      }
    }
  }
  if (!installOk) {
    console.error(`[verify] FAIL: npm install 失败（10 次重试后仍失败——疑似版本不存在或网络问题）`);
    process.exit(1);
  }

  const serverPkgPath = join(installDir, "node_modules", "@whispering233", "ai-editor-server", "package.json");
  assert(existsSync(serverPkgPath), `已安装包 package.json 不存在: ${serverPkgPath}`);
  const installedPkg = JSON.parse(readFileSync(serverPkgPath, "utf-8"));
  assert(
    installedPkg.version === version,
    `已安装版本 ${installedPkg.version} ≠ 期望 ${version}`,
  );
  console.log(`[verify] OK: 版本匹配（${installedPkg.version}）`);

  const binPaths = [
    join(installDir, "node_modules", ".bin", "ai-editor"),
    join(installDir, "node_modules", ".bin", "ai-editor.cmd"),
  ];
  assert(binPaths.some((p) => existsSync(p)), `bin 链接不存在: ${binPaths.join(" / ")}`);
  console.log(`[verify] OK: bin 链接存在（${binPaths.find((p) => existsSync(p))}）`);

  const serverIndex = join(installDir, "node_modules", "@whispering233", "ai-editor-server", "dist", "index.js");
  assert(existsSync(serverIndex), `server dist 入口不存在: ${serverIndex}`);
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const child = spawn(process.execPath, [serverIndex, projectDir], {
    env: { ...process.env, AI_EDITOR_PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk.toString()));
  child.stderr.on("data", (chunk) => (output += chunk.toString()));

  const ready = await new Promise((resolveReady) => {
    const timer = setTimeout(() => resolveReady(false), SMOKE_TIMEOUT_MS);
    const onData = () => {
      if (output.includes(READY_MARKER)) {
        clearTimeout(timer);
        resolveReady(true);
      }
    };
    child.stdout.on("data", onData);
    child.on("exit", () => {
      clearTimeout(timer);
      resolveReady(false);
    });
  });

  child.kill("SIGTERM");
  await new Promise((resolveExit) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolveExit(undefined);
      return;
    }
    const killer = setTimeout(() => {
      child.kill("SIGKILL");
      resolveExit(undefined);
    }, SMOKE_KILL_TIMEOUT_MS);
    child.once("exit", () => {
      clearTimeout(killer);
      resolveExit(undefined);
    });
  });
  assert(ready, `服务未在 ${SMOKE_TIMEOUT_MS}ms 内输出「${READY_MARKER}」。进程输出:\n${output}`);
  console.log(`[verify] OK: 冒烟启动成功（输出含「${READY_MARKER}」）`);
  console.log(`[verify] 全部通过：@whispering233/ai-editor-server@${version} 安装态可用`);
} finally {
  rmSync(installDir, { recursive: true, force: true });
  rmSync(projectDir, { recursive: true, force: true });
}
