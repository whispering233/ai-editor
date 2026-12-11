// @whispering233/ai-editor-db JSON 原子写核心：临时文件 + fsync + rename 流程**禁止**绕过（流程与理由见 docs/design/10-data-model.md §5）；时间由应用层写入（ISO 8601），模块内不生成时间。

import { closeSync, fsyncSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/** 当前时间 ISO 8601（UTC）。仅作为「应用层写时间」的便捷辅助供调用方（server 层）使用——本模块的 outline / project
 * 读写接口一律不隐式生成时间，时间戳由调用方显式传入并写入数据文件（约定）。 */
export function nowIso(): string {
  return new Date().toISOString();
}

/** JSON 原子写：临时文件（`wx` 独占）+ fsync + rename + 目录 fsync（流程与理由**单源** = docs/design/10-data-model.md §5）；失败**保留临时文件**作排查现场、原文件不动，并发进程不可能互相覆盖临时文件。
 * `opts.mode`（凭据类 0o600）在**临时文件即生效**、rename 保持模式 ⇒ 每次重写后权限不被重置（云端凭据 `cloud.json`）。 */
export function writeJsonAtomic(filePath: string, data: unknown, opts?: { mode?: number }): void {
  const dir = dirname(filePath);
  const tmpPath = join(dir, `.${basename(filePath)}.tmp`);
  let fd: number | undefined;
  try {
 // 清理上次崩溃可能残留的临时文件（ENOENT 忽略，其余错误上抛）
    try {
      unlinkSync(tmpPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    const payload = `${JSON.stringify(data, null, 2)}\n`;
 // "wx"：独占创建——若存在文件（含并发竞争）立即失败，绝不覆盖他人临时文件
    fd = openSync(tmpPath, "wx", opts?.mode ?? 0o644);
    writeFileSync(fd, payload);
    fsyncSync(fd); // 文件数据落盘后再 rename
    closeSync(fd);
    fd = undefined;
    renameSync(tmpPath, filePath); // 原子覆盖
    fsyncDir(dir);
  } catch (err) {
 // 失败：关闭可能还开着的 fd，保留临时文件供排查，异常向上抛（原文件未被触碰）
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
 // 忽略关闭失败，原始异常优先
      }
    }
    throw err;
  }
}

/** fsync 目录，确保 rename 的目录项持久化。部分平台（如 Windows）不支持对目录 open/fsync，失败时静默忽略—— 主链路（文件 fsync + rename）已保证文件内容完整，
 * 目录项未落盘仅意味着断电后文件可能回到旧版本，属可接受的降级。 */
function fsyncDir(dir: string): void {
  let dfd: number | undefined;
  try {
    dfd = openSync(dir, "r");
    fsyncSync(dfd);
  } catch {
 // 平台不支持目录 fsync 时忽略
  } finally {
    if (dfd !== undefined) {
      try {
        closeSync(dfd);
      } catch {
        // closeSync 失败无从处置：目录 fsync 已按降级忽略，关闭错误不得覆盖原结果
      }
    }
  }
}

/** 文本文件原子写（同款流程，不 JSON 序列化——非 JSON 数据文件如 `AGENTS.md` 用）：失败同样保留临时文件、原文件不动。 */
export function writeTextAtomic(filePath: string, content: string): void {
  const dir = dirname(filePath);
  const tmpPath = join(dir, `.${basename(filePath)}.tmp`);
  let fd: number | undefined;
  try {
 // 清理上次崩溃可能残留的临时文件（ENOENT 忽略，其余错误上抛）
    try {
      unlinkSync(tmpPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
 // "wx"：独占创建——若存在文件（含并发竞争）立即失败，绝不覆盖他人临时文件
    fd = openSync(tmpPath, "wx", 0o644);
    writeFileSync(fd, content);
    fsyncSync(fd); // 文件数据落盘后再 rename
    closeSync(fd);
    fd = undefined;
    renameSync(tmpPath, filePath); // 原子覆盖
    fsyncDir(dir);
  } catch (err) {
 // 失败：关闭可能还开着的 fd，保留临时文件供排查，异常向上抛（原文件未被触碰）
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
 // 忽略关闭失败，原始异常优先
      }
    }
    throw err;
  }
}

/** 读取 UTF-8 文本文件；文件不存在返回 null，其余错误上抛 */
export function readTextFileOrNull(filePath: string): string | null {
  try {
    return readFileSync(filePath, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}
