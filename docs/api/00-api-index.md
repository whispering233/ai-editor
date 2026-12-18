# API 接口索引（00）

> 接口速查表。端点契约（请求/响应字段、语义、错误）见各模块文档；公共约定见 [api-public.md](./api-public.md)；错误码见 [error-code.md](./error-code.md)；
> AI 工具（无 HTTP 接口）见 [tool-calling.md](./tool-calling.md)（目录：自动 [tool-calling-auto.md](./tool-calling-auto.md) / 提案与执行 [tool-calling-proposals-execution.md](./tool-calling-proposals-execution.md)）；请求/响应 schema 单一来源：`@whispering233/ai-editor-shared` `types/api.ts`。


### 探活（[api-public.md](./api-public.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| GET | `/api/v1/health` | 公共约定 |

### 项目管理（[10-api-project.md](./10-api-project.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| POST | `/api/v1/project/create` | 项目管理 |
| POST | `/api/v1/project/open` | 项目管理 |
| POST | `/api/v1/project/close` | 项目管理 |
| POST | `/api/v1/project/delete` | 项目管理 |
| GET | `/api/v1/project/list` | 项目管理 |
| GET | `/api/v1/project/config` | 项目管理 |
| PUT | `/api/v1/project/config` | 项目管理 |
| GET | `/api/v1/project/agents` | 项目管理 |
| PUT | `/api/v1/project/agents` | 项目管理 |
| GET | `/api/v1/project/prompts` | 项目管理（书级内核提示词覆盖） |
| PUT | `/api/v1/project/prompts` | 项目管理（书级内核提示词覆盖） |

### 项目导出与导入（[15-api-project-export-import.md](./15-api-project-export-import.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| GET | `/api/v1/project/export` | 项目导出与导入 |
| GET | `/api/v1/project/export-novel` | 项目导出与导入 |
| GET | `/api/v1/project/export-novel-txt` | 项目导出与导入 |
| GET | `/api/v1/project/export-novel-epub` | 项目导出与导入 |
| GET | `/api/v1/project/export-novel-docx` | 项目导出与导入 |
| POST | `/api/v1/project/import` | 项目导出与导入 |

### 备份管理（[20-api-backup.md](./20-api-backup.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| GET | `/api/v1/project/backups` | 备份管理 |
| POST | `/api/v1/project/backup` | 备份管理 |
| POST | `/api/v1/project/backup/rename` | 备份管理 |
| POST | `/api/v1/project/backup/restore` | 备份管理 |
| POST | `/api/v1/project/rename` | 备份管理 |

### 实体 CRUD（[30-api-entity.md](./30-api-entity.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| GET | `/api/v1/entity/directory` | 实体 CRUD（全量名录：人物 / 设定 / 地点，只读） |
| GET | `/api/v1/entity/:type` | 实体 CRUD |
| GET | `/api/v1/entity/:type/:id` | 实体 CRUD |
| GET | `/api/v1/entity/character/:id/mentions` | 实体 CRUD（人物正文提及，仅人物） |
| POST | `/api/v1/entity/:type` | 实体 CRUD |
| PUT | `/api/v1/entity/:type/:id` | 实体 CRUD |
| DELETE | `/api/v1/entity/:type/:id` | 实体 CRUD |

### 实体排序移动与伏笔（[35-api-entity-order-hook.md](./35-api-entity-order-hook.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| PUT | `/api/v1/entity/event/:id/move` | 实体排序移动 |
| PUT | `/api/v1/entity/timepoint/:id/move` | 实体排序移动 |
| PUT | `/api/v1/entity/setting/:id/move` | 实体排序移动 |
| POST | `/api/v1/entity/event/:id/move_to` | 实体排序移动 |
| GET | `/api/v1/hook/expected` | 伏笔专用只读（本章待回收） |
| GET | `/api/v1/hook/written-unresolved` | 伏笔专用只读（已写未回收） |

### 章正文（[110-api-manuscript.md](./110-api-manuscript.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| GET | `/api/v1/manuscript/:chapterNodeId` | 章正文（块文档） |
| GET | `/api/v1/manuscript/:chapterNodeId/text` | 章正文（纯文本；阅读页用） |
| PUT | `/api/v1/manuscript/:chapterNodeId` | 章正文（块文档） |
| GET | `/api/v1/manuscript/:chapterNodeId/snapshots` | 章级历史（列表） |
| GET | `/api/v1/manuscript/:chapterNodeId/snapshots/:seq` | 章级历史（单份正文） |
| POST | `/api/v1/manuscript/:chapterNodeId/restore` | 章级历史（恢复） |

