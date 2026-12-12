import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(workspaceRoot, "packages", "client", "dist");
const dest = join(workspaceRoot, "packages", "server", "client-dist");

if (!existsSync(src)) {
  process.stderr.write(`[copy-client-dist] 警告: ${src} 不存在（client 未构建？）——tarball 将不含 SPA，安装后界面优雅降级\n`);
  process.exit(0);
}

try {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(src, dest, { recursive: true });
  process.stderr.write(`[copy-client-dist] ${src} → ${dest} 完成\n`);
} catch (err) {
  process.stderr.write(`[copy-client-dist] 警告: 复制失败（${String(err)}）——tarball 将不含 SPA\n`);
  process.exit(0);
}
