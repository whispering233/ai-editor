#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PUBLISH_ORDER = ["shared", "db", "tools", "agent", "server"];

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const tagArg = args.find((a) => a.startsWith("--tag="))?.slice("--tag=".length);

function tagVersion() {
  const ref = process.env.GITHUB_REF ?? "";
  if (ref.startsWith("refs/tags/")) {
    const tag = ref.slice("refs/tags/".length);
    return tag.startsWith("v") ? tag.slice(1) : tag;
  }
  if (tagArg) return tagArg.startsWith("v") ? tagArg.slice(1) : tagArg;
  return null;
}

function run(cmd, argsList, opts = {}) {
  return execFileSync(cmd, argsList, { encoding: "utf-8", ...opts });
}

function readPkg(dir) {
  return JSON.parse(readFileSync(join(dir, "package.json"), "utf-8"));
}

function packAndCheckWorkspace(pkgDir, pkgName) {
  const tmpDir = mkdtempSync(join(tmpdir(), "ai-editor-publish-"));
  try {
    run("npm", ["pack", "--pack-destination", tmpDir], { cwd: pkgDir, stdio: "pipe" });
    const tgz = readdirSync(tmpDir).find((f) => f.endsWith(".tgz"));
    if (!tgz) throw new Error(`${pkgName}: pack 未产出 tarball`);
    const inner = run("tar", ["-xOf", join(tmpDir, tgz), "package/package.json"], { stdio: "pipe" });
    if (inner.includes("workspace:")) {
      throw new Error(`${pkgName}: tarball 内仍含 "workspace:" 引用（prepack 替换失败），已中止发布`);
    }
    return { tmpDir, tgzPath: join(tmpDir, tgz) };
  } catch (err) {
    rmSync(tmpDir, { recursive: true, force: true });
    throw err;
  }
}

const version = tagVersion();
if (version) console.log(`[publish] tag 版本: v${version}（GITHUB_REF 或 --tag）`);

for (const name of PUBLISH_ORDER) {
  const pkgName = `@whispering233/ai-editor-${name}`;
  const pkgDir = join(process.cwd(), "packages", name);
  const pkg = readPkg(pkgDir);

  if (version && pkg.version !== version) {
    console.error(`[publish] ${pkgName}: 包版本 ${pkg.version} ≠ tag 版本 ${version}——中止（先跑 sync-version 对齐）`);
    process.exit(1);
  }

  let exists = false;
  try {
    const remote = run("npm", ["view", `${pkgName}@${pkg.version}`, "version"], {
      stdio: ["pipe", "pipe", "pipe"],
    }).trim();
    exists = remote.length > 0;
  } catch (err) {
    const stderr = err.stderr ?? "";
    if (!stderr.includes("E404")) {
      console.error(`[publish] ${pkgName}: npm view 失败（非 404，疑似网络/registry 错误），中止：\n${stderr.trim()}`);
      process.exit(1);
    }
    exists = false;
  }
  if (exists) {
    console.log(`[publish] ${pkgName}@${pkg.version} 已存在于 registry，跳过`);
    continue;
  }
  console.log(`[publish] ${pkgName}@${pkg.version} 未发布，${dryRun ? "[dry-run] 跳过发布" : "开始发布"}`);

  const { tmpDir } = packAndCheckWorkspace(pkgDir, pkgName);
  try {
    if (!dryRun) {
      if (name === "server") {
        run("node", ["../../scripts/copy-client-dist.mjs"], { cwd: pkgDir });
      }
      run("node", ["../../scripts/prepare-package-for-publish.mjs"], { cwd: pkgDir });
      delete process.env.NODE_AUTH_TOKEN;
      if (process.env.CI) {
        const hasOidcEnv = Boolean(process.env.ACTIONS_ID_TOKEN_REQUEST_URL && process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN);
        console.log(`[publish] 诊断: OIDC 环境=${hasOidcEnv ? "有" : "无"} npm=${run("npm", ["--version"]).trim()} registry=${run("npm", ["config", "get", "registry"]).trim()}`);
      }
      try {
        run("npm", ["publish", "--access", "public", "--ignore-scripts"], { cwd: pkgDir });
      } finally {
        run("node", ["../../scripts/restore-package-json.mjs"], { cwd: pkgDir });
      }
      console.log(`[publish] ${pkgName}@${pkg.version} 发布成功`);
    } else {
      console.log(`[publish] [dry-run] ${pkgName}@${pkg.version}（tarball 防线已通过，未发布）`);
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

console.log(`[publish] 全部完成（${dryRun ? "dry-run，未真发布" : `已发布 ${PUBLISH_ORDER.length} 包`}）`);
