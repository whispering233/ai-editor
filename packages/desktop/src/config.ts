import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { parseWindowState, type WindowState } from "./window-state.js";
import { isZoomFactor } from "./zoom.js";

export interface DesktopConfig {
  projectRoot: string;
  zoom: number;
  window: WindowState | null;
}

export interface DesktopConfigPatch {
  projectRoot: string;
  zoom?: number;
  window?: WindowState | null;
}

export function desktopConfigPath(userDataDir: string): string {
  return join(userDataDir, "desktop.json");
}

export function libraryMarkerPath(root: string): string {
  return join(root, ".ai-editor", "library.json");
}

export function suggestedLibraryDir(documentsDir: string): string {
  return join(documentsDir, "AI Editor");
}

function isCloudSynced(documentsDir: string): boolean {
  return /onedrive/i.test(documentsDir);
}

export function libraryRootCandidates(dirs: {
  documents: string;
  home: string;
  userData: string;
}): string[] {
  const candidates: string[] = [];
  if (!isCloudSynced(dirs.documents)) candidates.push(suggestedLibraryDir(dirs.documents));
  candidates.push(join(dirs.home, "AI Editor"));
  candidates.push(join(dirs.userData, "AI Editor"));
  return [...new Set(candidates)];
}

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
  const zoom = (parsed as { zoom?: unknown }).zoom;
  const window = (parsed as { window?: unknown }).window;
  return { projectRoot: root, zoom: isZoomFactor(zoom) ? zoom : 1, window: parseWindowState(window) };
}

export function readDesktopConfig(file: string): DesktopConfig | null {
  try {
    return parseDesktopConfig(readFileSync(file, "utf-8"));
  } catch {
    return null;
  }
}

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
  app: "ai-editor";
  createdAt: string;
}

export function writeLibraryMarker(root: string, at: Date = new Date()): void {
  const file = libraryMarkerPath(root);
  if (existsSync(file)) return;
  mkdirSync(dirname(file), { recursive: true });
  const marker: LibraryMarker = { app: "ai-editor", createdAt: at.toISOString() };
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(marker, null, 2)}\n`, "utf-8");
  renameSync(tmp, file);
}
