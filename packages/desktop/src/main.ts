// 桌面版主进程（ESM）。
//
// 职责（`docs/design/50-desktop.md` §1/§2）：解析书库位置（`<userData>/desktop.json`，首次启动弹
// 原生目录选择框）→ 主进程内 in-process 启动 server → 窗口加载 `http://127.0.0.1:<实际端口>`
// （与前端相对路径 API_BASE 同源）。**不开子进程**、**不依赖 `process.cwd()` / 命令行参数**。
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  screen,
  shell,
  type IpcMainEvent,
  type MenuItemConstructorOptions,
} from "electron";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startServer, type ServerHandle } from "@whispering233/ai-editor-server";
import { PORT_RANGES } from "@whispering233/ai-editor-shared";
import {
  desktopConfigPath,
  libraryRootCandidates,
  readDesktopConfig,
  writeDesktopConfig,
  writeLibraryMarker,
} from "./config.js";
import { buildAboutInfo } from "./about-info.js";
import { logFilePath, redirectConsoleToFile } from "./log.js";
import { shouldCloseServerOnBeforeQuit, shouldSkipFlushOnClose } from "./quit-sequence.js";
import { checkForUpdatesManually, isUpdateSupported, setupAutoUpdate } from "./updater.js";
import {
  WINDOW_MIN_SIZE,
  WINDOW_STATE_DEBOUNCE_MS,
  resolveWindowBounds,
  windowStateEqual,
  type WindowState,
} from "./window-state.js";
import { nextZoomFactor, zoomKeyIntent, zoomPercent, zoomStateFrom, type ZoomIntent, type ZoomState } from "./zoom.js";

const here = dirname(fileURLToPath(import.meta.url));

let handle: ServerHandle | null = null;

/** 当前书库位置（创作根）；启动解析后写入，供设置页「通用」查看与切换 */
let libraryRoot: string | null = null;

/** 服务关闭防重入：切换书库会先关再 quit，`before-quit` 还会再喊一次 */
let closing = false;

/** 主窗口（单实例唤起要 restore + focus；`closed` 后置空，避免对已销毁窗口操作） */
let mainWindow: BrowserWindow | null = null;

/**
 * 单实例（`50-desktop.md` §1「单实例」）：拿不到锁的第二个实例**不建窗、不启 server**，
 * 把这次启动交给已有实例的 `second-instance` 处理器后立即退出。
 *
 * 申请必须早于 `whenReady`：晚申请等于让后来者先把 server 与窗口建出来再退出，
 * 那段窗口期正是「端口段被自己占用 ⇒ origin 变化 ⇒ `localStorage` 偏好重置」的来源。
 */
const singleInstance = app.requestSingleInstanceLock();

async function closeServer(): Promise<void> {
  if (closing) return;
  closing = true;
  await handle?.close();
}

/** 关窗前落盘通道的 IPC 名（渲染侧 = `preload.cts` 的 `onFlushRequest`，见 `50-desktop.md` §1.1） */
const FLUSH_REQUEST_CHANNEL = "desktop:flush-request";
const FLUSH_DONE_CHANNEL = "desktop:flush-done";

/** 等渲染侧落盘回执的上限；超时按失败处理（宁可多问一句，不静默丢正文） */
const FLUSH_TIMEOUT_MS = 3000;

/** 请渲染侧跑一次「栈顶保存动作」并等回执；低层通道（编排 = `guardCloseFlush`） */
function requestFlush(win: BrowserWindow): Promise<boolean> {
  return new Promise((resolve) => {
    // 渲染进程已崩 / 页面已拆：发请求只会抛，没人能回执 ⇒ 直接按失败走确认框（窗口仍关得掉）
    if (win.webContents.isDestroyed()) {
      resolve(false);
      return;
    }
    const settle = (ok: boolean): void => {
      clearTimeout(timer);
      ipcMain.removeListener(FLUSH_DONE_CHANNEL, onDone);
      resolve(ok);
    };
    function onDone(event: IpcMainEvent, ok: unknown): void {
      if (event.sender !== win.webContents) return; // 只认本窗口的回执
      settle(ok === true); // 回执非 `true` 一律当失败
    }
    const timer = setTimeout(() => {
      console.warn(`[desktop] 关窗落盘回执超时（${FLUSH_TIMEOUT_MS}ms），按失败处理`);
      settle(false);
    }, FLUSH_TIMEOUT_MS);
    ipcMain.on(FLUSH_DONE_CHANNEL, onDone);
    win.webContents.send(FLUSH_REQUEST_CHANNEL);
  });
}

