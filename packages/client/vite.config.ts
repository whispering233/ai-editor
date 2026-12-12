import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { ABOUT_RELEASE_NOTE_LIMIT, PORT_RANGES, extractReleaseNotes } from "@whispering233/ai-editor-shared";

const changelogFile = fileURLToPath(new URL("../../CHANGELOG.md", import.meta.url));
const releaseNotes = extractReleaseNotes(readFileSync(changelogFile, "utf-8"), ABOUT_RELEASE_NOTE_LIMIT);

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
