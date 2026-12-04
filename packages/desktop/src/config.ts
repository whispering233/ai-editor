// 桌面版应用级配置（`docs/design/50-desktop.md` §2）。
//
// 唯一载体 = `<userData>/desktop.json`，键 = 书库位置（创作根绝对路径）、界面缩放 factor、窗口几何。创作根属
// 「部署级」，不能存进它自己的 `<创作根>/.ai-editor/config.json`（那要先知道创作根才能读）；CLI 形态永不读本文件。
//
// 本模块只做纯路径/编解码（入参是路径，不碰 `app.getPath`），便于单测与主进程注入。
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { parseWindowState, type WindowState } from "./window-state.js";
import { isZoomFactor } from "./zoom.js";

/** desktop.json 的结构（解析时未知键一律忽略） */
export interface DesktopConfig {
  /** 书库位置（创作根）；必须是绝对路径——桌面版不得依赖 cwd 语义 */
  projectRoot: string;
  /** 界面缩放 factor（档位阶梯与语义见 `zoom.ts` / `50-desktop.md` §4.1） */
  zoom: number;
  /** 窗口几何（`50-desktop.md` §4.3）；null = 从未存过 / 盘上值坏掉 ⇒ 用默认尺寸居中 */
  window: WindowState | null;
}

/**
 * 写入入参：**只写调用方拥有的键**。`projectRoot` 必填（没有它这份文件就没意义），
 * `zoom` / `window` 可省——省略时由 writer 从盘上读回携带。
 *
 * 为什么这么拆：写入曾是「调用方拼全量对象」，于是任何一个写入点忘带一个键
 * 就是那个键静默重置（`zoom` 当年正是这么坏的）；拆成 patch 后，改缩放的那段代码里
 * 根本不会出现 `window`，漏带在结构上就不可能发生。
 */
export interface DesktopConfigPatch {
  projectRoot: string;
  zoom?: number;
  window?: WindowState | null;
}

/** 配置文件路径：`<userData>/desktop.json` */
export function desktopConfigPath(userDataDir: string): string {
  return join(userDataDir, "desktop.json");
}

/**
 * 书库**签名文件**路径：`<书库>/.ai-editor/library.json`。
 *
 * 用途：卸载器只删带这个标记的目录。没有它的话，卸载器只能按目录名猜（如 `Documents\AI Editor`），
 * 一旦用户早就在那里手工建过同名目录（放自己的东西），`RMDir /r` 就是不可恢复的误删。
 * 文件名/位置由本应用独占（`.ai-editor/` 不进备份、不参与项目文件），因此「有这个文件」=
 * 「这个目录是本应用建的/用的」。
 */
export function libraryMarkerPath(root: string): string {
  return join(root, ".ai-editor", "library.json");
}

/**
 * 首次启动的建议书库位置：`<文档目录>/AI Editor`。
 * 只是候选链的第一项——**不弹对话框**，但也不保证可用（见 `libraryRootCandidates`）。
 */
export function suggestedLibraryDir(documentsDir: string): string {
  return join(documentsDir, "AI Editor");
}

/** 是否 OneDrive 重定向出来的路径（Documents 常见被「已知文件夹移动」改到这里） */
function isCloudSynced(documentsDir: string): boolean {
  return /onedrive/i.test(documentsDir);
}

/**
 * 默认书库目录**候选链**（按优先级，调用方逐个试 `mkdir`，第一个成功的就是它）：
 *
 * 1. `<文档>/AI Editor` —— 符合用户直觉；但**跳过 OneDrive 重定向的文档目录**：
 * 我们把 `data.db`（SQLite）与备份 zip 放在书库内，实时云同步目录下会有锁竞争与冲突风险。
 * 2. `<主目录>/AI Editor` —— 不进云同步，且是用户能自己找到的地方。
 * 3. `<userData>/AI Editor` —— 应用数据目录，必定可写（前两项都不可用时的兜底）。
 *
 * 为什么需要链：Windows 上「文档」是已知文件夹，可能被重定向到**并不存在**的路径
 * （OneDrive 卸载后的注册表残留是常见成因），此时 `mkdir` 会直接抛错——
 * 不兜底就是「首次启动直接崩」（其他 Electron 应用踩过）。
 */
export function libraryRootCandidates(dirs: {
  documents: string;
  home: string;
  userData: string;
}): string[] {
  const candidates: string[] = [];
  if (!isCloudSynced(dirs.documents)) candidates.push(suggestedLibraryDir(dirs.documents));
  candidates.push(join(dirs.home, "AI Editor"));
  candidates.push(join(dirs.userData, "AI Editor"));
  return [...new Set(candidates)]; // 去重（如 home 与 userData 同盘时仍可能重复）
}

/** 解析配置文本：非法 JSON / 结构不符 / 相对路径 → null（一律视为「未配置」） */
export function parseDesktopConfig(raw: string): DesktopConfig | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const root = (parsed as { projectRoot?: unknown }).projectRoot;
  if (typeof root !== "string" || root.trim() === "" || !isAbsolute(root)) return null;
  // 缩放与窗口几何都不影响「能不能启动」：缺失 / 坏类型 / 不在档位阶梯上（含手改过的 1.37）一律回落缺省，
  // 绝不因此判整份配置非法（那样会把用户的书库位置一起丢掉）。
  const zoom = (parsed as { zoom?: unknown }).zoom;
  const window = (parsed as { window?: unknown }).window;
  return { projectRoot: root, zoom: isZoomFactor(zoom) ? zoom : 1, window: parseWindowState(window) };
}

/** 读配置：文件不存在 / 读失败 / 内容非法 → null */
export function readDesktopConfig(file: string): DesktopConfig | null {
  try {
    return parseDesktopConfig(readFileSync(file, "utf-8"));
  } catch {
    return null;
  }
}

/**
 * 原子写配置（临时文件 + rename；父目录不存在则先建——userData 首次可能尚未落盘）。
 *
 * **省略的键从盘上携带**：读不到（文件不存在 / 内容坏）时未提供的键回落缺省——
 * 「携带」只携带能读到的那一份，不会把坏文件救成好文件，也不会因此报错。
 */
export function writeDesktopConfig(file: string, patch: DesktopConfigPatch): void {
  const current = readDesktopConfig(file);
  const next: DesktopConfig = {
    projectRoot: patch.projectRoot,
    zoom: patch.zoom ?? current?.zoom ?? 1,
    window: patch.window !== undefined ? patch.window : (current?.window ?? null),
  };
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, "utf-8");
  renameSync(tmp, file);
}

export interface LibraryMarker {
  /** 固定标识（卸载器看的是「这个文件存不存在」，值只供人排查） */
  app: "ai-editor";
  /** 首次标记时间（ISO）；已存在时不覆盖 */
  createdAt: string;
}

/**
 * 写书库签名文件（幂等：已存在则不动它）——每次启动都调，让老书库（标记机制之前创建的）
 * 也拿到标记，从而能被卸载器正确处理。
 */
export function writeLibraryMarker(root: string, at: Date = new Date()): void {
  const file = libraryMarkerPath(root);
  if (existsSync(file)) return;
  mkdirSync(dirname(file), { recursive: true });
  const marker: LibraryMarker = { app: "ai-editor", createdAt: at.toISOString() };
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(marker, null, 2)}\n`, "utf-8");
  renameSync(tmp, file);
}
