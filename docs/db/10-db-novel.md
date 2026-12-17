# 小说工作区数据表（docs/db）

七张表只服务小说语义（`entities` / `relation_records` / `delta_records` / 正文、快照、统计与批注）。表集、全局字段约定与表级关系见 [`00-db-index.md`](./00-db-index.md)。

## `entities` 实体表

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| id | TEXT | 是 | 无 | 主键；类型前缀 + nanoid |
| type | TEXT | 是 | 无 | 七类之一：`character` / `setting` / `location` / `hook` / `event` / `timepoint` / `reference` |
| name | TEXT | 是 | 无 | 显示名；关系展示、列表行、AI 检索都读它（改名不产生 Delta） |
| data | TEXT | 是 | `{}` | 各类型专属字段的 JSON，按键表见下 |
| sort_order | INTEGER | 否 | NULL | 类型内线性序：`event` / `timepoint` 各自 `0..n-1`（拖拽为权威）；`setting` 为**同级组内**序（NULL = 未参与手动排序）；其余类型恒 NULL。**人物排序不走本列**（走 `data.priority`） |
| created_at | TEXT | 是 | 无 | ISO 8601，应用层写入 |
| updated_at | TEXT | 是 | 无 | ISO 8601；提案快照比对依据 |
| deleted_at | TEXT | 否 | NULL | 软删标记；非 NULL 进回收站，本体保留可还原 |

- 索引/约束：主键 `id`；`CHECK entities_type_check (type IN ('character','setting','location','hook','event','timepoint','reference'))`；**无索引**（单书实体量级为数百行，列表按类型全扫描）。
- 关系：`relation_records` / `delta_records` / `document_records` 以 `id` 逻辑引用本表（无 FK，存在性由写入侧守卫）；设定层级由 `belongs_to` 关系表达，不存 `data.parent_id`。
- 待下线：无

### `data` 按 `type` 的键

| type | 键 | 说明 |
| :--- | :--- | :--- |
| `character` | `role` / `description` / `priority` | **不可变层**（不进变更记录、不参与状态计算）：`role` 角色定位、`description` 概述（必填**仅前端校验**）、`priority` 取值 = shared `CHARACTER_PRIORITIES`，缺键 / `null` = 未分级 |
| | `alias` / `gender` / `age` / `race` / `motivation` / `personality[]` / `ability_panel` / `custom_fields` | **可变层**（可被 Delta 命中）：`alias` 单值；`age` 可文本或数字；`ability_panel` 结构见下 |
| `setting` | `description` / `tags[]` / `rules[]` / `custom_fields` | `tags` = 分类标签（统一字段，筛选走它）；`rules` = 规则条款；层级 = `belongs_to` 关系、分类 = `tags` |
| `location` | `type` / `parent_id` / `description` / `custom_fields` | 有层级语义的地点用 `parent_id` |
| `hook` | `status` / `category` / `expected_payoff` / `payoff_timing` / `half_life` / `is_core` / `notes` / `expected_resolve_node_id` | `status` 取值 = shared `HOOK_STATUSES`；`expected_resolve_node_id` 的 UI / 数据层 / 分析层三层口径见 `../design/10-data-model.md` §4 |
| `event` | `description` / `tags[]` | 时间标签不在这里（在 `timepoint` 实体 + `occurs_at` 关系） |
| `timepoint` | 无 | 时间标签文本 = `name`，可重命名 |
| `reference` | `type` / `url` / `tags[]` | `type` 自由文本分类（缺省 `material` 由写入侧兜底）；**正文不在 `data`**——存 `document_records`（`owner_kind='reference'`）；`url` 无唯一约束、不建索引 |

### 人物 data 分层

> 实现：能力面板由 shared `coerceAbilityValue` / 防御解析器归一——`children` 非数组或空数组 → 归一为叶子（与「删掉最后一个子节点即降级为叶子」一致）；分支节点丢弃 `value`（分支不可赋值），未知键丢弃、不改入参。

| 分层 | 字段 | 参与 Delta |
| :--- | :--- | :--- |
| 不可变 | `entities.name`（列）、`data.role`、`data.description`、`data.priority` | 否——不可变字段白名单单源 = shared `IMMUTABLE_FIELDS.character` |
| 可变 | `data.alias` / `gender` / `age` / `race` / `motivation` / `personality[]` / `ability_panel` 叶子值 / `custom_fields` | 是 |
| 关系网 | `relation_records` 行 | 否 |

