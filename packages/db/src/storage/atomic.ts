import { closeSync, fsyncSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

export function nowIso(): string {
  return new Date().toISOString();
}

export function writeJsonAtomic(filePath: string, data: unknown, opts?: { mode?: number }): void {
  const dir = dirname(filePath);
  const tmpPath = join(dir, `.${basename(filePath)}.tmp`);
  let fd: number | undefined;
  try {
    try {
      unlinkSync(tmpPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    const payload = `${JSON.stringify(data, null, 2)}\n`;
    fd = openSync(tmpPath, "wx", opts?.mode ?? 0o644);
    writeFileSync(fd, payload);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(tmpPath, filePath);
    fsyncDir(dir);
  } catch (err) {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
      }
    }
    throw err;
  }
}

function fsyncDir(dir: string): void {
  let dfd: number | undefined;
  try {
    dfd = openSync(dir, "r");
    fsyncSync(dfd);
  } catch {
  } finally {
    if (dfd !== undefined) {
      try {
        closeSync(dfd);
      } catch {
      }
    }
  }
}

export function writeTextAtomic(filePath: string, content: string): void {
  const dir = dirname(filePath);
  const tmpPath = join(dir, `.${basename(filePath)}.tmp`);
  let fd: number | undefined;
  try {
    try {
      unlinkSync(tmpPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    fd = openSync(tmpPath, "wx", 0o644);
    writeFileSync(fd, content);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(tmpPath, filePath);
    fsyncDir(dir);
  } catch (err) {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
      }
    }
    throw err;
  }
}

export function readTextFileOrNull(filePath: string): string | null {
  try {
    return readFileSync(filePath, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}
