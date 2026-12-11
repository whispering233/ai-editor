// 创作根配置文件（`<创作根>/.ai-editor/config.json`）的相对路径**唯一定义处**
// 一个文件、两个写入者、两组互不相干的键：`debug`（`debug.ts`）与 `lastProject`（`last-project.ts`）——两侧都是「读整份 → 只改本键 → 原子写回」的合并写，互不清除对方的键。
// 键的语义与读写时机留在各自模块里，本文件只管路径。口径见 docs/design/config.md §2。
import { join } from "node:path";

/** 配置文件相对创作根的路径（`debug` / `lastProject` 共用同一文件的不同键） */
export const ROOT_CONFIG_RELATIVE_PATH = join(".ai-editor", "config.json");
