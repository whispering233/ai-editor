# 文件型数据契约（docs/db）

项目目录里除 `data.db` 之外的数据载体。结构事实源见 [`00-db-index.md`](./00-db-index.md)「事实源」；本节描述字段与路径，行为（命名、迁移、恢复、备份策略）在 `../design/` 与 `../api/`。

## 存储布局

```text
创作根（启动目录）
├── .ai-editor/                  # 创作根级偏好与凭据（不进项目文件、不进任何包），见 ../design/config.md
│   ├── config.json              # debug / lastProject
│   ├── cloud.json               # 云存档账号与同步状态（权限 0600）
│   └── library.json             # 书库签名文件（桌面版卸载器只删带它的目录）
├── books/<书名>/                # 小说工作区（kind = "novel"）
│   ├── project.json             # 项目配置（本文件）
│   ├── outline.json             # 大纲树（本文件）
│   ├── AGENTS.md                # 项目规则（可选；存在才进包）
│   ├── prompts.json             # 书级内核提示词覆盖（可选；存在才进包）
│   ├── data.db                  # 表结构见 00/10/20/30
│   ├── .backups/                # 备份 zip（本文件）
│   └── sessions/                # 对话历史（本文件）
│       └── deduction/           # 推演一次性会话
└── practice/<作家名>/           # 练习工作区（kind = "practice"），布局与书同构，project.json 带 author_id
```

- 启动目录自身含 `project.json` 时按单项目打开（旧部署兼容），不套 `books/` 一层。
- `sessions/`、`.backups/` 只存在于工作区目录内；`.ai-editor/` 只在创作根。

## `outline.json` 大纲树

顶层固定为 `{ id: "root", type: "root", schema_version, children[] }`；`children` 一层是卷（存量文件可能含直挂章，见「待下线」）。节点字段：

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| id | string | 是 | 无 | 节点 id，前缀 `vol-*` / `ch-*` / `sc-*` + nanoid |
| type | string | 是 | 无 | `volume` \| `chapter` \| `scene` |
| title | string | 是 | 无 | 节点标题；上限 = `MAX_NODE_TITLE_CHARS` |
| summary | string | 否 | 省略 | 计划摘要；上限 = `MAX_NODE_SUMMARY_CHARS` |
| updated_at | string | 是 | 无 | 任何字段变更（含 `children` 重排、软删 / 还原）时由服务端原子写统一更新；提案快照比对依据（`../design/30-agent-loop.md` §2） |
| data | object | 否 | 省略 | 结构化字段，按层级校验；字段集单源 = shared `OUTLINE_NODE_DATA_SCHEMAS`，语义见 `../design/10-data-model.md` §8。本文件不复述字段清单 |
| children | array | 否 | 省略 | 卷 → 章、章 → 场景；场景是叶子，无该键 |
| deleted | boolean | 否 | `false` | 软删标记，省略即未删 |
| deleted_at | string | 否 | 省略 | 软删时间（ISO 8601）；回收站按它排序，定期清理按它判定保留时长 |

- 索引/约束：**严格三层**（卷 → 章 → 场景，无游离节点），且**根只接纳卷**——两条都是写入侧校验（`../design/10-data-model.md` §2）；软删节点本体保留在文件里，常规查询 / 渲染默认过滤，还原即清标记。
- 关系：章节点 id 被 `document_records` / `document_snapshots` / `delta_records` / `relation_records` 逻辑引用（见 `00-db-index.md`「表级关系」）。
- 别处语义：`project.json` / `outline.json` 顶层的 `schema_version` 只管 JSON 结构演进，**不参与** `data.db` 的 `user_version` 判定。
- **待下线**：根级直挂章——存量文件读容忍（能渲染 / 改名 / 删除 / 拖进卷），但不能新建、也不能移回 root；存储类型 `OutlineFileTree.children` 仍含该联合。

