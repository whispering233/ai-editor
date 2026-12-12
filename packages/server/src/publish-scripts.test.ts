import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../../../scripts/prepare-package-for-publish.mjs", import.meta.url));
const WORKSPACE_NAME = "@whispering233/ai-editor-shared";
const WORKSPACE_VERSION = "9.9.9";

let tmpRoot: string | null = null;

afterEach(() => {
  if (tmpRoot !== null) {
    rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    tmpRoot = null;
  }
});

function fixture(): { pkgDir: string; backupPath: string } {
  tmpRoot = mkdtempSync(join(tmpdir(), "ai-editor-publish-"));
  writeFileSync(join(tmpRoot, "pnpm-workspace.yaml"), "packages:\n  - packages/*\n");
  const sharedDir = join(tmpRoot, "packages", "shared");
  mkdirSync(sharedDir, { recursive: true });
  writeFileSync(join(sharedDir, "package.json"), JSON.stringify({ name: WORKSPACE_NAME, version: WORKSPACE_VERSION }));

  const pkgDir = join(tmpRoot, "pkg");
  mkdirSync(pkgDir);
  writeFileSync(
    join(pkgDir, "package.json"),
    `${JSON.stringify({ name: "fixture", version: "1.0.0", dependencies: { [WORKSPACE_NAME]: "workspace:*" } }, null, 2)}\n`,
  );
  return { pkgDir, backupPath: join(pkgDir, ".package.json.publish-backup") };
}

function runScript(pkgDir: string): { status: number | null; stderr: string } {
  const result = spawnSync(process.execPath, [SCRIPT], { cwd: pkgDir, encoding: "utf8" });
  return { status: result.status, stderr: result.stderr ?? "" };
}

describe("prepare-package-for-publish：中断自愈", () => {
  it("残留备份在 workspace: 扫描之前恢复（且备份删除）", () => {
    const { pkgDir, backupPath } = fixture();
    const stale = { name: "fixture", version: "1.0.0", dependencies: { zod: "^1.0.0" } };
    writeFileSync(backupPath, `${JSON.stringify(stale, null, 2)}\n`);

    const result = runScript(pkgDir);

    expect(result.status).toBe(0);
    expect(JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"))).toEqual(stale);
    expect(existsSync(backupPath)).toBe(false);
    expect(result.stderr).toContain("已先恢复 package.json");
    expect(result.stderr).toContain("无 workspace: 依赖，跳过");
  });

  it("正常替换：package.json 已替换、备份仍在（交给 postpack / finally）", () => {
    const { pkgDir, backupPath } = fixture();

    const result = runScript(pkgDir);

    expect(result.status).toBe(0);
    const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
    expect(pkg.dependencies[WORKSPACE_NAME]).toBe(WORKSPACE_VERSION);
    expect(existsSync(backupPath)).toBe(true);
    const backup = JSON.parse(readFileSync(backupPath, "utf8"));
    expect(backup.dependencies[WORKSPACE_NAME]).toBe("workspace:*");
    expect(result.stderr).toContain("已替换为真实版本号");
  });
});
