#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pkgDir = dirname(dirname(fileURLToPath(import.meta.url)));
const workspaceRoot = join(pkgDir, "..", "..");
const packageName = "ai-editor-desktop";
const deployDir = join(pkgDir, ".deploy");
const deployApp = join(deployDir, "app");

const SHELL_COMMANDS = new Set(["pnpm", "npm"]);

function assertUpdateAssetNames() {
  const releaseDir = join(pkgDir, "release");
  const infoFiles = readdirSync(releaseDir).filter((name) => /^latest.*\.ya?ml$/.test(name));
  if (infoFiles.length === 0) {
    throw new Error(`打包校验失败：${releaseDir} 下没有 latest*.yml——检查 electron-builder.yml 的 publish 段与目标平台`);
  }
  for (const infoFile of infoFiles) {
    const text = readFileSync(join(releaseDir, infoFile), "utf8");
    const names = [...text.matchAll(/^\s*-?\s*(?:url|path):\s*(\S+)\s*$/gm)].map((m) => m[1]);
    if (names.length === 0) {
      throw new Error(`打包校验失败：${infoFile} 里没有 url/path 字段`);
    }
    for (const name of new Set(names)) {
      if (!existsSync(join(releaseDir, name))) {
        throw new Error(
          `打包校验失败：${infoFile} 的 url=${name} 在 release/ 下没有同名产物——资产名与元数据不一致会让自动更新 404`,
        );
      }
    }
  }
}

function run(cmd, args, cwd = pkgDir) {
  execFileSync(cmd, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32" && SHELL_COMMANDS.has(cmd),
  });
}

function assertSpaBundled() {
  const spaIndex = join(
    deployApp,
    "node_modules",
    "@whispering233",
    "ai-editor-server",
    "client-dist",
    "index.html",
  );
  if (!existsSync(spaIndex)) {
    throw new Error(
      `打包校验失败：deploy 产物缺 SPA（${spaIndex}）——请先 pnpm -r build，再重跑（脚本会先执行 copy-client-dist）`,
    );
  }
}

rmSync(deployDir, { recursive: true, force: true });

try {
  run(process.execPath, [join(workspaceRoot, "scripts", "copy-client-dist.mjs")]);

  run("pnpm", ["--filter", packageName, "deploy", "--prod", deployApp]);
  assertSpaBundled();

  run("pnpm", [
    "exec",
    "electron-builder",
    "--config",
    "electron-builder.yml",
    ...process.argv.slice(2),
    "--publish",
    "never",
  ]);

  assertUpdateAssetNames();
} finally {
  rmSync(deployDir, { recursive: true, force: true });
  try {
    run("pnpm", ["install", "--frozen-lockfile"]);
  } catch {
    console.warn("[pack] 冻结安装恢复失败（不影响已产出的安装包）");
  }
}