## `project.json` 项目配置

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| id | string | 是 | 无 | 项目身份（`proj-*` + nanoid），跨启动稳定；备份 / 恢复 / 云端的唯一 key——匹配则覆盖恢复，不匹配则导入为新书 |
| name | string | 是 | 目录名 | 书名；与目录名绑定（同名并存时目录与 name 同步去重为 `<书名> (N)`） |
| language | string | 是 | 无 | `"zh"` \| `"en"` |
| kind | string | 否 | 读侧兜底 `novel` | `"novel"` \| `"practice"`；决定目录映射、AI 工具集与内核提示词、路由守卫与左栏导航。写侧只在创建时写入，`PUT /project/config` 不接受修改；读侧兜底**不落盘** |
| author_id | string | 否 | 省略 | 仅练习工作区：预置作家 id（shared `AUTHOR_CATALOG` 的键）；只在懒创建练习工作区时写入。缺失 / 未知值的练习工作区不在根首页列出，其练习端点 400 |
| schema_version | number | 是 | 无 | JSON 结构版本，与 `outline.json` 顶层同步写入 |
| current_position | string \| null | 是 | 无 | 阅读进度的章节点 id；null = 未设置。写入侧须指向存在的非软删 `chapter`（非章 400）；读侧对存量非章值沿父链兜底 |
| deduction_nodes | string[] | 否 | 读侧兜底 `[]` | **推演边界标记**（讨论阶段）的章 id 数组；不决定推演起点、不自动进沙盘注入；顺序 = 可见章先序（写入侧去重 + 树序归一）；软删 / 失效 id 由渲染、讨论注入、工具三处过滤，不自动清理 |
| story_concept | string | 否 | 读侧兜底 `""` | **故事构思**（2026-12）：作者自用的长文构思，**不进系统提示**；上限 = `MAX_PROJECT_STORY_CONCEPT_CHARS`；只对小说工作区可写（练习工作区 400 `KIND_MISMATCH`） |
| premise | string | 否 | 读侧兜底 `""` | **故事前提**（2026-12）：作者在项目概览页维护的一段「这本书讲什么」；进系统提示的 preamble 追加段、排在 `logline` 之后（`../design/20-context.md` §4）；上限 = `MAX_PROJECT_PREMISE_CHARS`；只对小说工作区可写（练习工作区 400 `KIND_MISMATCH`） |
| logline | string | 否 | 读侧兜底 `""` | **一句话主线**（2026-12）：单行摘要，进系统提示、排在最前（`../design/20-context.md` §4）；上限 = `MAX_PROJECT_LOGLINE_CHARS`；只对小说工作区可写（练习工作区 400 `KIND_MISMATCH`） |
| backup_frequency_minutes | number \| null | 否 | `DEFAULT_BACKUP_FREQUENCY_MINUTES` | 自动备份频率；取值 = `BACKUP_FREQUENCIES` 之一，null / `0` = 关闭 |
| created_at | string | 是 | 无 | ISO 8601，应用层写入 |
| updated_at | string | 是 | 无 | ISO 8601，配置变更时更新 |

- 索引/约束：原子写（临时文件 + fsync + rename）；`kind` / `author_id` / `deduction_nodes` / `backup_frequency_minutes` / 三个故事字段缺省均由读侧兜底，**兜底值不写回**存量文件；故事字段写入是**全量替换**（空串 = 清空）。
- 关系：`current_position` / `deduction_nodes` 引用 `outline.json` 章节点（无 FK——跨存储，写入侧校验）。
- 小说语义字段（`current_position` / `deduction_nodes` / `story_concept` / `premise` / `logline`）在练习工作区不写（400 `KIND_MISMATCH`）；`kind` / `backup_frequency_minutes` 两类工作区通用。云盘凭据**不在本文件**（在 `<创作根>/.ai-editor/cloud.json`）。
- **待下线**：无

## `AGENTS.md` 项目规则

