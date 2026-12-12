import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile, writeFile, copyFile, rm, rename, readdir } from "node:fs/promises";
import { join, dirname } from "node:path";

const packageDir = process.cwd();
const packageJsonPath = join(packageDir, "package.json");
const backupPath = join(packageDir, ".package.json.publish-backup");

async function writeAtomic(path, content) {
  const tempPath = `${path}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tempPath, content, "utf-8");
  await rename(tempPath, path);
}

let dirty = false;

function restoreSync() {
  if (!dirty) return;
  try {
    writeFileSync(packageJsonPath, readFileSync(backupPath));
    rmSync(backupPath, { force: true });
  } catch {
  } finally {
    dirty = false;
  }
}

process.on("exit", restoreSync);
process.on("SIGINT", () => {
  restoreSync();
  process.exit(130);
});
process.on("SIGTERM", () => {
  restoreSync();
  process.exit(143);
});

async function restoreStaleBackup() {
  let original;
  try {
    original = await readFile(backupPath, "utf-8");
  } catch {
    return;
  }
  try {
    await writeAtomic(packageJsonPath, original);
    await rm(backupPath, { force: true });
    process.stderr.write("[prepack] 检测到上次中断残留的备份，已先恢复 package.json\n");
  } catch (error) {
    throw new Error(`检测到中断残留备份，但恢复失败：${String(error)}`);
  }
}

async function findWorkspaceRoot(startDir) {
  let dir = startDir;
  for (let i = 0; i < 10; i++) {
    try {
      await readFile(join(dir, "pnpm-workspace.yaml"), "utf-8");
      return dir;
    } catch {
      dir = dirname(dir);
    }
  }
  throw new Error("Could not find workspace root (pnpm-workspace.yaml)");
}

async function loadWorkspaceVersions(workspaceRoot) {
  const packagesDir = join(workspaceRoot, "packages");
  const entries = await readdir(packagesDir, { withFileTypes: true });
  const versions = new Map();
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    try {
      const raw = await readFile(join(packagesDir, entry.name, "package.json"), "utf-8");
      const pkg = JSON.parse(raw);
      versions.set(pkg.name, pkg.version);
    } catch {
    }
  }
  return versions;
}

function normalizeWorkspaceSpecifier(specifier, version) {
  const value = specifier.slice("workspace:".length);
  if (value === "*" || value === "") return version;
  if (value === "^") return `^${version}`;
  if (value === "~") return `~${version}`;
  return value;
}

async function main() {
  await restoreStaleBackup();
  const raw = await readFile(packageJsonPath, "utf-8");
  const pkg = JSON.parse(raw);

  let hasWorkspaceDeps = false;
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies", "devDependencies"]) {
    const deps = pkg[field];
    if (!deps) continue;
    for (const specifier of Object.values(deps)) {
      if (typeof specifier === "string" && specifier.startsWith("workspace:")) {
        hasWorkspaceDeps = true;
        break;
      }
    }
    if (hasWorkspaceDeps) break;
  }
  if (!hasWorkspaceDeps) {
    process.stderr.write(`[prepack] ${pkg.name}: 无 workspace: 依赖，跳过\n`);
    return;
  }

  const workspaceRoot = await findWorkspaceRoot(packageDir);
  const versions = await loadWorkspaceVersions(workspaceRoot);

  await copyFile(packageJsonPath, backupPath);
  dirty = true;

  for (const field of ["dependencies", "optionalDependencies", "peerDependencies", "devDependencies"]) {
    const deps = pkg[field];
    if (!deps) continue;
    for (const [name, specifier] of Object.entries(deps)) {
      if (typeof specifier !== "string" || !specifier.startsWith("workspace:")) continue;
      const version = versions.get(name);
      if (!version) {
        throw new Error(`Unable to resolve workspace dependency version for "${name}"`);
      }
      deps[name] = normalizeWorkspaceSpecifier(specifier, version);
    }
  }

  await writeAtomic(packageJsonPath, `${JSON.stringify(pkg, null, 2)}\n`);
  process.stderr.write(`[prepack] ${pkg.name}: workspace:* 已替换为真实版本号\n`);

  const verifyRaw = await readFile(packageJsonPath, "utf-8");
  const verifyPkg = JSON.parse(verifyRaw);
  const violations = [];
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
    const deps = verifyPkg[field];
    if (!deps) continue;
    for (const [name, specifier] of Object.entries(deps)) {
      if (typeof specifier === "string" && specifier.startsWith("workspace:")) {
        violations.push(`  ${field}.${name}: ${specifier}`);
      }
    }
  }
  if (violations.length > 0) {
    process.stderr.write(
      `[prepack] FATAL: workspace: 引用残留！\n${violations.join("\n")}\n`,
    );
    const original = await readFile(backupPath, "utf-8");
    await writeAtomic(packageJsonPath, original);
    await rm(backupPath, { force: true });
    dirty = false;
    process.exit(1);
  }

  dirty = false;
}

await main();
