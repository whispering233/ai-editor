// Vite 配置（dev 态 Vite :5173，/api proxy → dev 分段起点：shared `PORT_RANGES.dev`）
// 注意：
// - proxy 目标是**固定值**，故 dev 段为严格单端口（不 +1）——目标与监听必须同源，
// 不得在这里复述字面量（唯一定义 = shared constants/ports.ts）
// - proxy 目标用 127.0.0.1 而非 localhost（IPv6 优先系统上 localhost 可能解析为 ::1）
// - 来源校验仅校验 host ∈ {127.0.0.1, localhost, ::1}、不校验端口，
// 因此 proxy 转发后 Host 端口为 5173 也不影响校验，无需 changeOrigin
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { ABOUT_RELEASE_NOTE_LIMIT, PORT_RANGES, extractReleaseNotes } from "@whispering233/ai-editor-shared";

/**
 * 「关于」页的更新要点：构建期从**仓库根** `CHANGELOG.md` 切最后几段（`50-desktop.md` §4.2「内容通道」）。
 *
 * 为什么在构建期做：运行时零解析、零请求；dev 与打包同一条路径（不用「dev 读仓库 / 打包读 asar」两套）。
 * 代价 = client 只能在 monorepo 内构建（它是 private 包，本就不发布），登记在 `build.md`。
 * **文件缺失就让构建红**：沉默产出空列表会让关于页变空白而无人在发布前发现。
 */
const changelogFile = fileURLToPath(new URL("../../CHANGELOG.md", import.meta.url));
const releaseNotes = extractReleaseNotes(readFileSync(changelogFile, "utf-8"), ABOUT_RELEASE_NOTE_LIMIT);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // 构建期常量（唯一注入点）：运行时只在 `lib/release-notes.ts` 读它一次
  define: {
    __RELEASE_NOTES__: JSON.stringify(releaseNotes),
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": `http://127.0.0.1:${PORT_RANGES.dev.base}`,
    },
  },
});
