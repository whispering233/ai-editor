import type { Db } from "../connection.js";
import type { Migration } from "./index.js";

const DECOMPOSE_TABLES_DDL = `
CREATE TABLE IF NOT EXISTS decompose_jobs (
  id                 TEXT PRIMARY KEY,   -- 'job-*'
  status             TEXT NOT NULL,      -- pending | running | paused | done | failed（枚举值少且稳定，不加 CHECK）
  scope_start        INTEGER NOT NULL,   -- 分析范围起始章序（1-based，文件位置序）
  scope_end          INTEGER NOT NULL,
  batch_target_chars INTEGER NOT NULL,   -- 组批目标字数快照（续拆/重跑按同一口径重算批次）
  model              TEXT,               -- 本次使用的模型（provider/id），审计用
  merge_written      TEXT,               -- JSON: 上次归并写入清单（幂等/重跑三路比对）
  error              TEXT,               -- job 级失败摘要
  created_at         TEXT NOT NULL,      -- ISO 8601，应用层写入
  updated_at         TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS decompose_batches (
  job_id      TEXT NOT NULL,             -- → decompose_jobs.id
  seq         INTEGER NOT NULL,          -- 1-based 批序号（文件位置序）
  chapter_ids TEXT NOT NULL,             -- JSON: 本批覆盖的章节点 id 列表（顺序 = 文件序）
  status      TEXT NOT NULL,             -- pending | running | done | failed
  result      TEXT,                      -- JSON: 该批抽取结果（逐章对齐；未完成 = NULL）
  attempts    INTEGER NOT NULL DEFAULT 0,-- 已尝试次数（重试上限见设计文档）
  error       TEXT,                      -- 该批失败摘要
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (job_id, seq)
)
`;

const migration009: Migration = {
  version: 9,
  up(db: Db) {
    db.exec(DECOMPOSE_TABLES_DDL);
  },
};

export default migration009;
