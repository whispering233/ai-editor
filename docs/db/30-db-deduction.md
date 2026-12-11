# 剧情推演三表（docs/db）

三张表只服务小说工作区的剧情推演（沙盒数据结构，不进小说语义）。表集与全局约定见 [`00-db-index.md`](./00-db-index.md)，语义见 `../design/70-deduction.md`，端点见 `../api/140-api-deduction.md`。

## `deduction_sessions` 推演会话

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| id | TEXT | 是 | 无 | 主键，`dd-*` |
| name | TEXT | 是 | 无 | 会话名；上限 = `MAX_DEDUCTION_NAME_CHARS` |
| anchor | TEXT | 是 | 无 | 起点 JSON，三种形状：`{ kind: "outline", chapter_id }` \| `{ kind: "draft", draft_id, chapter_id }` \| `{ kind: "volume", volume_id }`；形状单源 = shared `DeductionAnchor` |
| created_at | TEXT | 是 | 无 | ISO 8601，应用层写入 |
| updated_at | TEXT | 是 | 无 | ISO 8601；只随改名推进（写轮次不碰本表） |

- 索引/约束：主键 `id`；无索引。
- 关系：`anchor` 内的 `chapter_id` / `volume_id` → `outline.json` 章 / 卷节点、`draft_id` → `deduction_drafts`（无 FK，存在性由写入侧守卫；上游已删时提升中止）。卷锚点的落点 = 该卷（空卷 = 卷首，非空卷 = 卷末）。
- 待下线：无

## `deduction_rounds` 推演轮次

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| id | TEXT | 是 | 无 | 主键，`dr-*` |
| session_id | TEXT | 是 | 无 | 所属推演会话（无 FK；同会话轮次一次全读） |
| parent_candidate_id | TEXT | 否 | NULL | NULL = 根轮；否则 = 上一轮某个候选 id（`dc-*`） |
| params | TEXT | 是 | 无 | 本轮参数快照 JSON（随轮落档，改标签重跑可复现）；含可选 `premise`（故事前提，仅根轮 + 卷锚点 + 该卷无可见章；不是独立列） |
| candidates | TEXT | 是 | 无 | 三条候选 JSON：`[{ id, ord, label, chapters[] }]`；**落库后不可变** |
| selected_candidate_id | TEXT | 否 | NULL | 当前选中的候选（NULL = 未选；只保留最后一次） |
| created_at | TEXT | 是 | 无 | ISO 8601；该轮的排序键（升序 = 树生成序） |

- 索引/约束：主键 `id`；无索引。
- 关系：`session_id` → `deduction_sessions.id`；`parent_candidate_id` / `selected_candidate_id` → 本会话 `candidates` JSON 内的候选 id（引用藏在 JSON 列里，无 FK）。树在内存里重建。
- 待下线：无

## `deduction_drafts` 副大纲

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| id | TEXT | 是 | 无 | 主键，`df-*` |
| name | TEXT | 是 | 无 | 名称（允许重名）；上限 = `MAX_DEDUCTION_NAME_CHARS` |
| anchor | TEXT | 是 | 无 | 与推演会话同形状（原样拷贝，不引入第四种锚点） |
| chapters | TEXT | 是 | 无 | 生成章 JSON：`[{ id: "ch-*", title, summary, function?, tension?, tags? }]`；**章 id 创建时即最终**（与大纲节点同一 id 空间） |
| promoted_at | TEXT | 否 | NULL | 非 NULL = 已提升（提升幂等、整页只读的判据） |
| created_at | TEXT | 是 | 无 | ISO 8601，应用层写入 |
| updated_at | TEXT | 是 | 无 | ISO 8601，应用层写入 |

- 索引/约束：主键 `id`；无索引。
- 关系：`anchor` 同 `deduction_sessions`；`chapters` 内的 `ch-*` 提升时原样写入 `outline.json`（不重新分配 id，正文 / 关系 / Delta 才能按 id 续上）。
- 待下线：无

## 三表共同约束

> 实现：draft 的生成章 `ch-*` 由**创建方（路由层）生成后传入**，db 层只存不生成（与大纲节点同一 id 空间）；`session.updated_at` 只随改名推进（轮次写入不碰 sessions 表）；JSON 列坏值降级（对象列 → `null`、数组列 → `[]`）。

- **无外键、无索引、无软删**：跨表引用由写入侧守卫；删除 = 物理删（推演不进回收站，它不是创作数据）。
- **JSON 列一律 text 模式**：`anchor` / `params` / `candidates` / `chapters` 防御解析（同全局约定）。
- **写入面**：`deduction_rounds` 的唯一写入点 = `submit_deduction_round` 工具；`deduction_sessions` / `deduction_drafts` 只由 GUI 端点写。
- **不进小说语义**：不参与 Delta / 关系表 / 回收站 / 章序 / 码字统计——推演的章不在 `outline.json` 里。
- 随 `data.db` 进备份 / 云端 / 导出，零额外管道。
