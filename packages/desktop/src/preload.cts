import { contextBridge, ipcRenderer } from "electron";

interface ZoomState {
  percent: number;
  atMin: boolean;
  atMax: boolean;
  atDefault: boolean;
}

interface AboutInfo {
  appVersion: string;
  electron: string;
  chromium: string;
  node: string;
  libraryRoot: string;
  logFile: string;
}

contextBridge.exposeInMainWorld("aiEditorDesktop", {
  pickDirectory: (): Promise<string | null> => ipcRenderer.invoke("desktop:pick-directory"),
  getLibraryRoot: (): Promise<string | null> => ipcRenderer.invoke("desktop:get-library-root"),
  changeLibraryRoot: (): Promise<string | null> => ipcRenderer.invoke("desktop:change-library-root"),
  getZoomState: (): Promise<ZoomState> => ipcRenderer.invoke("desktop:get-zoom-state"),
  setZoom: (intent: "in" | "out" | "reset"): Promise<void> => ipcRenderer.invoke("desktop:set-zoom", intent),
  onZoomChanged: (handler: (state: ZoomState) => void): (() => void) => {
    const listener = (_event: unknown, state: ZoomState): void => handler(state);
    ipcRenderer.on("desktop:zoom-changed", listener);
    return () => {
      ipcRenderer.removeListener("desktop:zoom-changed", listener);
    };
  },
  getAboutInfo: (): Promise<AboutInfo> => ipcRenderer.invoke("desktop:get-about-info"),
  onOpenAbout: (handler: () => void): (() => void) => {
    const listener = (): void => handler();
    ipcRenderer.on("desktop:open-about", listener);
    return () => {
      ipcRenderer.removeListener("desktop:open-about", listener);
    };
  },
  onFlushRequest: (handler: () => Promise<boolean>): (() => void) => {
    const listener = (): void => {
      void (async () => {
        let ok = false;
        try {
          ok = (await handler()) === true;
        } catch {
          ok = false;
        }
        ipcRenderer.send("desktop:flush-done", ok);
      })();
    };
    ipcRenderer.on("desktop:flush-request", listener);
    return () => {
      ipcRenderer.removeListener("desktop:flush-request", listener);
    };
  },
});
