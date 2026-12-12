import { app, dialog, type BrowserWindow } from "electron";
import { releaseTagUrl } from "@whispering233/ai-editor-shared";
import { UPDATE_PROMPT_BUTTONS, UPDATE_PROMPT_DEFAULT_INDEX, updatePromptAction } from "./update-prompt.js";
import electronUpdater from "electron-updater";

const { autoUpdater } = electronUpdater;

export function isUpdateSupported(): boolean {
  return process.platform === "win32" && app.isPackaged;
}

export interface UpdateDeps {
  win: BrowserWindow;
  closeServer: () => Promise<void>;
  logFile: string;
  openExternal: (url: string) => void;
}

let manualCheckInFlight = false;

const INSTANT_DOWNLOAD_MS = 1200;

export function setupAutoUpdate(deps: UpdateDeps): void {
  if (!isUpdateSupported()) return;

  autoUpdater.logger = {
    info: (message: unknown) => console.log(message),
    warn: (message: unknown) => console.warn(message),
    error: (message: unknown) => console.error(message),
  };

  autoUpdater.disableWebInstaller = true;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;

  autoUpdater.on("update-downloaded", (info) => {
    if (manualCheckInFlight) return;
    void promptInstall(deps, info.version).catch((err: unknown) => {
      console.error("[desktop] 更新安装提示失败", err);
    });
  });

  void autoUpdater.checkForUpdates().catch(() => {});
}

async function promptInstall(deps: UpdateDeps, version: string): Promise<void> {
  const { response } = await dialog.showMessageBox(deps.win, {
    type: "info",
    message: `新版本 ${version} 已下载`,
    detail: `当前版本 v${app.getVersion()}。重启后自动安装，只替换程序文件，不影响你的书库数据。`,
    buttons: [...UPDATE_PROMPT_BUTTONS],
    defaultId: UPDATE_PROMPT_DEFAULT_INDEX,
    cancelId: UPDATE_PROMPT_DEFAULT_INDEX,
    noLink: true,
  });
  const action = updatePromptAction(response);

  if (action === "notes") {
    deps.openExternal(releaseTagUrl(version));
    return;
  }
  if (action !== "install") return;

  await deps.closeServer();
  autoUpdater.quitAndInstall(true, true);
}

export async function checkForUpdatesManually(deps: UpdateDeps): Promise<void> {
  if (!isUpdateSupported()) return;

  if (manualCheckInFlight) {
    await info(deps, "正在检查 / 下载更新", "完成后会提示你重启安装。");
    return;
  }
  manualCheckInFlight = true;
  try {
    let result: Awaited<ReturnType<typeof autoUpdater.checkForUpdates>> = null;
    try {
      result = await autoUpdater.checkForUpdates();
    } catch (err) {
      await showFailure(deps, "检查更新失败", err);
      return;
    }

    if (result === null || result.isUpdateAvailable !== true) {
      await info(deps, `已是最新版本（v${app.getVersion()}）`);
      return;
    }

    const version = result.updateInfo.version;
    const downloadPromise = result.downloadPromise;
    if (downloadPromise === null || downloadPromise === undefined) {
      await info(deps, `发现新版本 v${version}`, "下载完成后重启安装即可。");
      return;
    }

    const finishedInstantly = await Promise.race([
      downloadPromise.then(
        () => true,
        () => true,
      ),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), INSTANT_DOWNLOAD_MS)),
    ]);
    if (!finishedInstantly) {
      await info(deps, `发现新版本 v${version}，正在后台下载…`, "完成后会提示你重启安装。");
    }

    try {
      await downloadPromise;
    } catch (err) {
      await showFailure(deps, "下载新版本失败", err);
      return;
    }

    await promptInstall(deps, version);
  } finally {
    manualCheckInFlight = false;
  }
}

async function info(deps: UpdateDeps, message: string, detail?: string): Promise<void> {
  await dialog.showMessageBox(deps.win, {
    type: "info",
    message,
    ...(detail === undefined ? {} : { detail }),
    buttons: ["好"],
    noLink: true,
  });
}

async function showFailure(deps: UpdateDeps, title: string, err: unknown): Promise<void> {
  const detail = err instanceof Error ? err.message : String(err);
  console.error(`[desktop] ${title}：${detail}`);
  await dialog.showMessageBox(deps.win, {
    type: "error",
    message: title,
    detail: `${detail}\n\n日志：${deps.logFile}`,
    buttons: ["好"],
    noLink: true,
  });
}
