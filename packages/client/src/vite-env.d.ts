// 构建期注入的全局常量（唯一注入点 = `vite.config.ts` 的 `define`）。
//
// 只声明「构建期由配置替换」的符号，不放任何运行时逻辑；`__RELEASE_NOTES__` 的口径见
// `docs/design/50-desktop.md` §4.2「内容通道」。
import type { ReleaseNoteEntry } from "@whispering233/ai-editor-shared";

export {};

declare global {
  /** 最近 `ABOUT_RELEASE_NOTE_LIMIT` 个版本的更新要点（构建期从仓库根 `CHANGELOG.md` 切片） */
  const __RELEASE_NOTES__: ReleaseNoteEntry[];
}