### 码字统计（[130-api-writing-stats.md](./130-api-writing-stats.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| GET | `/api/v1/writing-stats` | 按天码字统计（小说） |

### 小说分析（[150-api-analysis.md](./150-api-analysis.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| POST | `/api/v1/analysis/text` | 全书文本统计快照（词频 / 主题词 / 摘要；小说）；**只读 POST**，body 带可选统计参数（空 body = 缺省） |

### 作品体检（[180-api-diagnostics.md](./180-api-diagnostics.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| GET | `/api/v1/diagnostics/health` | 确定性规则诊断（关系矛盾 / 档案矛盾 / 孤立幽灵 / 伏笔健康；小说）；**只读 GET**，无入参 |

### 检索（[170-api-search.md](./170-api-search.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| GET | `/api/v1/search` | 检索（命令面板：章正文 + 实体名称；结构命中在客户端本地） |

### 段落批注（[190-api-annotations.md](./190-api-annotations.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| GET | `/api/v1/annotation?chapter_id=` | 段落批注（按章列出；小说、只读） |
| PATCH | `/api/v1/annotation/:id` | 段落批注（切换 open / resolved / dismissed） |
| DELETE | `/api/v1/annotation/:id` | 段落批注（物理删） |

### 上下文报告（[160-api-context.md](./160-api-context.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| GET | `/api/v1/context/sessions` | 会话清单（聊天 + 剧情推演 + 行内补全三组） |
| GET | `/api/v1/context/sessions/:type/:id` | 会话上下文组成报告（元数据 + 字数 + 预览） |
| GET | `/api/v1/context/sessions/:type/:id/text` | 按需全文（系统段 / 工具声明 / 某轮消息 / 压缩摘要） |

> 调试页专用，**全只读**：不调 LLM、不落库、不缓存；路由组**不按工作区类型收窄**（两种工作区都能看），但要求项目已打开。

### 作家文风练习（[120-api-practice.md](./120-api-practice.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| GET | `/api/v1/practice/samples` | 作家文风练习 |
| POST | `/api/v1/practice/samples` | 作家文风练习 |
| GET | `/api/v1/practice/samples/:id` | 作家文风练习 |
| PUT | `/api/v1/practice/samples/:id` | 作家文风练习 |
| DELETE | `/api/v1/practice/samples/:id` | 作家文风练习 |
| GET | `/api/v1/practice/style-pack` | 作家文风练习 |
| PUT | `/api/v1/practice/style-pack` | 作家文风练习 |
| DELETE | `/api/v1/practice/style-pack` | 作家文风练习 |
| GET | `/api/v1/practice/free` | 作家文风练习 |
| POST | `/api/v1/practice/free` | 作家文风练习 |
| GET | `/api/v1/practice/free/:id` | 作家文风练习 |
| PUT | `/api/v1/practice/free/:id` | 作家文风练习 |
| DELETE | `/api/v1/practice/free/:id` | 作家文风练习 |

> 点评与出题不在本模块：触发走 `POST /api/v1/chat` + `context.practice_sample_id` / `context.practice_free_piece_id`（见 120 文档「点评 / 出题链路」）。
> 作家介绍 / 作品清单 / 风格说明的**预置文本**没有端点（shared 常量客户端直读）；只有风格说明的**用户覆盖**走 `style-pack` 三个端点。

### 剧情推演（[140-api-deduction.md](./140-api-deduction.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| GET | `/api/v1/deduction/sessions` | 剧情推演（列表） |
| POST | `/api/v1/deduction/sessions` | 剧情推演（新建） |
| GET | `/api/v1/deduction/sessions/:id` | 剧情推演（详情含树） |
| PATCH | `/api/v1/deduction/sessions/:id` | 剧情推演（改名） |
| DELETE | `/api/v1/deduction/sessions/:id` | 剧情推演（删除） |
| POST | `/api/v1/deduction/sessions/:id/select` | 剧情推演（选中候选） |
| GET | `/api/v1/deduction/drafts` | 副大纲（列表） |
| POST | `/api/v1/deduction/drafts` | 副大纲（存为） |
| GET | `/api/v1/deduction/drafts/:id` | 副大纲（详情含继承段） |
| PATCH | `/api/v1/deduction/drafts/:id` | 副大纲（改名 / 编辑生成章） |
| DELETE | `/api/v1/deduction/drafts/:id` | 副大纲（删除） |
| POST | `/api/v1/deduction/drafts/:id/promote` | 副大纲（提升为主大纲，连带上游） |

