// 项目规则文件的自动迁移（`project.json` 的遗留 `prompt` 字段 → 规则文件；一次性、幂等、失败不阻塞）
//
// **为什么单独一个文件**：它是打开路径（project-context.ts 的 detectProject）与覆盖路径
// （backup.ts 的 overwriteProjectFiles / routes/project.ts）的共同依赖。放在 backup.ts 会让
// 「备份」模块承担打开语义；放在 project-context.ts 则会被 backup.ts 反向 import，形成
// `backup → project-context → backup` 的运行时循环（project-context 的 setCurrentProject 要启停
// backup 的定时器）。所以落成**叶子模块**：只依赖 db 的文件读写与 `type ProjectContext`（类型
// 擦除，不产生运行时边）。

import { readAgentsFile, writeAgentsFile } from "@whispering233/ai-editor-db";
import type { ProjectContext } from "./project-context.js";

/**
 * 自动迁移：`project.json` 存在非空 `prompt` 时把内容原样写成项目规则文件；规则文件已存在则跳过
 * （一次性），迁移后条件不再满足（`prompt` 保留为遗留数据，宽松读取）。
 *
 * 触发点：打开项目时（`detectProject` 启动即打开 + open 路由）+ restore / import 覆盖路径
 * （`overwriteProjectFiles` 同步 config 后——恢复含遗留 prompt 的旧备份时，内存 config 先有提示词
 * 而规则文件尚未落地，故本次恢复期间读不到规则，要等下次 open 的迁移写出来）。
 *
 * 写入失败**只记录日志、不阻塞打开**，下次 open 重试。
 *
 * @param project 已打开的项目上下文（root 指向项目目录）
 */
export function migratePromptToAgents(project: ProjectContext): void {
  const prompt = project.config.prompt;
  if (typeof prompt !== "string" || prompt.trim() === "") return; // 无 prompt 无需迁移
  if (readAgentsFile(project.root) !== null) return; // 已有规则文件则不覆盖（一次性）
  try {
    writeAgentsFile(project.root, prompt);
  } catch (err) {
    // 迁移失败不阻塞打开：记录日志，下次 open 重试
    console.error("[server] AGENTS.md 自动迁移失败（下次打开重试）:", err);
  }
}
