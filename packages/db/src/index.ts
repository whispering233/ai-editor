// @whispering233/ai-editor-db 入口：建表 / 连接 / JSON 存储 / 增量迁移 / 各查询模块的聚合导出。
// 会话文件（`sessions/*.jsonl`）不归本包：新格式读写 = pi `SessionManager`，旧 v1 只留 `migrations/legacy-sessions.ts` 供迁移 006 一次性导出（不导出）。
export * from "./schema.js";
export * from "./connection.js";
export * from "./storage/atomic.js";
export * from "./storage/outline.js";
export * from "./storage/project.js";
export * from "./queries/migration.js";
export * from "./migrations/index.js";
export * from "./queries/outline-ops.js";
export * from "./queries/entity.js";
export * from "./queries/backup-stats.js";
export * from "./queries/relation.js";
export * from "./queries/delta.js";
export * from "./queries/compute-state.js";
export * from "./queries/trash.js";
export * from "./queries/hook.js";
export * from "./queries/outline-metadata.js";
export * from "./queries/document.js";
export * from "./queries/practice.js";
export * from "./queries/writing-stats.js";
export * from "./queries/document-snapshots.js";
export * from "./queries/annotation.js";
export * from "./queries/deduction.js";
