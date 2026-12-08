// 项目配置类型：API 形态（camelCase）+ project.json 存储形态（snake_case）两套

import type { WorkspaceKind } from "../constants/workspace.js";

/** 项目语言 */
export type ProjectLanguage = "zh" | "en";

/**
 * 项目配置（API 响应形态，GET /api/v1/project/config）
 * 项目规则不在本结构里——唯一事实源 = 项目目录 AGENTS.md（见 GET /api/v1/project/agents）
 */
export interface ProjectConfig {
  id: string;
  name: string;
  language: ProjectLanguage;
 /**
 * 工作区类型（**恒下发**，2026-10）：服务端经 shared `resolveWorkspaceKind` 兜底后输出，
 * 客户端不二次兜底。决定目录映射（`books/` / `practice/`）、AI 工具集与提示词、导航
 */
  kind: WorkspaceKind;
 /**
 * 预置作家 id（**仅练习工作区有值**，2026-10）：project.json 的 `author_id`，键集 = shared
 * `AUTHOR_CATALOG`；小说工作区 / 存量练习工作区缺该字段（或值已不在预置清单）→ null。
 * 恒下发，客户端不二次兜底
 */
  authorId: string | null;
 /** schema 版本（对应 project.json 的 schema_version） */
  schemaVersion: number;
 /** 大纲「当前位置」节点 id（伏笔健康指标依赖）；null = 未设置 */
  currentPosition: string | null;
 /** 推演边界标记（**章**节点 id 数组；顺序 = 可见章先序，由写入侧归一；字段缺失 = []） */
  deductionNodes: string[];
 /** 自动备份频率（分钟）；null = 关闭；缺省 10（新项目默认开启，读侧兜底） */
  backupFrequencyMinutes: number | null;
  /** 项目级故事前提（缺键 / 非字符串 → 空串；仅小说工作区注入系统提示，见 10-data-model.md §17） */
  premise: string;
 /**
 * 故事构思（缺键 / 非字符串 → 空串；**不进系统提示**，见 10-data-model.md §17）：
 * 作者自用的长文，上限 = `MAX_PROJECT_STORY_CONCEPT_CHARS`
 */
  storyConcept: string;
  /** 一句话主线（缺键 / 非字符串 → 空串；注入系统提示，排在故事前提之前） */
  logline: string;
  createdAt: string; // ISO 8601
  updatedAt: string;
}

/**
 * project.json 存储形态（内部 snake_case）
 * 硬约束：DeepSeek API key 绝不写入本文件
 */
export interface ProjectFileConfig {
  id: string;
  name: string;
  language: ProjectLanguage;
 /**
 * 工作区类型（**可选字段**，2026-10）：存量文件缺该键 / 值为未知值 → 读侧兜底 `novel`
 *（shared `resolveWorkspaceKind`，非本字段的消费点各自兜底 = 多处口径）。
 * 写侧：仅创建时显式写入；`PUT /project/config` 不接受修改（改 kind 会破坏目录语义），
 * 读侧兜底**不落盘**（不因读取把缺省值补进存量文件）
 */
  kind?: WorkspaceKind;
 /**
 * 预置作家 id（**可选字段**，2026-10）：仅 `kind = "practice"` 有意义；**写侧只在懒创建练习工作区时
 * 写入**（`POST /project/create` 的 `author_id` 入参），`PUT /project/config` 不接受修改。
 * 缺失 / 未知值的练习工作区不在根首页列出，其练习端点 → 400 `VALIDATION_ERROR`
 */
  author_id?: string;
  schema_version: number;
  current_position: string | null;
  /**
   * 项目级故事前提（**可选键**，2026-12）：作者在概览页写的一段「这本书讲什么」，
   * 作为内核提示词之后的追加段进系统提示（口径见 `docs/design/10-data-model.md` §17）。
   * 缺键 / 非字符串 → 空串；上限 = shared `MAX_PROJECT_PREMISE_CHARS`（写入侧校验，读侧不夹逼）。
   */
  premise?: string;
 /**
 * 故事构思（**可选键**，2026-12）：作者自用的长文构思，**不进系统提示**；
 * 缺键 / 非字符串 → 空串；上限 = shared `MAX_PROJECT_STORY_CONCEPT_CHARS`（写入侧校验，读侧不夹逼）
 */
  story_concept?: string;
 /**
 * 一句话主线（**可选键**，2026-12）：作为内核提示词之后的追加段进系统提示（排在 `premise` 之前）；
 * 缺键 / 非字符串 → 空串；上限 = shared `MAX_PROJECT_LOGLINE_CHARS`（写入侧校验，读侧不夹逼）
 */
  logline?: string;
 /**
 * 推演边界标记（**可选字段**，2026-09）：章节点 id 数组；顺序 = 可见章先序（写入侧去重 + 归一）；
 * 缺失 = 空数组（旧文件兜底）；软删 / 已失效 id 由渲染、注入、工具三处过滤，不自动清理
 */
  deduction_nodes?: string[];
 /**
 * 自动备份频率（**可选字段**——旧项目文件可缺失，读侧兜底缺省 10；
 * 写侧「只写显式值」：未在 patch 中出现则不写盘，避免污染旧数据）
 * 仅接受枚举 1/5/10/15/30/60（BACKUP_FREQUENCIES）；null / 0 = 关闭（0 为读侧兼容旧数据语义）
 */
  backup_frequency_minutes?: number | null;
  created_at: string;
  updated_at: string;
}

/**
 * 项目规则文件（项目规则唯一事实源）
 * GET /api/v1/project/agents 响应形态
 */
export interface ProjectAgents {
 /** 文件内容（文件不存在 → 空串） */
  content: string;
 /** 文件是否存在（false 时 content 为空串） */
  exists: boolean;
 /** 文件 mtime（ISO 8601；文件不存在 → null）——外部修改检测依据 */
  updatedAt: string | null;
}
