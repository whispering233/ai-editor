export type ZoomIntent = "in" | "out" | "reset";

export interface ZoomState {
  percent: number;
  atMin: boolean;
  atMax: boolean;
  atDefault: boolean;
}

export interface AboutInfo {
  appVersion: string;
  electron: string;
  chromium: string;
  node: string;
  libraryRoot: string;
  logFile: string;
}

export interface DesktopBridge {
  pickDirectory(): Promise<string | null>;
  getLibraryRoot(): Promise<string | null>;
  changeLibraryRoot(): Promise<string | null>;
  getZoomState(): Promise<ZoomState>;
  setZoom(intent: ZoomIntent): Promise<void>;
  onZoomChanged(handler: (state: ZoomState) => void): () => void;
  onFlushRequest(handler: () => Promise<boolean>): () => void;
  getAboutInfo(): Promise<AboutInfo>;
  onOpenAbout(handler: () => void): () => void;
}

declare global {
  interface Window {
    aiEditorDesktop?: DesktopBridge;
  }
}

export function desktopBridge(): DesktopBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = window.aiEditorDesktop;
  return typeof bridge?.pickDirectory === "function" ? bridge : null;
}
