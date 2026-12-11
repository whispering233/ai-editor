// @whispering233/ai-editor-db project.json 存储模块
// id/name/language/kind/author_id/schema_version/current_position/deduction_nodes/backup_frequency_minutes/
// created_at/updated_at；写入走原子写同款流程，DeepSeek key 绝不写入本文件。项目规则文件读写也收敛于此——
// 项目规则唯一事实源 = 项目目录下的 AGENTS.md。

import { join } from "node:path";
import { statSync } from "node:fs";
import type { ProjectFileConfig } from "@whispering233/ai-editor-shared";
import { resolveWorkspaceKind } from "@whispering233/ai-editor-shared";
// 运行时常量只在 schemas 子路径（根入口是 type-only barrel）；单一事实源 = shared types/api.ts
import { AGENTS_FILE_NAME } from "@whispering233/ai-editor-shared/schemas";
import { readTextFileOrNull, writeJsonAtomic, writeTextAtomic } from "./atomic.js";

/** project.json 文件名（项目根目录） */
export const PROJECT_FILE_NAME = "project.json";

/** 项目规则文件名（re-export shared 的单一事实源；值 = `AGENTS.md`，项目根目录） */
export { AGENTS_FILE_NAME };

/** 读取 project.json：**缺失 → null**（= 未初始化，合成不了默认值——id / name 属初始化逻辑）；**JSON 损坏 → 抛错**，不静默重建。
 * 工作区类型读侧容忍：无效 `kind` 直接剔出返回对象（补缺省会经 `PUT /project/config` 展开写回盘上 = 静默迁移），兜底由消费点 shared `resolveWorkspaceKind` 唯一负责。 */
export function readProjectFile(dir: string): ProjectFileConfig | null {
  const raw = readTextFileOrNull(join(dir, PROJECT_FILE_NAME));
  if (raw === null) return null;
  return validateProjectFile(JSON.parse(raw)); // JSON 损坏抛 SyntaxError，不静默吞
}

/** 校验 project.json 顶层结构（读时校验，与 outline.ts 的 validateOutlineFile 对称）：必检 id / name / schema_version，
 * language / current_position / 时间戳可缺省；节点级字段不校验——格式演进由 schema_version 判定，此处只拦非项目配置的脏数据。 */
function validateProjectFile(parsed: unknown): ProjectFileConfig {
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    typeof (parsed as Record<string, unknown>).id !== "string" ||
    typeof (parsed as Record<string, unknown>).name !== "string" ||
    typeof (parsed as Record<string, unknown>).schema_version !== "number"
  ) {
    throw new Error("project.json 顶层结构不符（需 {id:string, name:string, schema_version:number, ...}）");
  }
  const config = parsed as ProjectFileConfig;
 // 工作区类型（kind）读侧容忍：非字符串 / 未知值 → 剔出（不补缺省值——补键会被 PUT /project/config 展开写回盘上，
 // 把「只读兜底」变成静默迁移）；有效值由 shared `resolveWorkspaceKind()` 在各消费点唯一兜底
  if (config.kind !== undefined && resolveWorkspaceKind(config.kind) !== config.kind) {
    delete config.kind;
  }
  return config;
}

/** 原子写 project.json（同款流程：临时文件 + fsync + rename）。 schema_version 随 config 原样写入——与 outline.json 同步写入是调用方职责。 */
export function writeProjectFile(dir: string, config: ProjectFileConfig): void {
  writeJsonAtomic(join(dir, PROJECT_FILE_NAME), config);
}

// ============ 项目规则文件 ============

/** 读取项目规则：**缺失 → null**（可选文件，新项目 / 未迁移项目可能没有），上层据此给 `exists:false` 并跳过提示词里那段（见 docs/db/40-db-files.md 「AGENTS.md 项目规则」）。 */
export function readAgentsFile(dir: string): string | null {
  return readTextFileOrNull(join(dir, AGENTS_FILE_NAME));
}

/** 原子写项目规则（不存在则创建，内容**整体替换**）：空串 = 清空规则但**保留空文件**、不删（exists 语义稳定，见 docs/db/40-db-files.md 「AGENTS.md 项目规则」）。 */
export function writeAgentsFile(dir: string, content: string): void {
  writeTextAtomic(join(dir, AGENTS_FILE_NAME), content);
}

/** 项目规则文件的 mtime（ISO 8601，外部修改检测依据）；不存在 → null（与 `GET /project/agents` 的 `updatedAt` 同语义）。 */
export function agentsFileMtimeIso(dir: string): string | null {
  try {
    return statSync(join(dir, AGENTS_FILE_NAME)).mtime.toISOString();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}
