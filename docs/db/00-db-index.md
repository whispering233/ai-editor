# 数据模型索引（docs/db）

本目录只描述**当前结构**：字段、约束、表间引用。语义与不变式在 `../design/`，端点契约在 `../api/`——同一件事不写第二遍。改结构必须同一个 commit 改本目录。

## 事实源

| 范围 | 事实源 | 说明 |
| :--- | :--- | :--- |
| `data.db` 表结构 | `packages/db/src/tables.ts` | drizzle `sqliteTable` 定义 + `CREATE_TABLES_SQL` 常量同文件双声明，列名 / 类型 / notNull / 主键由 `schema.test.ts` 机械对齐 |
| `project.json` / `outline.json` | `packages/shared/src/types/project.ts` / `types/outline.ts` 的存储形态（snake_case）；读侧校验在 `packages/db/src/storage/{project,outline}.ts` | 文件名与目录见 `40-db-files.md` |

- `packages/db/src/migrations/` 是版本演进的执行手段，**不描述当前结构**；演进史只由 `git log` 与 `CHANGELOG.md` 承载。
> 实现：迁移条目 = 每版本一个 `NNN_*.ts`，`export default { version, up }`；`index.ts` 按 version 升序聚合为 `MIGRATIONS`，条目 `version` = 目标 `user_version`（v=N → N+1）。迁移集**构建期冻结**（tsc 编译进 dist，无运行时目录读取——避免「读目录顺序不稳定 / 漏文件」的运行时不确定性）。
- 版本号常量 `SCHEMA_VERSION` 在 `packages/db/src/schema.ts`；三态分流、迁移执行与重建兜底属 open 管道行为，见 `../design/10-data-model.md` §7 与 `../api/10-api-project.md`。
- 文档与事实源不一致时以事实源为准，并立即修正本目录。

## 表清单

所有工作区（`kind = "novel"` / `"practice"`）的 `data.db` 都建**全部 13 张表**——表结构声明单源，不按 `kind` 建表；非本类型的表是空表。目录映射（`books/` ↔ `practice/`）与能力面由 `project.json` 的 `kind` 决定，见 `../design/architecture.md`。

| 表 | 领域 | 用途 | 见 |
| :--- | :--- | :--- | :--- |
| `entities` | 小说 | 人物 / 设定 / 地点 / 伏笔 / 事件 / 时间点 / 参考资料 | `10-db-novel.md` |
| `relation_records` | 小说 | 通用关系（含 `plot_edge` 连线、`occurs_at` 挂载） | `10-db-novel.md` |
| `delta_records` | 小说 | 属性变更记录 | `10-db-novel.md` |
| `document_records` | 小说 | 块文档（章正文 / 参考资料正文） | `10-db-novel.md` |
| `document_snapshots` | 小说 | 章正文历史快照 | `10-db-novel.md` |
| `annotation_records` | 小说 | 段落批注（AI 审稿意见锚定原文） | `10-db-novel.md` |
| `writing_stats_daily` | 小说 | 码字日统计 | `10-db-novel.md` |
| `practice_samples` | 练习 | 范文样本 | `20-db-practice.md` |
| `practice_free_pieces` | 练习 | 自由练习篇 | `20-db-practice.md` |
| `practice_style_packs` | 练习 | 风格说明覆盖 | `20-db-practice.md` |
| `deduction_sessions` | 推演 | 推演会话 | `30-db-deduction.md` |
| `deduction_rounds` | 推演 | 推演轮次 | `30-db-deduction.md` |
| `deduction_drafts` | 推演 | 副大纲 | `30-db-deduction.md` |

## 全局字段约定

- **时间列**：一律 TEXT 存 ISO 8601（如 `2026-08-01T10:00:00Z`），由应用层写入；不用 SQLite `datetime('now')`——回收站排序要跨 SQLite 与 `outline.json` 统一格式。
- **JSON 列**（`data` / `metadata` / `changes` / `feedback` / `anchor` / `params` / `candidates` / `chapters`）：TEXT 原样存储，**不用 drizzle `mode:'json'`**；解析防御在行映射层（坏 JSON 不得打挂整表查询）。
- **主键**：业务表一律用 TEXT 业务 id；两个例外——`document_snapshots.seq` 是 INTEGER 自增（排序键），`writing_stats_daily.stat_date` 以本地日日期串作主键（该表无独立 id 列）。
- **id 前缀空间**：实体 `char-*` / `set-*` / `loc-*` / `hook-*` / `ev-*` / `tp-*` / `ref-*`（单源 = shared `ENTITY_ID_PREFIX`）；大纲节点 `vol-*` / `ch-*` / `sc-*`；练习 `ps-*` / `pf-*`；推演 `dd-*` / `dr-*` / `dc-*`（候选，活在 JSON 列内）/ `df-*`；批注 `ann-*`；`document_records.owner_id` 直接复用章节点 id 或参考资料实体 id。
- **软删**：只有 `entities` / `relation_records` / `delta_records` 有 `deleted_at`（NULL = 未删，非 NULL 进回收站）。其余表无软删——删除即物理删，或生命周期跟随 owner（`document_*` / `annotation_records` 跟随章）。
- **外键**：全库**零 FK**。跨表引用一律逻辑引用，存在性由写入侧守卫（见各表「关系」行）。
- **CHECK**：只有两处——`entities.type` 的 7 值枚举、`writing_stats_daily.chars > 0`。枚举值少且稳定的列（`document_records.owner_kind`、`practice_free_pieces.topic_source`）不加 CHECK。
- **索引**：只有 `relation_records` 的三个部分索引（`deleted_at IS NULL`）与 `document_snapshots` 的 owner 索引；其余表不建索引（主键即访问路径，或单工作区数据量小到全扫可接受）。

## 表级关系

跨存储（`entities` 在库内、章节点在 `outline.json`）的引用没有 FK，删除与可见性由应用层负责：软删级联见 `../design/10-data-model.md` §6，purge 物理删见 `../api/70-api-trash.md`。

| 引用 | 语义 | 无 FK 的原因 |
| :--- | :--- | :--- |
| `relation_records.source_id` / `target_id` → `entities` 行或 `outline.json` 节点 | 关系两端（由 `*_type` 决定落到哪侧） | 端点分居两个存储 |
| `delta_records.node_id` → `outline.json` 章节点 | 触发变更的章 | 同上；且写入侧只收章 |
| `delta_records.target_id` → `entities` 行 | 被改实体 | 同上 |
| `document_records.owner_id` → `outline.json` 章 / `entities` 参考资料行 | 正文归属（由 `owner_kind` 决定） | 同上 |
| `document_snapshots.owner_id` → `outline.json` 章节点 | 快照归属 | 同上 |
| `annotation_records.chapter_id` → `outline.json` 章节点 | 批注归属（只收章） | 跨存储 |
| `deduction_rounds.session_id` → `deduction_sessions.id` | 轮次归属 | 同表内引用，写入侧守卫 |
| `deduction_rounds.parent_candidate_id` / `selected_candidate_id` → `candidates` JSON 内的候选 id | 推演树 | 引用藏在 JSON 列里 |
| `deduction_*.anchor` 内的 `chapter_id` / `draft_id` | 起点 | 跨存储 |
| `practice_samples.work_id` → shared 预置作品清单 | 范文归属 | 清单是代码常量，不在库里 |
| `writing_stats_daily` / `practice_style_packs` | 无引用 | 主键即全部语义（日期 / 作家 id） |
