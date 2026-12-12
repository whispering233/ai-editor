import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { join } from "node:path";

const installDir = process.env.AI_EDITOR_TEST_DIR ?? "/tmp/opencode/ai-editor-install-test";

const binPath = join(installDir, "node_modules", ".bin", "ai-editor");
if (!existsSync(binPath)) {
  console.error(`[start:test] 未找到 ${binPath}`);
  console.error("[start:test] 请先运行 pnpm pack:test（打包 → 安装到测试目录）");
  process.exit(1);
}

console.log(`[start:test] 启动测试服务（创作根: ${installDir}）`);
console.log(`[start:test] 端口: ${process.env.AI_EDITOR_PORT ?? "默认（web 生产分段起点，可 AI_EDITOR_PORT 覆盖）"}，Ctrl-C 退出`);

const child = spawn(binPath, [installDir], { stdio: "inherit", env: process.env });

child.on("error", (err) => {
  console.error(`[start:test] 启动失败: ${err.message}`);
  process.exit(1);
});
child.on("exit", (code, signal) => {
  process.exit(code ?? (signal ? 1 : 0));
});
