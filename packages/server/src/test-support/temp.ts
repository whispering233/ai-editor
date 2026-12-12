import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onCleanup } from "./lifecycle.js";

const RM_OPTIONS = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 } as const;

export function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  onCleanup(() => {
    rmSync(dir, RM_OPTIONS);
  });
  return dir;
}

export interface TempDirs {
  make(prefix?: string): string;
}

export function tempDirs(): TempDirs {
  return { make: (prefix = "ai-editor-case-") => makeTempDir(prefix) };
}