- 档位取值、顺序与中文标签单源 = shared `CHARACTER_PRIORITIES`；本文件不复述取值，排序 rank 由常量顺序派生（`GET /entity/character?sort=priority`：档位升序 → 未分级沉底 → `updated_at` 降序 → `id` 升序）。
- `ability_panel` 形状 = `{ name: string; value?: string | number; children?: ...[] }[]`：**有 `children` = 分支（不可赋值）**，无 `children` 或空数组 = 叶子（可赋值），嵌套层数不限，顺序 = 数组顺序（无 `sort_order` 列）。
- 该字段在 `characterDataSchema` 里是**宽校验**（`z.unknown()`）：服务端不因面板结构拒绝写入，**所有读端必须先过 shared `parseAbilityPanel` 规范化**（缺失 / 顶层非数组 → 空面板；坏元素跳过）。
- 待下线：无

## `relation_records` 通用关系表

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| id | TEXT | 是 | 无 | 主键 |
| source_type | TEXT | 是 | 无 | 源端类型：实体类型名，或 `outline_node` |
| source_id | TEXT | 是 | 无 | 源端 id（实体 id 或大纲节点 id） |
| target_type | TEXT | 是 | 无 | 目标端类型，取值同 `source_type` |
| target_id | TEXT | 是 | 无 | 目标端 id |
| relation_type | TEXT | 是 | 无 | **无 CHECK**：预定义 17 类 ∪ 自定义类型；自定义语法见下 |
| metadata | TEXT | 否 | NULL | JSON 扩展元数据，`{ label?, description? }` |
| created_at | TEXT | 是 | 无 | ISO 8601，应用层写入 |
| updated_at | TEXT | 是 | 无 | ISO 8601；软删 / 还原也更新（提案快照比对） |
| deleted_at | TEXT | 否 | NULL | **级联软删**标记：仅实体 / 节点级联删除时写入；手动删关系 = 物理删（不进回收站） |

- 索引/约束：主键 `id`；三个部分索引 `idx_relation_source (source_id)` / `idx_relation_target (target_id)` / `idx_relation_type (relation_type)`，均带 `WHERE deleted_at IS NULL`。
- 关系：两端以 `(type, id)` 逻辑引用 `entities` 行或 `outline.json` 节点；常规查询校验两端均未软删（可见性联动见 `../design/10-data-model.md` §6），restore 级联还原。
- 待下线：无

### 预定义关系类型表

单源 = shared `RELATION_TYPE_META`（`label` / `group` / `symmetric` / `endpoints`，`Record<RelationType, …>` 保证编译期不漏）；本表是它的镜像，增删类型先改常量再改本表。`endpoints` 只收窄 UI 选单与 AI 工具白名单，**服务端不因端点对不匹配拒绝**（专属校验只有三条：伏笔源端仅章、`belongs_to` 防环、`occurs_at` 1:n）。

| relation_type | 端点（源 → 目标） | 说明 |
| :--- | :--- | :--- |
| `belongs_to` | `character → setting`；`setting → setting` | 所属；setting 侧表达设定父子（子 → 父） |
| `owns` | `character → setting` | 拥有 |
| `masters` | `character → setting` | 掌握 |
| `ally` | `character → character` | 盟友（对称） |
| `rival` | `character → character` | 对手（对称） |
| `mentor` | `character → character` | 师徒（有向） |
| `family` | `character → character` | 家族（对称） |
| `kills` | `character → character` | 击杀 |
| `appears_in` | `* → outline_node` | 出现于（任意实体 → 大纲节点） |
| `occurs_at` | `timepoint → event`；`outline_node → location` | 挂载时间点（1:n）；大纲节点 → 地点为兼容映射 |
| `plot_edge` | `outline_node(chapter) → outline_node(chapter)` | 画布剧情连线 |
| `plants` | `outline_node(chapter) → hook` | 埋设 |
| `advances` | `outline_node(chapter) → hook` | 推进 |
| `resolves` | `outline_node(chapter) → hook` | 回收 |
| `depends_on` | `hook → hook` | 伏笔依赖 |
| `involves` | `hook → *` | 涉及（伏笔 → 任意实体） |
| `occurs_in` | `event → outline_node` | 事件锚定于大纲节点（多对多） |

