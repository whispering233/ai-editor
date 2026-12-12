#!/usr/bin/env node
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MENU_READY = "菜单已就绪";
const SERVER_READY = "[desktop] server: http://127.0.0.1:";
const FATAL_MARKERS = ["SyntaxError", "Uncaught Exception"];
const TIMEOUT_MS = 90_000;

const pkgDir = dirname(dirname(fileURLToPath(import.meta.url)));

function fail(lines) {
  for (const line of lines) console.error(line);
  process.exit(1);
}

const exe = join(
  pkgDir,
  "release",
  process.platform === "win32" ? "win-unpacked/ai-editor.exe" : "linux-unpacked/ai-editor",
);
if (!existsSync(exe)) {
  fail([`[smoke] 找不到打包产物 ${exe}——先跑 \`node packages/desktop/scripts/pack.mjs\`（或产物名变了）`]);
}

const userData = mkdtempSync(join(tmpdir(), "ai-editor-smoke-"));
mkdirSync(join(userData, "lib"), { recursive: true });
writeFileSync(join(userData, "desktop.json"), JSON.stringify({ projectRoot: join(userData, "lib") }));
const logFile = join(userData, "logs", "ai-editor.log");
console.log(`[smoke] 启动 ${exe} --user-data-dir=${userData}`);

let output = "";
const child = spawn(exe, [`--user-data-dir=${userData}`], { stdio: ["ignore", "pipe", "pipe"] });
child.stdout.on("data", (chunk) => (output += chunk));
child.stderr.on("data", (chunk) => (output += chunk));

const readLog = () => (existsSync(logFile) ? readFileSync(logFile, "utf8") : "");
const fatalIn = (text) => FATAL_MARKERS.find((marker) => text.includes(marker)) ?? null;

function killTree() {
  if (process.platform !== "win32") {
    child.kill("SIGKILL");
    return;
  }
  try {
    execFileSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
  } catch {
  }
}

const deadline = Date.now() + TIMEOUT_MS;
let fatal = null;
while (Date.now() < deadline) {
  const log = readLog();
  if (log.includes(MENU_READY)) break;
  fatal = fatalIn(log) ?? fatalIn(output);
  if (fatal !== null) break;
  if (child.exitCode !== null || child.signalCode !== null) break;
  await new Promise((resolve) => setTimeout(resolve, 500));
}

const log = readLog();
killTree();

fatal = fatalIn(log) ?? fatalIn(output);
if (fatal !== null) {
  fail([`[smoke] 失败：日志/输出出现致命标记「${fatal}」`, "--- 日志 ---", log, "--- 进程输出 ---", output]);
}
if (log.includes(MENU_READY)) {
  console.log(`[smoke] 通过（主判据）：主进程建出窗口并装好菜单，日志 ${logFile}`);
} else if (log.includes(SERVER_READY)) {
  console.log(`::warning::[smoke] 走退路判据：日志有 server 启动行但没有「${MENU_READY}」（runner 可能无可建窗口的交互会话）——日志 ${logFile}`);
} else {
  fail([
    `[smoke] 失败：${TIMEOUT_MS / 1000}s 内既没有「${MENU_READY}」也没有「${SERVER_READY}」（退出码 / 信号 ${child.exitCode ?? child.signalCode}）`,
    `--- 日志(${logFile}) ---`,
    log,
    "--- 进程输出 ---",
    output,
  ]);
}
process.exit(0);