- 位置 `<工作区目录>/AGENTS.md`，与三文件同级；**项目规则唯一事实源**（不存在双通道）。
- **可选文件**：不存在 = 规则为空（system prompt 跳过该段）；app 内清空写空文件、不删文件。
- 随包：存在才进备份 / 导出 / 云端包；恢复 / 导入 / 云端拉取按**严格镜像**——包内无该条目即删本机规则文件。
- 外部编辑：文件管理器直接改文件，`GET /project/agents` 回传 mtime 供前端检测；端点见 `../api/10-api-project.md`，注入口径见 `../design/20-context.md` §4。

## `prompts.json` 书级提示词覆盖

| 字段 | 数据类型 | 是否必选 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| version | number | 否 | `1` | 格式版本；不等于 `1` → 整份忽略 |
| enabled | boolean | 否 | `true` | `false` = 本书忽略覆盖但保留文本（调试 A/B 用） |
| prompts | object | 否 | 无 | 键 = `novel` / `practice` / `deduction` / `completion`（只认该书适用键集 shared `PROMPT_KEYS_BY_KIND`），值 = 覆盖文本，单项上限 = shared `MAX_PROMPT_OVERRIDE_CHARS` |

- 索引/约束：无唯一约束；原子写（临时文件 + fsync + rename）；写侧归一——`trim` 后为空 / 与内置逐字相同 → 不写该键、**一份覆盖也不剩则删文件**（回到「没有这个文件」），越界键 400；读侧宽容——坏 JSON / 结构不符 / `version` 不符 → 整份忽略（回落内置，**不影响开书**），越界键忽略。
- 关系：无（不引用 `outline.json` / `data.db` 的任何 id）。
- 随包：**可选条目**——存在才进备份 / 导出 / 云端包；恢复 / 导入 / 云拉取按**严格镜像**（包内无该条目 → 删本机这份）；进变更判定（改它即触发自动备份与云端 `dirty`）。语义与层级见 `../design/20-context.md` §1.1。
- 待下线：无

## `sessions/` 对话历史

- 位置 `<工作区目录>/sessions/`，一 session 一个 JSONL（pi session v3 格式）；**文件名与行结构归 pi `SessionManager`**，本仓不定义、不解析。
- 推演的一次性**生成**会话落 `sessions/deduction/`：pi 的会话发现只读该目录下一层，因此它们自动不进聊天列表。
- 行内补全的每一次会话落 `sessions/completion/`：同上不进聊天列表（只在调试页的上下文报告里看得到）；每次一个文件，不自动清理。
- 推演的**讨论**（含 `deduction_prep` 开篇筹备）是普通聊天会话，照常落 `sessions/` 并进聊天列表；它不是推演轮次，也不写推演三表。
- **纯本地**：不进备份 / 导出 / 云端；恢复类操作（restore / import / 云 pull）不写也不删它。
- 首条 user 消息才落盘 ⇒ `SessionManager.create()` 之后、首条消息之前盘上没有文件。
- session id 是**不透明值**：只能经磁盘发现 + header id 映射解析路径，禁止用客户端传入值拼接。
- 删除 = 物理删文件（无回收站、无软删）；有在途 SSE 的会话拒删。
- 消息投影、列表口径与 thinking 读取见 `../api/80-api-chat.md`；持久化语义见 `../design/10-data-model.md` §10。

## `.backups/` 备份包

- 位置 `<工作区目录>/.backups/`；包内条目 = `project.json` + `outline.json` + `data.db` + 可选 `AGENTS.md` + 可选 `prompts.json`（不含 `sessions/**`）。
- 每项目保留 `MAX_BACKUPS_PER_PROJECT` 份，超出删最旧（清理失败不阻塞备份主流程）。
- 命名格式、变更判定、重命名与恢复语义见 `../api/20-api-backup.md` 与 `../design/10-data-model.md` §11；命名解析唯一实现 = shared `utils/backup.ts`。