- `endpoints` 缺省 = 通配；`"*"` 只在**声明侧**生效，实际端点带 `"*"` 一律不匹配。写成对而不是独立的 from/to 集合，否则会推出 `timepoint → location` 这类不存在的关系。
- `symmetric` 只有 `ally` / `rival` / `family`（语义对等：展示层合并 + 「双向」徽标，不自动建反边）；其余预定义与**所有自定义类型**有向。
- **关系说明**：`metadata` 归一唯一实现 = shared `normalizeRelationMetadata`（只认 `label` / `description` 两键，各自 `trim`、空串删键；其余键保留不报错）。口径见 `../api/40-api-relation.md`。
- 自定义类型：`trim` 后非空、长度 ≤ `RELATION_TYPE_MAX_LENGTH`、禁控制字符（校验单源 = shared 纯函数）；类型只活在数据里，无中心记录、无改名入口。

## `delta_records` 属性变更表

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| id | TEXT | 是 | 无 | 主键 |
| node_id | TEXT | 是 | 无 | 触发变更的大纲节点 id；**写入侧只收 `chapter`**（非章 400） |
| target_type | TEXT | 是 | 无 | 被改实体类型（白名单不含 `event`） |
| target_id | TEXT | 是 | 无 | 被改实体 id |
| changes | TEXT | 是 | 无 | JSON 数组：`[{ field, op, from?, to?, value? }]`；`field` 支持点分嵌套路径，`op` ∈ `set` / `update` / `add` / `remove` |
| description | TEXT | 是 | 无 | 人类可读描述 |
| order | INTEGER | 是 | `0` | 同一节点内多个 Delta 的排序；服务端全局单调递增生成 |
| created_at | TEXT | 是 | 无 | ISO 8601，应用层写入 |
| updated_at | TEXT | 是 | 无 | ISO 8601；提案快照比对 |
| deleted_at | TEXT | 否 | NULL | 级联软删标记（触发节点或目标实体级联删除时写入） |

- 索引/约束：主键 `id`；无其他约束与索引（列名 `"order"` 是 SQLite 关键字，由 drizzle 双引号转义）。
> 实现：写入层（`queries/delta.ts`）**不校验**触发节点 / 目标端点的存在性——存在性校验在路由层（`POST /delta` 未定义相应的 404）；指向不存在 id 的记录会按可见性规则**永久不可见**（幽灵记录，回收站之外只能靠挂空诊断报告）。
- 关系：`node_id` → `outline.json` 章节点、`target_id` → `entities` 行；任一端软删即不可见（`../design/10-data-model.md` §6）。
- 语义（章序前缀累积、字段路径与面板解析、状态机字段用 `set`）见 `../design/10-data-model.md` §4。
- 待下线：无

## `document_records` 块文档表

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| owner_kind | TEXT | 是 | 无 | `'chapter'` \| `'reference'`（枚举值少且稳定，不加 CHECK） |
| owner_id | TEXT | 是 | 无 | 章节点 id（`ch-*`）或参考资料实体 id（`ref-*`） |
| content | TEXT | 是 | 无 | 块数组 JSON 字符串——**真相**；服务端读路径不解析 |
| content_text | TEXT | 是 | 无 | 服务端派生的轻量 md 投影（AI 读取 / 列表摘要 / 搜索 / 字数） |
| created_at | TEXT | 是 | 无 | ISO 8601，应用层写入 |
| updated_at | TEXT | 是 | 无 | ISO 8601；同时是版本戳（多标签页防覆盖） |

- 索引/约束：**复合主键 `(owner_kind, owner_id)`**——一个 owner 一行（upsert 覆盖）；无其他索引。
> 实现：upsert 单条 `INSERT ... ON CONFLICT DO UPDATE`（无需读后写，天然原子）——`created_at` 只在首次写入时落下，`updated_at` 每次写入推进（版本戳，供 `base_updated_at` 比对拦覆盖）。
- 关系：`owner_id` 逻辑引用 `outline.json` 章节点或 `entities` 参考资料行（无 FK：两个 owner 分居两个存储），存在性与类型由写入侧守卫。
- 无软删：生命周期跟随 owner——owner 软删期间行保留但不可见（端点 404），还原后原样可见，purge 时一并删行。
- **写入校验**：`content` 只做浅校验（`JSON.parse` 后必须是数组）；不做块级 schema 校验（块格式归编辑器所有）。
- **投影单一写入人**：`content_text` 只能由服务端从 `content` 重算（客户端不得提交），派生失败不得阻断保存。语义见 `../design/10-data-model.md` §13。
- 待下线：无

