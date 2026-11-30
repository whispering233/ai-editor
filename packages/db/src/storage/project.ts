// @whispering233/ai-editor-db project.json 存储模块（T2.2）
//
// id/name/language/kind/author_id/schema_version/current_position/deduction_nodes/
// backup_frequency_minutes/created_at/updated_at；文件写入走原子写同款流程，
// DeepSeek key 绝不写入本文件。项目规则文件读写也收敛于此——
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

/**
 * 读取 project.json。
 *
 * 缺失文件语义：**返回 null**——project.json 是项目「是否已初始化」的判定文件
 * （首次初始化时自动创建），null 即未初始化，由上层决定创建流程；
 * 与 readOutlineFile（缺失返回空树）语义不同：大纲空树可直接使用，项目配置
 * 不存在则无法合成默认值（id 需生成、name 需取目录名，属初始化逻辑）。
 *
 * 文件存在但 JSON 损坏：**抛错**，不静默重建（同 readOutlineFile 的取舍）。
 * 工作区类型（kind）读侧容忍：缺失 / 非字符串 / 未知值均不视为有效类型（缺失不在返回对象上补键，
 * 避免被写回盘上），有效类型由 shared `resolveWorkspaceKind()` 在消费点兜底。
 *
 * @param dir 项目根目录
 * @returns 项目配置；文件不存在返回 null
 * @throws 文件存在但 JSON 解析失败或顶层结构不符时抛出
 */
export function readProjectFile(dir: string): ProjectFileConfig | null {
  const raw = readTextFileOrNull(join(dir, PROJECT_FILE_NAME));
  if (raw === null) return null;
  return validateProjectFile(JSON.parse(raw)); // JSON 损坏抛 SyntaxError，不静默吞
}

/**
 * 校验 project.json 顶层结构（读时校验，与 outline.ts 的 validateOutlineFile 对称）。
 * 必检字段（oracle 审核补）：id / name / schema_version——schema_version 是 JSON
 * 结构演进判定依据，id/name 是初始化即写入的必填项；language/current_position/
 * current_position/时间戳等属可缺省或后续扩展字段，不在此拦截（避免旧文件误伤）。
 * 节点级字段不逐一校验——文件格式演进由 schema_version 判定，此处只拦
 * 「完全不是项目配置」的脏数据。
 */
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
 // 工作区类型（kind）读侧容忍：非字符串 / 未知值 → 剔出（不在此补缺省值）——补键会被
 // PUT /project/config 的 config 展开写回盘上，把「只读兜底」变成静默迁移；
 // 有效类型由 shared 的 resolveWorkspaceKind() 在各消费点（API 输出 / 目录映射 / 守卫）唯一兜底
  if (config.kind !== undefined && resolveWorkspaceKind(config.kind) !== config.kind) {
    delete config.kind;
  }
  return config;
}

/**
 * 原子写 project.json（同款流程：临时文件 + fsync + rename）。
 * schema_version 随 config 原样写入——与 outline.json 同步写入是调用方职责。
 */
export function writeProjectFile(dir: string, config: ProjectFileConfig): void {
  writeJsonAtomic(join(dir, PROJECT_FILE_NAME), config);
}

// ============ 项目规则文件 ============

/**
 * 读取项目规则文件 内容。
 *
 * 缺失文件语义：**返回 null**—— 是可选文件（新项目/未迁移项目可能没有），
 * 由上层决定（GET /project/agents 返回 exists:false + 空串；chat 注入跳过「## 项目设定」段）。
 *
 * @param dir 项目根目录
 * @returns 文件内容；文件不存在返回 null
 * @throws 文件存在但读取失败（权限等）时抛出
 */
export function readAgentsFile(dir: string): string | null {
  return readTextFileOrNull(join(dir, AGENTS_FILE_NAME));
}

/**
 * 原子写项目规则文件 （同款流程：临时文件 + fsync + rename）。
 * 文件不存在时自动创建；内容**整体替换**（空串 = 清空规则，保留空文件不删除——exists 语义稳定）。
 *
 * @param dir 项目根目录
 * @param content 完整内容
 * @throws 目录不可写 / 磁盘错误时抛出，且原文件保持完好
 */
export function writeAgentsFile(dir: string, content: string): void {
  writeTextAtomic(join(dir, AGENTS_FILE_NAME), content);
}

/**
 * 读取 的 mtime（ISO 8601）——外部修改检测依据。
 * 文件不存在返回 null（与 GET /project/agents 的 updatedAt 语义一致）。
 *
 * @param dir 项目根目录
 * @returns 文件 mtime ISO 字符串；文件不存在返回 null
 */
export function agentsFileMtimeIso(dir: string): string | null {
  try {
    return statSync(join(dir, AGENTS_FILE_NAME)).mtime.toISOString();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}
