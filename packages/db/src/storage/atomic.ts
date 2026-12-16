import { closeSync, fsyncSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

export function nowIso(): string {
  return new Date().toISOString();
}

function closeQuietly(fd: number | undefined): void {
  if (fd === undefined) return;
  try {
    closeSync(fd);
  } catch {
    return;
  }
}

function writeAtomic(filePath: string, mode: number, payload: () => string | Uint8Array): void {
  const dir = dirname(filePath);
  const tmpPath = join(dir, `.${basename(filePath)}.tmp`);
  let fd: number | undefined;
  try {
    try {
      unlinkSync(tmpPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    const value = payload();
    fd = openSync(tmpPath, "wx", mode);
    writeFileSync(fd, value);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(tmpPath, filePath);
    fsyncDir(dir);
  } catch (err) {
    closeQuietly(fd);
    throw err;
  }
}

export function writeJsonAtomic(filePath: string, data: unknown, opts?: { mode?: number }): void {
  writeAtomic(filePath, opts?.mode ?? 0o644, () => `${JSON.stringify(data, null, 2)}\n`);
}

function fsyncDir(dir: string): void {
  let dfd: number | undefined;
  try {
    dfd = openSync(dir, "r");
    fsyncSync(dfd);
  } catch {
    return;
  } finally {
    closeQuietly(dfd);
  }
}

export function writeTextAtomic(filePath: string, content: string): void {
  writeAtomic(filePath, 0o644, () => content);
}

export function writeBytesAtomic(filePath: string, bytes: Uint8Array): void {
  writeAtomic(filePath, 0o644, () => bytes);
}

export function readTextFileOrNull(filePath: string): string | null {
  try {
    return readFileSync(filePath, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}