## `document_snapshots` 章正文历史快照表

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| seq | INTEGER | 是 | 自增 | 主键；**唯一排序键**（列表 / 裁剪 / 恢复都按它，同一秒多次保存也不乱序） |
| owner_kind | TEXT | 是 | 无 | `'chapter'`（本期只压章正文） |
| owner_id | TEXT | 是 | 无 | 章节点 id |
| content | TEXT | 是 | 无 | **被覆盖的旧**块数组 JSON 字符串（当前内容永不进历史） |
| char_count | INTEGER | 是 | 无 | 该快照的正文字数（当时 `content_text` 长度） |
| created_at | TEXT | 是 | 无 | ISO 8601，应用层写入 |

- 索引/约束：主键 `seq`（`AUTOINCREMENT`）；`idx_document_snapshots_owner (owner_kind, owner_id, seq)`。
- 关系：`owner_id` → `outline.json` 章节点（无 FK）。
- 无软删：章软删期间行保留（端点 404），章 purge 时与 `document_records` 行一并物理删。**不存 `content_text`**（恢复时由服务端重算，避免两份投影漂移）。
- 节流、去重、按年龄分桶保留、两个上限与恢复语义见 `../api/110-api-manuscript.md`「章级历史」；数值单源 = shared `constants/snapshot.ts`。
- 保留 = 最近 `SNAPSHOT_RECENT_KEEP` 份 + 每日 / 每周滚动桶各一份；分桶不建表、不改列，只在保存钩子的裁剪里判定（同一份 `data.db` 跨标签页一致）。
- 待下线：无

## `annotation_records` 段落批注表

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| id | TEXT | 是 | 无 | 主键，`ann-*` |
| chapter_id | TEXT | 是 | 无 | 章节点 id（`ch-*`）；**只收 `chapter`**，写入侧守卫 |
| quote | TEXT | 是 | 无 | AI 引用的**原句**——锚点唯一依据（位置由客户端现算，不存偏移） |
| body | TEXT | 是 | 无 | 意见正文（纯文本，不存 markdown） |
| author | TEXT | 是 | 无 | `ai`；列先留，作者写批注未排期 |
| status | TEXT | 是 | `open` | `open` / `resolved` / `dismissed`（枚举值少且稳定，不加 CHECK） |
| created_at | TEXT | 是 | 无 | ISO 8601，应用层写入 |
| updated_at | TEXT | 是 | 无 | ISO 8601；状态切换也推进 |
| kind | TEXT | 是 | `general` | 意见类型：`structure` / `character` / `dialogue` / `prose` / `general`（列序在表末） |

- 索引/约束：主键 `id`；**无索引**（单书批注量级 = 章数 × 每轮上限，全扫可接受，同 `entities` 口径）。触发条件：单书万条级或按章查询出现可感知延迟。
- **`kind` 无 CHECK**：4 类由 AI 在提交时选，`general` = 存量数据 / 异常兜底；加类型只改 shared `ANNOTATION_KINDS` 与文案，不需要迁移。
- 关系：`chapter_id` → `outline.json` 章节点（无 FK，存在性与类型由写入侧守卫）。
- 无软删：生命周期跟随章——章软删期间行保留但不可见，章 purge 时物理删（同 `document_records`）。
- **不存位置**（无 `block_id` / `from` / `to`）：位置是按 `quote` 现算的派生值，存下来就会与正文漂移、成为第二份真相。语义见 `../design/95-annotations.md`。
- 待下线：无

## `writing_stats_daily` 码字日统计表

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| stat_date | TEXT | 是 | 无 | 主键；服务端本地日 `YYYY-MM-DD`（不带时区） |
| chars | INTEGER | 是 | 无 | 当日累计新增正文字数；`CHECK (chars > 0)`——只加正增量，空日不建行 |
| updated_at | TEXT | 是 | 无 | 最后一次累计写入时刻（ISO 8601） |

- 索引/约束：主键 `stat_date`；`CHECK writing_stats_chars_check (chars > 0)`；**无索引**（主键即日期，范围查询走主键）。
- 关系：无（不依赖大纲节点或实体；删章 / 清回收站不抹历史）。
- 无软删：删除即随书目录消失；恢复既有备份包 / 云端拉取按三文件整体回退。
- 口径（正增量、本地日、best-effort）见 `../design/10-data-model.md` §13.1 与 `../api/130-api-writing-stats.md`。
- 待下线：无
