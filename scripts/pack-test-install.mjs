import { execSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packsDir = process.env.AI_EDITOR_PACKS_DIR ?? "/tmp/opencode/ai-editor-packs";
const installDir = process.env.AI_EDITOR_TEST_DIR ?? "/tmp/opencode/ai-editor-install-test";
const PACKAGES = ["shared", "db", "tools", "agent", "server"];

function run(cmd, opts = {}) {
  console.log(`\n$ ${cmd}`);
  execSync(cmd, { stdio: "inherit", ...opts });
}

run("pnpm -r build", { cwd: workspaceRoot });

rmSync(packsDir, { recursive: true, force: true });
mkdirSync(packsDir, { recursive: true });
for (const p of PACKAGES) {
  run(`pnpm --filter @whispering233/ai-editor-${p} pack --pack-destination "${packsDir}"`, { cwd: workspaceRoot });
}

rmSync(installDir, { recursive: true, force: true });
mkdirSync(installDir, { recursive: true });
const tarballs = readdirSync(packsDir)
  .filter((f) => f.endsWith(".tgz"))
  .map((f) => `"${join(packsDir, f)}"`)
  .join(" ");
run(`npm install ${tarballs}`, { cwd: installDir });

console.log("\n===== 打包安装完成 =====");
console.log(`打包目录: ${packsDir}`);
console.log(`安装目录: ${installDir}（创作根，书架模式）`);
console.log(`下一步: 运行 pnpm start:test（或 AI_EDITOR_PORT=xxxx pnpm start:test 指定端口）`);
