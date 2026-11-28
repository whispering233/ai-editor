// 「关于」的环境块（`docs/design/50-desktop.md` §4.2「内容通道」）。
//
// **零 electron 依赖**：所有值由调用点传进来（先例 = `zoom.ts` / `quit-sequence.ts`）。原因很具体：
// vitest 里 `import { app } from "electron"` 拿到的是 CJS 包的路径字符串而不是 API，纯函数模块才能单测。
//
// 字段口径：版本号只有**一个来源** = `app.getVersion()`（与菜单里的 disabled 版本行同源）；构建期内联的
// 只有更新要点，不注入版本，否则两处会各自漂移。
export interface AboutInfo {
  /** 裸 semver（`0.0.74`），与 CHANGELOG 段的 `version` 同形（后者见 shared `normalizeVersion`） */
  appVersion: string;
  /** Electron 运行时版本；取不到为空串 */
  electron: string;
  /** Chromium 版本；取不到为空串 */
  chromium: string;
  /** Node 版本；取不到为空串 */
  node: string;
  /** 当前书库位置（创作根绝对路径） */
  libraryRoot: string;
  /** 日志文件绝对路径（菜单里另有「打开日志目录」动作） */
  logFile: string;
}

export interface AboutInfoInput {
  appVersion: string;
  /** `process.versions`（Electron / Node 提供，字段可能缺；Web 环境没有） */
  versions: { electron?: string; chrome?: string; node?: string };
  libraryRoot: string;
  logFile: string;
}

/**
 * 组装「关于」的环境块。缺失的版本字段给空串而不是 `"undefined"` —— 界面按空串隐藏该行
 * （宁可少一行，也不要让用户看到 `Electron undefined` 这种东西）。
 */
export function buildAboutInfo(input: AboutInfoInput): AboutInfo {
  return {
    appVersion: input.appVersion,
    electron: input.versions.electron ?? "",
    chromium: input.versions.chrome ?? "",
    node: input.versions.node ?? "",
    libraryRoot: input.libraryRoot,
    logFile: input.logFile,
  };
}