/**
 * 关窗拦截（卡 C1）：退出必须经 flush 通道，不在 `before-quit` 里抢跑 `closeServer()`——
 * 落盘还要打 HTTP，服务端必须活到那时。流程 = preventDefault → 请渲染侧落盘 → 成功放行；
 * 失败 / 超时问一次（默认与 Esc 都是「留在这里」）。
 */
function guardCloseFlush(win: BrowserWindow): void {
  let flushing = false; // 等待期间（落盘 + 可能的一次确认框）的第二次 close 只拦、不再发请求
  let flushed = false; // 已放行：下面那次 `win.close()` 重入本监听时直接过
  win.on("close", (event) => {
    // 服务端已主动关闭（更新安装 / 切换书库先关了它再退）⇒ 这次 flush 必然失败，直接放行
    if (shouldSkipFlushOnClose({ flushed, serverClosing: closing })) return;
    event.preventDefault();
    if (flushing) return;
    flushing = true;
    void (async () => {
      try {
        if (!(await requestFlush(win))) {
          const { response } = await dialog.showMessageBox(win, {
            type: "warning",
            title: "保存未完成",
            message: "关闭前保存未完成，未保存的修改可能丢失。",
            buttons: ["留在这里", "仍要退出"],
            defaultId: 0,
            cancelId: 0,
          });
          if (response === 0) {
            console.warn("[desktop] 关窗前落盘未成功 → 用户选择留在这里，窗口不关");
            return;
          }
          console.warn("[desktop] 关窗前落盘未成功 → 用户选择仍要退出");
        } else {
          console.log("[desktop] 关窗前落盘成功，关闭窗口");
        }
        flushed = true;
        // 确认框期间窗口可能已被销毁（此时 `close()` 抛的异常会成 unhandled rejection）
        if (!win.isDestroyed()) win.close();
      } finally {
        flushing = false; // 「留在这里」后复位：下次关窗重新走一遍落盘
      }
    })();
  });
}

