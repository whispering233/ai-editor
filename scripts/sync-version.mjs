#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const version = args.find((a) => !a.startsWith("--"));

if (!version) {
  console.error("用法: node scripts/sync-version.mjs <version> [--dry-run]");
  process.exit(1);
}
if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) {
  console.error(`版本号格式非法: ${version}（需 semver：主.次.补丁，可含 -预发布 后缀）`);
  process.exit(1);
}

const PACKAGES = ["shared", "db", "tools", "agent", "server", "client", "desktop"];
const rootPkgPath = join(workspaceRoot, "package.json");

async function readJson(path) {
  return JSON.parse(await readFile(path, "utf-8"));
}

async function writeJson(path, obj) {
  await writeFile(path, `${JSON.stringify(obj, null, 2)}\n`, "utf-8");
}

const changed = [];

for (const name of PACKAGES) {
  const path = join(workspaceRoot, "packages", name, "package.json");
  const pkg = await readJson(path);
  if (pkg.version === version) continue;
  changed.push(`${path}: ${pkg.version} → ${version}`);
  if (!dryRun) {
    pkg.version = version;
    await writeJson(path, pkg);
  }
}

const rootPkg = await readJson(rootPkgPath);
if (rootPkg.version !== version) {
  changed.push(`${rootPkgPath}: ${rootPkg.version} → ${version}`);
  if (!dryRun) {
    rootPkg.version = version;
    await writeJson(rootPkgPath, rootPkg);
  }
}

if (changed.length === 0) {
  console.log(`全部包已是 ${version}，无改动`);
} else {
  console.log(dryRun ? `[dry-run] 将改动 ${changed.length} 个文件:` : `已同步 ${changed.length} 个文件到 ${version}:`);
  for (const line of changed) console.log(`  ${line}`);
}

const publishVersions = new Set();
for (const name of PACKAGES) {
  const pkg = await readJson(join(workspaceRoot, "packages", name, "package.json"));
  publishVersions.add(pkg.version);
}
if (publishVersions.size > 1) {
  console.warn(`警告: 发布包版本不一致（${[...publishVersions].join(", ")}）——发布脚本按单版本发布，请先 sync-version 对齐`);
}