> 生成不在本模块：触发走 `POST /api/v1/chat` + `context.deduction`（见 140 文档「生成」）。

### 关系管理（[40-api-relation.md](./40-api-relation.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| GET | `/api/v1/relation` | 关系管理 |
| POST | `/api/v1/relation` | 关系管理 |
| PUT | `/api/v1/relation/:id` | 关系管理 |
| DELETE | `/api/v1/relation/:id` | 关系管理 |

### Delta 变更追踪（[50-api-delta.md](./50-api-delta.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| POST | `/api/v1/delta` | Delta 变更追踪 |
| GET | `/api/v1/delta/node/:nodeId` | Delta 变更追踪 |
| POST | `/api/v1/delta/compute` | Delta 变更追踪 |

### 大纲操作（[60-api-outline.md](./60-api-outline.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| GET | `/api/v1/outline` | 大纲操作 |
| POST | `/api/v1/outline` | 大纲操作 |
| PUT | `/api/v1/outline/:nodeId` | 大纲操作 |
| PUT | `/api/v1/outline/:nodeId/move` | 大纲操作 |
| DELETE | `/api/v1/outline/:nodeId` | 大纲操作 |

### 回收站（[70-api-trash.md](./70-api-trash.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| GET | `/api/v1/trash` | 回收站 |
| POST | `/api/v1/trash/entity/:type/:id/restore` | 回收站 |
| POST | `/api/v1/trash/outline/:nodeId/restore` | 回收站 |
| DELETE | `/api/v1/trash/entity/:type/:id` | 回收站 |
| DELETE | `/api/v1/trash/outline/:nodeId` | 回收站 |
| POST | `/api/v1/trash/clear` | 回收站（全部清空） |

### AI 对话与提案确认（[80-api-chat.md](./80-api-chat.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| POST | `/api/v1/chat` | AI 对话与提案确认（SSE） |
| GET | `/api/v1/chat/sessions` | AI 对话与提案确认 |
| GET | `/api/v1/chat/sessions/:id/messages` | AI 对话与提案确认 |
| GET | `/api/v1/chat/sessions/:id/branches` | AI 对话与提案确认（分支元数据） |
| GET | `/api/v1/chat/sessions/:id/messages/:messageId/thinking` | 思维链全文（按块按需拉取） |
| DELETE | `/api/v1/chat/sessions/:id` | 删除会话（物理删文件；404/409） |
| POST | `/api/v1/names/resolve` | AI 对话与提案确认 |
| POST | `/api/v1/proposal/:proposalId/confirm` | AI 对话与提案确认 |
| POST | `/api/v1/proposal/:proposalId/reject` | AI 对话与提案确认 |

### 云端存档（[100-api-cloud.md](./100-api-cloud.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| GET | `/api/v1/cloud/status` | 云端存档 |
| PUT | `/api/v1/cloud/config` | 云端存档 |
| POST | `/api/v1/cloud/test` | 云端存档 |
| POST | `/api/v1/cloud/push` | 云端存档 |
| POST | `/api/v1/cloud/pull` | 云端存档 |
| GET | `/api/v1/cloud/remote-books` | 云端存档 |
| POST | `/api/v1/cloud/import-book` | 云端存档 |

### 系统设置（[90-api-settings.md](./90-api-settings.md)）

| 方法 | 路径 | 文档 |
| :--- | :--- | :--- |
| GET | `/api/v1/settings/llm` | 系统设置 |
| PUT | `/api/v1/settings/llm` | 系统设置 |
| GET | `/api/v1/settings/pi/dir` | 系统设置（pi 配置目录） |
| PUT | `/api/v1/settings/pi/dir` | 系统设置（pi 配置目录） |
| GET | `/api/v1/settings/config-file/:name` | 系统设置（本机配置文件文本） |
| PUT | `/api/v1/settings/config-file/:name` | 系统设置（本机配置文件文本） |
