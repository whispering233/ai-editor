# 练习三表（docs/db）

三张表只服务 `kind = "practice"` 工作区（一个工作区 = 一位预置作家）；与小说语义表互不混装。表集与全局约定见 [`00-db-index.md`](./00-db-index.md)，语义与不变式见 `../design/60-practice.md`。

## `practice_samples` 范文样本

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| id | TEXT | 是 | 无 | 主键，`ps-*` |
| work_id | TEXT | 否 | NULL | 关联的预置作品 id；NULL = 「其他」（无 FK，存在性由写入侧按 shared 预置作品清单守卫） |
| excerpt_label | TEXT | 是 | `''` | 片段说明；空串 = 未填；上限 = `MAX_PRACTICE_EXCERPT_LABEL_CHARS` |
| text | TEXT | 是 | 无 | 范文快照（**不可变**）；上限 = `MAX_PRACTICE_SAMPLE_CHARS` |
| draft | TEXT | 是 | `''` | 用户仿写稿（**只有用户能写**）；上限 = `MAX_PRACTICE_DRAFT_CHARS` |
| feedback | TEXT | 否 | NULL | 点评卡 JSON（AI 产出）；NULL = 未点评 |
| created_at | TEXT | 是 | 无 | ISO 8601，应用层写入 |
| updated_at | TEXT | 是 | 无 | ISO 8601，应用层写入 |

- 索引/约束：主键 `id`；**无索引**（单工作区数据量小，列表全扫）。
- 关系：`work_id` → shared 预置作品清单（代码常量，不在库里）。
- 待下线：无

## `practice_free_pieces` 自由练习篇

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| id | TEXT | 是 | 无 | 主键，`pf-*` |
| topic | TEXT | 是 | `''` | 题目；空串 = 待出题（由出题工具写）；上限 = `MAX_PRACTICE_TOPIC_CHARS` |
| brief | TEXT | 是 | `''` | 写作要求；空串 = 无；上限 = `MAX_PRACTICE_BRIEF_CHARS` |
| topic_source | TEXT | 是 | 无 | `'user'` \| `'ai'`（出题来源，也是「待出题」的判据；枚举值少且稳定，不加 CHECK） |
| draft | TEXT | 是 | `''` | 用户稿件（**只有用户能写**）；上限同仿写稿常量 |
| feedback | TEXT | 否 | NULL | 点评卡 JSON（AI 产出）；NULL = 未点评 |
| created_at | TEXT | 是 | 无 | ISO 8601，应用层写入 |
| updated_at | TEXT | 是 | 无 | ISO 8601，应用层写入 |

- 索引/约束：主键 `id`；无索引。
- 关系：无。
- 待下线：无

## `practice_style_packs` 风格说明覆盖

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| author_id | TEXT | 是 | 无 | 主键；预置作家 id（shared `AUTHOR_CATALOG` 的键） |
| content | TEXT | 是 | 无 | 用户对该作家风格说明的覆盖；上限 = `MAX_PRACTICE_STYLE_PACK_CHARS` |
| updated_at | TEXT | 是 | 无 | ISO 8601，应用层写入 |

- 索引/约束：主键 `author_id`；无索引。
- 关系：`author_id` → shared `AUTHOR_CATALOG`（代码常量）。
- **无行 = 无覆盖**：读侧回退 shared 预置文本，删除行即恢复预置。
- 待下线：无

## 三表共同约束

- **无外键、无索引**：跨表 / 跨模块引用由写入侧守卫（同 `document_records` 先例）。
- **无软删**：删除 = 物理删（回收站是小说语义）。
- **`feedback` 是 JSON 文本列**：读取一律防御解析（坏 JSON 不得打挂列表查询）。
- **写入面按列划分**：`draft` 只由用户经 REST 写；`feedback` / `topic` / `brief` 由 AI 工具写。语义见 `../design/10-data-model.md` §16。
> 实现：db 侧返回形态——详情 / 写入 = 存储形态行（snake_case）、列表 = API 投影形状（camelCase）；列表投影的 `charCount` / `hasDraft` / `hasFeedback` 由 db 层派生（`charCount` 走 SQL `length(...)`，不把长文拉进内存），调用方不复算。