/** 第二个实例启动时唤起已有窗口：托盘 / 任务栏之外，这是用户能看到的唯一反馈 */
function focusMainWindow(): void {
  if (mainWindow === null || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
  console.log("[desktop] 第二个实例已唤起：聚焦已有窗口");
}

/**
 * 窗口几何的落盘接线（`50-desktop.md` §4.3）：`state` 是本次会话的**唯一权威值**，值未变不写盘。
 *
 * - 采集一律 `getNormalBounds()`：最大化 / 最小化 / 全屏下它都返回还原态几何；最小化与全屏时
 *   干脆不采集（几何不可信，且我们根本不记全屏），避免拿异常值覆盖。
 * - 拖动 = 连续事件 ⇒ 防抖；最大化 / 还原 = 离散状态 ⇒ 立即写（防抖会让「最大化后马上关」丢状态）。
 * - `blur` 与关窗前各补写一次：`before-quit` 在系统关机 / 重启时**不发**（Electron 官方 NOTE），
 *   只靠退出路径会丢最后一次调整。
 * - 关窗补写挂在**独立**的 `close` 监听上：flush 通道那个监听在「服务端已主动关闭」与用户选
 *   「留在这里」两处都会提前返回，挂进去就会被吞掉（`preventDefault` 不影响同事件的其他监听）。
 */
function trackWindowState(
  win: BrowserWindow,
  initial: { state: WindowState; persisted: WindowState | null },
): void {
  const configFile = desktopConfigPath(app.getPath("userData"));
  let state = initial.state;
  let persisted = initial.persisted;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const capture = (): void => {
    if (win.isDestroyed()) return;
    if (!win.isNormal() && !win.isMaximized()) return;
    const bounds = win.getNormalBounds();
    state = {
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.round(bounds.width),
      height: Math.round(bounds.height),
      maximized: win.isMaximized(),
    };
  };

  const persist = (): void => {
    if (windowStateEqual(state, persisted)) return;
    // 服务端已主动关闭（换书库 / 更新安装）时，内存里的书库路径已不是将要生效的那一份，
    // 补写会把 projectRoot 覆回旧值 —— 宁丢最后一段几何，不可丢换书库。
    if (closing || libraryRoot === null) return;
    try {
      writeDesktopConfig(configFile, { projectRoot: libraryRoot, window: state });
      persisted = state;
    } catch (err) {
      // 写失败不影响本次会话（几何已作用在窗口上）；下一个事件 / 关窗会再试
      console.warn(
        `[desktop] 窗口几何写入 desktop.json 失败（下次再试）：${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  const schedule = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      persist();
    }, WINDOW_STATE_DEBOUNCE_MS);
  };

  const flush = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    capture();
    persist();
  };

  const onGeometryEvent = (): void => {
    capture();
    schedule();
  };

  win.on("resize", onGeometryEvent);
  win.on("move", onGeometryEvent);
  win.on("resized", onGeometryEvent); // macOS / Windows 的「拖完」收尾信号（位置仍靠防抖）
  win.on("maximize", () => {
    capture();
    persist();
  });
  win.on("unmaximize", () => {
    capture();
    persist();
  });
  win.on("blur", flush);
  win.on("close", () => {
    if (win.isDestroyed()) return;
    flush();
  });
}

/**
 * 渲染层接触缩放的三个能力（`50-desktop.md` §4.1「通道」）：读状态 / 下意图（变更由 `applyZoom` 的
 * `pushZoomState` 发，不走 handler）。**只收意图不收数字**：档位、clamp、写盘都留在主进程。
 * ⚠ 必须在 `loadURL` 之前调用：`AppShell` 开机即订阅，晚注册会让渲染侧拿到 `No handler registered`。
 */
function registerZoomIpc(zoom: {
  state: () => ZoomState;
  intent: (intent: ZoomIntent) => void;
}): void {
  ipcMain.handle("desktop:get-zoom-state", () => zoom.state());
  ipcMain.handle("desktop:set-zoom", (_event, intent: unknown) => {
    if (intent === "in" || intent === "out" || intent === "reset") zoom.intent(intent);
  });
}

/**
 * 「关于」的环境数据（`50-desktop.md` §4.2）。`root` / `logFile` 是 openWindow 的局部量，所以调用点在里面；
 * 注册时机与 zoom 三件一致（`openWindow` 内、`loadURL` 之前）——它是 invoke 型能力，渲染层只会在打开弹窗时读，
 * 放在这里是为了不出现「窗口已可见、handler 还没装」的窗口期。
 */
function registerAboutIpc(deps: { root: string; logFile: string }): void {
  ipcMain.handle("desktop:get-about-info", () =>
    buildAboutInfo({
      appVersion: app.getVersion(),
      versions: process.versions,
      libraryRoot: deps.root,
      logFile: deps.logFile,
    }),
  );
}

/**
 * 最小应用菜单。**Edit 角色不是装饰**：macOS 上不设菜单 ⇒ Cmd+C/V 失效（输入框全废）。
 * 自有条目 = 「视图」（界面缩放三项）+ 两个目录入口（书库/日志）+ 「帮助」（版本可见性 + 检查更新 + 关于）；
 * devtools 仅在未打包态出现。`onCheckUpdates` 为 null = 当前平台没有更新能力（菜单项不出现，
 * 不留点了没反应的死项）。
 *
 * 缩放项**不挂 `accelerator`**（`50-desktop.md` §4.1）：键位由 `before-input-event` 判，两边都挂会双触发；
 * 菜单只负责可见状态（当前百分比 + 端点置灰），所以每次档位变化重建一次——`Menu.setApplicationMenu`
 * 是主进程内同步调用，零 IPC。端点判定与设置页下发同源（`zoomStateFrom`），菜单不另算上下限。
 *
 * 「关于」走注入回调（同 `onCheckUpdates`）：`installMenu` 不持窗口，推送由 `openWindow` 的闭包发
 * （`50-desktop.md` §4.2「打开通道」）。它恒存在，不受更新能力影响。
 */
function installMenu(
  libraryRoot: string,
  logDir: string,
  isDev: boolean,
  onCheckUpdates: (() => void) | null,
  onOpenAbout: () => void,
  zoom: { state: ZoomState; intent: (intent: ZoomIntent) => void },
): void {
  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
    { role: "editMenu" },
    {
      label: "视图",
      submenu: [
        { label: "放大", enabled: !zoom.state.atMax, click: () => zoom.intent("in") },
        { label: "缩小", enabled: !zoom.state.atMin, click: () => zoom.intent("out") },
        { label: `实际大小 · ${zoom.state.percent}%`, enabled: !zoom.state.atDefault, click: () => zoom.intent("reset") },
      ],
    },
    {
      label: "书库",
      submenu: [
        { label: "打开书库目录", click: () => void shell.openPath(libraryRoot) },
        { label: "打开日志目录", click: () => void shell.openPath(logDir) },
      ],
    },
    {
      label: "帮助",
      submenu: [
        { label: `AI Editor v${app.getVersion()}`, enabled: false }, // 版本可见性：升级验证时一眼可见（完整信息在「关于」）
        ...(onCheckUpdates === null ? [] : [{ label: "检查更新…", click: onCheckUpdates }]),
        { label: "关于", click: onOpenAbout },
      ],
    },
    ...(isDev
      ? [
          {
            label: "开发",
            submenu: [{ role: "reload" as const }, { role: "forceReload" as const }, { role: "toggleDevTools" as const }],
          },
        ]
      : []),
    { role: "windowMenu" },
    ...(process.platform === "darwin" ? [] : [{ label: "退出", role: "quit" as const }]),
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/**
 * 弹原生目录选择框（`createDirectory` 允许随手新建）；返回 null = 用户取消。
 * 消费方：渲染层「浏览…」（书架页）与「更改…」（设置页）——均经 preload 桥 → IPC。
 */
async function pickDirectory(options: {
  title: string;
  message?: string;
  buttonLabel?: string;
  defaultPath?: string;
}): Promise<string | null> {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    ...options,
    properties: ["openDirectory", "createDirectory"],
  });
  const chosen = filePaths[0];
  return canceled || chosen === undefined ? null : chosen;
}

/**
 * 外链一律交系统浏览器（不在 Electron 里开新窗口）。参考资料页有 `target="_blank"` 外链，
 * 不拦就会弹出没有地址栏的怪窗口；非 http(s) 协议（file: / 自定义协议）直接丢弃。
 */
function openExternal(url: string): void {
  if (url.startsWith("http://") || url.startsWith("https://")) {
    console.log(`[desktop] 外部链接交由系统浏览器: ${url}`);
    void shell.openExternal(url);
  } else {
    console.log(`[desktop] 已拦截非 http(s) 外部导航: ${url}`);
  }
}

/** 导航守卫：新窗口一律 deny；顶层导航只允许本机 server 同源（其余转外部浏览器） */
function guardNavigation(win: BrowserWindow, port: number): void {
  const origin = `http://127.0.0.1:${port}`;
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (url === origin || url.startsWith(`${origin}/`)) return; // 同源（含 SPA hash 变化）放行
    event.preventDefault();
    openExternal(url);
  });
}

/**
 * 解析书库位置（创作根）：
 * - 已配置 → 优先用它（目录被手工删掉时重建）；**该位置不可用**（盘拔了/被删了/无写权限）→ 走候选链回退。
 * - 未配置（首次启动）→ 直接从候选链选第一个可用的（**不弹对话框**：先让用户进得去软件，
 *   要不要换目录是之后的决定，设置页「通用 → 书库位置」随时可改）。
 *
 * 候选链与「为什么需要它」见 `config.ts` 的 `libraryRootCandidates`。全部不可用才抛错。
 */
function resolveLibraryRoot(): string {
  const userData = app.getPath("userData");
  const configFile = desktopConfigPath(userData);
  const saved = readDesktopConfig(configFile);

  const fallbacks = libraryRootCandidates({
    documents: app.getPath("documents"),
    home: app.getPath("home"),
    userData,
  });
  // 已保存的位置排在最前（试不成就往下退），且去重避免重复尝试
  const candidates = saved === null ? fallbacks : [...new Set([saved.projectRoot, ...fallbacks])];

  for (const candidate of candidates) {
    try {
      mkdirSync(candidate, { recursive: true });
    } catch (err) {
      console.warn(`[desktop] 书库位置不可用，尝试下一个：${candidate}（${err instanceof Error ? err.message : String(err)}）`);
      continue;
    }
    if (saved?.projectRoot !== candidate) {
      // 整对象覆写 ⇒ 必须带上盘上的 zoom（`saved === null` 才是真没有值，回落 1）；
      // 否则启动自愈 / 换书库会把用户设过的缩放静默重置回 100%。
      writeDesktopConfig(configFile, { projectRoot: candidate });
      console.log(
        saved === null
          ? `[desktop] 首次启动：使用默认书库位置 ${candidate}（可在 设置 → 通用 → 书库位置 更改）`
          : `[desktop] 原书库位置 ${saved.projectRoot} 不可用 → 改用 ${candidate}`,
      );
    }
    // 签名文件（幂等）：卸载器只删带它的目录——没有它就无法区分「本应用建的书库」
    // 与「用户自己早已建好的同名目录」，RMDir 就成了不可恢复的误删。
    writeLibraryMarker(candidate);
    return candidate;
  }
  throw new Error(`没有可用的书库位置（已尝试：${candidates.join(" → ")}）`);
}

async function openWindow(): Promise<void> {
  // 日志落盘要在一切之前（GUI 用户没有终端；启动期的报错也要能事后查）
  const userData = app.getPath("userData");
  const logFile = logFilePath(userData);
  redirectConsoleToFile(logFile);

  let root: string;
  try {
    root = resolveLibraryRoot();
  } catch (err) {
    console.error("[desktop] 无可用书库位置", err);
    dialog.showErrorBox("AI Editor 无法启动", err instanceof Error ? err.message : String(err));
    app.quit();
    return;
  }

  try {
    // openBrowser:false —— 桌面版自带窗口，不再拉起系统浏览器
    // 端口：显式取 desktop 分段（与 web 生产 / dev 分段互不相交，见 `docs/design/build.md` §端口策略）；
    // `dev: false` 显式钉住——防 shell 里的 NODE_ENV=development 把桌面端误判成 dev 严格模式
    handle = await startServer(root, {
      openBrowser: false,
      dev: false,
      port: PORT_RANGES.desktop.base,
      maxAttempts: PORT_RANGES.desktop.attempts,
    });
  } catch (err) {
    console.error("[desktop] 服务启动失败", err);
    dialog.showErrorBox("AI Editor 启动失败", err instanceof Error ? err.message : String(err));
    app.quit();
    return;
  }
  console.log(`[desktop] server: http://127.0.0.1:${handle.port} root=${root}`);
  libraryRoot = root;

  // 缩放起点 = 盘上的值（`resolveLibraryRoot` 的自愈分支刚可能写过盘，所以在那之后读）。
  // 本次会话的权威值只在内存 `currentZoom`；可见面（菜单 / 设置页卡 / toast）都读下面的 `zoomState()`。
  const configFile = desktopConfigPath(userData);
  const savedConfig = readDesktopConfig(configFile);
  let currentZoom = savedConfig?.zoom ?? 1;

  // 盘上的窗口几何先过一遍显示器可见性校验（拔副屏 / 分辨率变小 / 手改坏值三个分支，
  // 口径 = `window-state.ts` 的 `resolveWindowBounds`）。`screen` 只能在 ready 之后用 —— 这里已是 whenReady。
  const primaryId = screen.getPrimaryDisplay().id;
  const screens = screen.getAllDisplays().map((display) => ({
    workArea: display.workArea,
    primary: display.id === primaryId,
  }));
  const restored = resolveWindowBounds(savedConfig?.window ?? null, screens);
  // 最小尺寸也要服从目标屏：800×600 的小屏上 960 的 minWidth 会把窗口顶出屏外
  const targetArea = screen.getDisplayMatching(restored.bounds).workArea;

  const win = new BrowserWindow({
    // 几何来自盘上值（已夹进屏）；最小尺寸按目标屏再夹一次
    ...restored.bounds,
    minWidth: Math.min(WINDOW_MIN_SIZE.width, targetArea.width),
    minHeight: Math.min(WINDOW_MIN_SIZE.height, targetArea.height),
    // 先不显示：缩放只能在 `did-finish-load` 里生效（导航后 Chromium 会把缩放重置回 100%），
    // 先显示会让设过缩放的用户看到一帧 100% 再跳到目标值。见下方 `did-finish-load` 里的 show。
    show: false,
    webPreferences: {
      preload: join(here, "preload.cjs"),
      // 安全基线（`50-desktop.md` §3）：渲染层跑的是本地 HTTP 页面，不给 Node 权限
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  guardNavigation(win, handle.port);
  guardCloseFlush(win);
  mainWindow = win;
  win.on("closed", () => {
    mainWindow = null;
  });
  trackWindowState(win, { state: { ...restored.bounds, maximized: restored.maximized }, persisted: savedConfig?.window ?? null });
  console.log(
    `[desktop] 窗口几何 ${restored.bounds.width}×${restored.bounds.height} @ (${restored.bounds.x},${restored.bounds.y})` +
      `${restored.maximized ? " 最大化" : ""}${savedConfig?.window == null ? "（默认）" : ""}`,
  );

  // 菜单在窗口创建之后装：更新对话框要属主窗口，闭包直接引用已确定的 `win`
  // （否则得先声明 `let win` 再用非空断言，或者让菜单模板依赖一个还没有的值）
  const onCheckUpdates = isUpdateSupported()
    ? () => void checkForUpdatesManually({ win, closeServer, logFile, openExternal })
    : null;

  // 缩放状态的**唯一派生处**：菜单、IPC 读取、变更推送都读这个函数（客户端不重算）
  const zoomState = (): ZoomState => zoomStateFrom(currentZoom);

  // 意图 → 档位（键位、应用菜单、preload 的 `setZoom` 共用这一处；白名单校验在 IPC 入口）
  const stepZoom = (intent: ZoomIntent): void => {
    applyZoom(intent === "reset" ? 1 : nextZoomFactor(currentZoom, intent === "in" ? 1 : -1));
  };

  // 每次档位变化推一次给渲染层（设置页卡与全局提示的同一源）。窗口可能已销毁（关窗竞态）。
  const pushZoomState = (): void => {
    if (!win.isDestroyed()) win.webContents.send("desktop:zoom-changed", zoomState());
  };

  /**
   * 菜单「帮助 → 关于」的推送（`50-desktop.md` §4.2）。渲染层还没订阅时这一帧会静默丢掉——
   * 那是可接受的（菜单在窗口建好后才装，用户点得到时 AppShell 已挂载）。
   */
  const openAbout = (): void => {
    if (!win.isDestroyed()) win.webContents.send("desktop:open-about");
  };

  // 改缩放的唯一入口（键位、菜单、设置页三处都走这里）：值没变就直接返回，**不重复写盘**——
  // 端点连按不该把 desktop.json 翻来覆去重写（`nextZoomFactor` 已在两端夹住）
  const applyZoom = (next: number): void => {
    if (next === currentZoom) return;
    currentZoom = next;
    win.webContents.setZoomFactor(next);
    try {
      // 只写缩放：窗口几何由 writer 从盘上携带（`config.ts` 的 `DesktopConfigPatch`）
      writeDesktopConfig(configFile, { projectRoot: root, zoom: next });
    } catch (err) {
      // 写失败不影响本次生效（缩放已经作用在 webContents 上）；下次启动回落盘上的旧值
      console.warn(
        `[desktop] 界面缩放写入 desktop.json 失败（本次已生效）：${err instanceof Error ? err.message : String(err)}`,
      );
    }
    rebuildMenu(); // 「实际大小 · N%」与端点置灰跟着值走
    pushZoomState();
  };

  const rebuildMenu = (): void => {
    installMenu(root, dirname(logFile), !app.isPackaged, onCheckUpdates, openAbout, {
      state: zoomState(),
      intent: stepZoom,
    });
  };

  // 键位（`50-desktop.md` §4.1）：判定在 `zoomKeyIntent`，这里只负责「非 null → 吃掉 → 分派」。
  // 吃掉 = 不让这组键继续流向渲染层（正文编辑器若将来绑 `Mod+-` 不会与我们打架）；未注册 zoom role 时
  // Electron 本身没有内置页面缩放，所以这里**不是**在防双触发。
  win.webContents.on("before-input-event", (event, input) => {
    const intent = zoomKeyIntent({
      type: input.type,
      key: input.key,
      code: input.code,
      control: input.control,
      meta: input.meta,
      alt: input.alt,
    });
    if (intent === null) return;
    event.preventDefault();
    stepZoom(intent);
  });

  rebuildMenu();

  // 渲染层接触缩放的三个能力（`50-desktop.md` §4.1「通道」）
  registerZoomIpc({ state: zoomState, intent: stepZoom });

  // 「关于」的环境数据（`50-desktop.md` §4.2）：`logFile` / `root` 是 openWindow 的局部量 ⇒ 在这里注册
  registerAboutIpc({ root, logFile });

  console.log(
    `[desktop] 菜单已就绪（视图 / 书库 / 日志目录入口；devtools 项: ${!app.isPackaged}；检查更新项: ${onCheckUpdates !== null}）；日志: ${logFile}`,
  );
  console.log(`[desktop] 界面缩放 ${zoomPercent(currentZoom)}%（Ctrl/Cmd + = / - / 0）`);

  // 应用时机（`50-desktop.md` §4.1）：**只能在 `did-finish-load` 里设**。已实测（Electron 44.3.0）：
  // ① `loadURL` 之前的 `setZoomFactor` 是空操作（读回仍 1）；② 每次导航都会把缩放重置回 100%；
  // ③ `did-finish-load` 早于 `ready-to-show` ⇒ 先重放再 `show()`，用户看不到那一帧 100%。
  // `did-fail-load` 也 show：否则页面加载失败就只剩一个永远不出现的窗口（比白屏更难排障）。
  let maximizedRestored = false;
  win.webContents.on("did-finish-load", () => {
    win.webContents.setZoomFactor(currentZoom);
    // 最大化只恢复**一次**：`did-finish-load` 在 reload / 后续导航时会重复触发，而比对
    // `isMaximized()` 不安全（用户还原后 reload 会以为盘上还该是最大化）。
    // `maximize()` 会顺带显示尚未显示的窗口 ⇒ 必须在缩放重放之后、`show()` 之前。
    if (!maximizedRestored) {
      maximizedRestored = true;
      if (restored.maximized) win.maximize();
    }
    win.show();
  });
  win.webContents.on("did-fail-load", () => win.show());

  await win.loadURL(`http://127.0.0.1:${handle.port}`);
  // 窗口出来之后再后台检查（不阻塞启动）；失败静默，细节落 logFile
  setupAutoUpdate({ win, closeServer, logFile, openExternal });
}

if (!singleInstance) {
  // 第二个实例：锁没拿到 ⇒ 已有实例的 `second-instance` 处理器负责唤起，这里直接退出。
  // 此处还没有 `redirectConsoleToFile`（它在 `openWindow` 里），所以不打日志——回执看在跑的
  // 那个实例日志里的「第二个实例已唤起」。
  app.quit();
} else {
  app.on("second-instance", focusMainWindow);
}

void app.whenReady().then(async () => {
  // `quit()` 是异步的，`whenReady` 仍可能先到：拿不到锁就什么都不建（不启 server、不建窗）
  if (!singleInstance) return;
  // 渲染层「浏览…」入口：经 preload 桥 invoke（能力检测在 client 侧；浏览器形态无此通道）
  ipcMain.handle("desktop:pick-directory", () => pickDirectory({ title: "选择项目目录" }));
  ipcMain.handle("desktop:get-library-root", () => libraryRoot);
  ipcMain.handle("desktop:change-library-root", async () => {
    const chosen = await pickDirectory({
      title: "选择新的书库位置",
      ...(libraryRoot !== null ? { defaultPath: libraryRoot } : {}),
    });
    if (chosen === null || chosen === libraryRoot) return null;

    mkdirSync(chosen, { recursive: true });
    // 只写书库位置：缩放与窗口几何由 writer 从盘上携带（盘上就是权威值）
    const configFile = desktopConfigPath(app.getPath("userData"));
    writeDesktopConfig(configFile, { projectRoot: chosen });
    console.log(`[desktop] 书库位置切换为 ${chosen}，重启应用`);

    await closeServer(); // 先收敛 WAL/备份调度再重启，不靠进程猝死
    app.relaunch();
    app.quit();
    return chosen;
  });
  await openWindow();
});

app.on("window-all-closed", () => app.quit());

app.on("before-quit", () => {
  // 菜单「退出」= `app.quit()` 先发 before-quit、窗口还没关 ⇒ 这时的 flush 还没跑，
  // 服务端必须活到落盘之后（次序与两条退出路径见 `50-desktop.md` §1.1）
  if (!shouldCloseServerOnBeforeQuit(BrowserWindow.getAllWindows().length)) return;
  void closeServer();
});
