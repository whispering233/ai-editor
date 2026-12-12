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

let libraryRoot: string | null = null;

let closing = false;

let mainWindow: BrowserWindow | null = null;

const singleInstance = app.requestSingleInstanceLock();

async function closeServer(): Promise<void> {
  if (closing) return;
  closing = true;
  await handle?.close();
}

const FLUSH_REQUEST_CHANNEL = "desktop:flush-request";
const FLUSH_DONE_CHANNEL = "desktop:flush-done";

const FLUSH_TIMEOUT_MS = 3000;

function requestFlush(win: BrowserWindow): Promise<boolean> {
  return new Promise((resolve) => {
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
      if (event.sender !== win.webContents) return;
      settle(ok === true);
    }
    const timer = setTimeout(() => {
      console.warn(`[desktop] 关窗落盘回执超时（${FLUSH_TIMEOUT_MS}ms），按失败处理`);
      settle(false);
    }, FLUSH_TIMEOUT_MS);
    ipcMain.on(FLUSH_DONE_CHANNEL, onDone);
    win.webContents.send(FLUSH_REQUEST_CHANNEL);
  });
}

function guardCloseFlush(win: BrowserWindow): void {
  let flushing = false;
  let flushed = false;
  win.on("close", (event) => {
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
        if (!win.isDestroyed()) win.close();
      } finally {
        flushing = false;
      }
    })();
  });
}

function focusMainWindow(): void {
  if (mainWindow === null || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
  console.log("[desktop] 第二个实例已唤起：聚焦已有窗口");
}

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
    if (closing || libraryRoot === null) return;
    try {
      writeDesktopConfig(configFile, { projectRoot: libraryRoot, window: state });
      persisted = state;
    } catch (err) {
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
  win.on("resized", onGeometryEvent);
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

function registerZoomIpc(zoom: {
  state: () => ZoomState;
  intent: (intent: ZoomIntent) => void;
}): void {
  ipcMain.handle("desktop:get-zoom-state", () => zoom.state());
  ipcMain.handle("desktop:set-zoom", (_event, intent: unknown) => {
    if (intent === "in" || intent === "out" || intent === "reset") zoom.intent(intent);
  });
}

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
        { label: `AI Editor v${app.getVersion()}`, enabled: false },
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

function openExternal(url: string): void {
  if (url.startsWith("http://") || url.startsWith("https://")) {
    console.log(`[desktop] 外部链接交由系统浏览器: ${url}`);
    void shell.openExternal(url);
  } else {
    console.log(`[desktop] 已拦截非 http(s) 外部导航: ${url}`);
  }
}

function guardNavigation(win: BrowserWindow, port: number): void {
  const origin = `http://127.0.0.1:${port}`;
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (url === origin || url.startsWith(`${origin}/`)) return;
    event.preventDefault();
    openExternal(url);
  });
}

function resolveLibraryRoot(): string {
  const userData = app.getPath("userData");
  const configFile = desktopConfigPath(userData);
  const saved = readDesktopConfig(configFile);

  const fallbacks = libraryRootCandidates({
    documents: app.getPath("documents"),
    home: app.getPath("home"),
    userData,
  });
  const candidates = saved === null ? fallbacks : [...new Set([saved.projectRoot, ...fallbacks])];

  for (const candidate of candidates) {
    try {
      mkdirSync(candidate, { recursive: true });
    } catch (err) {
      console.warn(`[desktop] 书库位置不可用，尝试下一个：${candidate}（${err instanceof Error ? err.message : String(err)}）`);
      continue;
    }
    if (saved?.projectRoot !== candidate) {
      writeDesktopConfig(configFile, { projectRoot: candidate });
      console.log(
        saved === null
          ? `[desktop] 首次启动：使用默认书库位置 ${candidate}（可在 设置 → 通用 → 书库位置 更改）`
          : `[desktop] 原书库位置 ${saved.projectRoot} 不可用 → 改用 ${candidate}`,
      );
    }
    writeLibraryMarker(candidate);
    return candidate;
  }
  throw new Error(`没有可用的书库位置（已尝试：${candidates.join(" → ")}）`);
}

async function openWindow(): Promise<void> {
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
    handle = await startServer(root, {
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

  const configFile = desktopConfigPath(userData);
  const savedConfig = readDesktopConfig(configFile);
  let currentZoom = savedConfig?.zoom ?? 1;

  const primaryId = screen.getPrimaryDisplay().id;
  const screens = screen.getAllDisplays().map((display) => ({
    workArea: display.workArea,
    primary: display.id === primaryId,
  }));
  const restored = resolveWindowBounds(savedConfig?.window ?? null, screens);
  const targetArea = screen.getDisplayMatching(restored.bounds).workArea;

  const win = new BrowserWindow({
    ...restored.bounds,
    minWidth: Math.min(WINDOW_MIN_SIZE.width, targetArea.width),
    minHeight: Math.min(WINDOW_MIN_SIZE.height, targetArea.height),
    show: false,
    webPreferences: {
      preload: join(here, "preload.cjs"),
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

  const onCheckUpdates = isUpdateSupported()
    ? () => void checkForUpdatesManually({ win, closeServer, logFile, openExternal })
    : null;

  const zoomState = (): ZoomState => zoomStateFrom(currentZoom);

  const stepZoom = (intent: ZoomIntent): void => {
    applyZoom(intent === "reset" ? 1 : nextZoomFactor(currentZoom, intent === "in" ? 1 : -1));
  };

  const pushZoomState = (): void => {
    if (!win.isDestroyed()) win.webContents.send("desktop:zoom-changed", zoomState());
  };

  const openAbout = (): void => {
    if (!win.isDestroyed()) win.webContents.send("desktop:open-about");
  };

  const applyZoom = (next: number): void => {
    if (next === currentZoom) return;
    currentZoom = next;
    win.webContents.setZoomFactor(next);
    try {
      writeDesktopConfig(configFile, { projectRoot: root, zoom: next });
    } catch (err) {
      console.warn(
        `[desktop] 界面缩放写入 desktop.json 失败（本次已生效）：${err instanceof Error ? err.message : String(err)}`,
      );
    }
    rebuildMenu();
    pushZoomState();
  };

  const rebuildMenu = (): void => {
    installMenu(root, dirname(logFile), !app.isPackaged, onCheckUpdates, openAbout, {
      state: zoomState(),
      intent: stepZoom,
    });
  };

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

  registerZoomIpc({ state: zoomState, intent: stepZoom });

  registerAboutIpc({ root, logFile });

  console.log(
    `[desktop] 菜单已就绪（视图 / 书库 / 日志目录入口；devtools 项: ${!app.isPackaged}；检查更新项: ${onCheckUpdates !== null}）；日志: ${logFile}`,
  );
  console.log(`[desktop] 界面缩放 ${zoomPercent(currentZoom)}%（Ctrl/Cmd + = / - / 0）`);

  let maximizedRestored = false;
  win.webContents.on("did-finish-load", () => {
    win.webContents.setZoomFactor(currentZoom);
    if (!maximizedRestored) {
      maximizedRestored = true;
      if (restored.maximized) win.maximize();
    }
    win.show();
  });
  win.webContents.on("did-fail-load", () => win.show());

  await win.loadURL(`http://127.0.0.1:${handle.port}`);
  setupAutoUpdate({ win, closeServer, logFile, openExternal });
}

if (!singleInstance) {
  app.quit();
} else {
  app.on("second-instance", focusMainWindow);
}

void app.whenReady().then(async () => {
  if (!singleInstance) return;
  ipcMain.handle("desktop:pick-directory", () => pickDirectory({ title: "选择项目目录" }));
  ipcMain.handle("desktop:get-library-root", () => libraryRoot);
  ipcMain.handle("desktop:change-library-root", async () => {
    const chosen = await pickDirectory({
      title: "选择新的书库位置",
      ...(libraryRoot !== null ? { defaultPath: libraryRoot } : {}),
    });
    if (chosen === null || chosen === libraryRoot) return null;

    mkdirSync(chosen, { recursive: true });
    const configFile = desktopConfigPath(app.getPath("userData"));
    writeDesktopConfig(configFile, { projectRoot: chosen });
    console.log(`[desktop] 书库位置切换为 ${chosen}，重启应用`);

    await closeServer();
    app.relaunch();
    app.quit();
    return chosen;
  });
  await openWindow();
});

app.on("window-all-closed", () => app.quit());

app.on("before-quit", () => {
  if (!shouldCloseServerOnBeforeQuit(BrowserWindow.getAllWindows().length)) return;
  void closeServer();
});
