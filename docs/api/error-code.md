# 错误码说明（ErrorCode）

> **单一来源**：`@whispering233/ai-editor-shared` `types/api.ts` `ERROR_CODES` 枚举——REST 错误响应与工具结果共用（**SSE 流内无 `error` 帧**，错误以 `agent_end` 的 `stopReason`/`errorMessage` 表达，见 `80-api-chat.md`）；本文档表格为同一枚举的说明视图，新增/修订错误码须同步改 `ERROR_CODES` 枚举。**服务端另有扩展码**（不在 shared 枚举内，与 client 的 `CLIENT_NETWORK_ERROR` 同类）：`INTERNAL_ERROR` 500 / `FORBIDDEN` 403 / `NOT_FOUND` 404 / `NO_PROJECT_OPEN` 409 / `PROJECT_ALREADY_EXISTS` 409 / `LLM_API_KEY_MISSING` 400 / 云端存档七码（**已全部实现**：`CLOUD_NOT_CONFIGURED` 409 / `CLOUD_AUTH_FAILED` 502 / `CLOUD_UNREACHABLE` 502 / `CLOUD_QUOTA_EXCEEDED` 502 / `CLOUD_BACKUP_TOO_LARGE` 400 / `CLOUD_CONFLICT` 409 / `CLOUD_FILE_NOT_FOUND` 404）；均在 `packages/server/src/middleware/error.ts` 的 `SERVER_ERROR_CODES`）。错误码分散（shared 枚举 + 服务端补充 + client 补充）为已登记技术债，MVP 不收敛。

| code | HTTP | 说明 |
| :--- | :--- | :--- |
| `VALIDATION_ERROR` | 400 | 400 参数校验失败（entity/delta/outline 创建等）；**另有 404 用法**：备份不存在 / 本机没有可推送的本地备份（`20-api-backup.md`、`100-api-cloud.md`） |
| `ENTITY_NOT_FOUND` | 404 | 404 实体不存在（详情/更新/删除/restore） |
| `RELATION_EXISTS` | 409 | 409 关系已存在 |
| `EVENT_ALREADY_MOUNTED` | 409 | 409 事件已挂载时间点，occurs_at 1:n 重复挂载拒绝 |
| `RELATION_NOT_FOUND` | 404 | 404 关系不存在 |
| `OUTLINE_NODE_NOT_FOUND` | 404 | 404 大纲节点不存在（compute / path / restore / purge）；**例外**：`PUT /project/config` 写侧同码用 **400**（参数语义错误而非资源访问，见 `10-api-project.md`）；`POST /api/v1/deduction/sessions` 的 `kind="volume"` 起点卷不存在 / 已软删也用 **400**（见 `140-api-deduction.md`） |
| `OUTLINE_ANCESTOR_DELETED` | 409 | 409 restore 时存在软删祖先 |
| `INVALID_PROJECT_PATH` | 400 | 400 create/open/delete 路径校验失败（含「不在该工作区类型的目录下」） |
| `KIND_MISMATCH` | 400 | 400 工作区类型不匹配：（①）小说语义端点/字段被练习工作区（或反向）访问（如练习工作区写 `current_position` / 调 `export-novel` / `export-novel-txt` / 调小说实体端点）；（②）**覆盖类写包入口**（`POST /project/backup/restore` / `POST /cloud/pull` / `POST /project/import` 的 id 命中覆盖恢复）的包内 `kind` 与目标工作区 `kind` 不符。文案分别为「该端点仅适用于小说工作区」/「该端点仅适用于练习工作区」/「备份包的工作区类型（X）与当前工作区（Y）不符」（X / Y = 工作区类型的中文名，取 shared `WORKSPACE_KIND_LABELS`：`小说` / `文风练习`——**不用**程序侧词 `novel` / `practice`） |
| `PRACTICE_NOT_FOUND` | 404 | 404 练习样本 / 自由练习篇不存在（详情、保存稿件、删除时行不存在） |
| `DEDUCTION_SESSION_NOT_FOUND` | 404 | 404 剧情推演不存在（详情 / 改名 / 删除 / 选中候选 / 存为副大纲） |
| `DEDUCTION_DRAFT_NOT_FOUND` | 404 | 404 副大纲不存在（详情 / 编辑 / 删除 / 提升 / 作为推演起点时） |
| `DEDUCTION_ANCHOR_BROKEN` | 400 | 400 提升时无法确定落点：上游副大纲已被删除、起点章已 purge，**或起点章不属于任何卷**（存量直挂 root）/ 所属卷已不存在（v1 不跨卷，必须能定出落点卷）；**卷锚点的卷已删 / 不是卷**——**中止整条链**，不跳段落地 |
| `DEDUCTION_DRAFT_PROMOTED` | 400 | 400 已提升（`promoted_at` 非空）的副大纲禁止编辑——改了会与 `outline.json` 里同 id 的副本静默分叉 |
| `ANNOTATION_NOT_FOUND` | 404 | 404 批注不存在（PATCH / DELETE）；**章已软删时同样返回本码**——不可见的对象一律按不存在处理（GET 按章列时则是空列表，不是错误）；见 `190-api-annotations.md` |
| `PROPOSAL_STALE` | 409 | 409 确认时引用快照不一致 |
| `PROPOSAL_NOT_FOUND` | 404 | 404 proposal_id 不存在 |
| `PROPOSAL_PROJECT_MISMATCH` | 409 | 409 提案所属项目 ≠ 当前项目 |
| `SESSION_NOT_FOUND` | 404 | 404 会话不存在（消息/思维链/删除端点：id 经磁盘发现解析未命中，或会话文件已被删除） |
| `SESSION_BUSY` | 409 | 409 删除会话时该会话有在途 SSE 流（拒绝删除） |
| `BRANCH_TARGET_MISSING` | 400 | 400 编辑重发 / 重新生成时活动分支没有 user 消息可回退（空会话 / 只有系统消息）；`branch_from` / `leaf` 指向不存在 / 不属于该会话 / 会话首条 system 条目；或 `branch_from` 末端有悬空工具调用（末条可见 assistant 的 toolCall 无配对 toolResult） |
| `THINKING_NOT_FOUND` | 404 | 404 思维链全文端点：blockIndex 越界或该块非 thinking |
| `CHAT_BUSY` | 409 | 409 当前项目已有在途 chat 流（单项目单流约束） |
| `SCHEMA_VERSION_MISMATCH` | 409 | 409 导入 zip 的 data.db user_version 与当前程序版本不匹配（拒绝导入，不静默重建） |
| `PROJECT_VERSION_NEWER` | 409 | 409 open 时项目 data.db user_version 高于当前程序版本（拒绝打开并提示升级程序，堵降级数据丢失） |
| `BACKUP_TARGET_EXISTS` | 409 | 409 重命名备份目标文件名已存在（B2.6：renameSync 目标存在会静默覆盖——显式拒绝防数据丢失） |
| `DOCUMENT_STALE` | 409 | 409 保存**章正文**（`PUT /api/v1/manuscript/:chapterNodeId`）时版本戳不一致（另一标签页/窗口已写入）；仅当请求携带 `base_updated_at` 时校验，省略 = 覆盖保存。**不含参考资料**：`PUT /api/v1/entity/reference/:id` 无版本戳参数（`.strict()`），参考资料正文冲突 = 后写覆盖（与其它实体一致） |
| `SNAPSHOT_NOT_FOUND` | 404 | 404 章级历史快照不存在：`POST /api/v1/manuscript/:chapterNodeId/restore` 的目标 `snapshot_id` 或 `GET .../snapshots/:seq` 的 `seq` 未命中该章快照（`seq` 全局自增，跨章读不到） |
| `REFERENCE_FILE_MISSING` | —（已移除） | 已从 shared `ERROR_CODES` 枚举删除（参考资料不再有磁盘文件与扫描链路，外部编辑改为单文件导入导出，见 [30-api-entity.md](./30-api-entity.md)） |
| `DELTA_CONFLICT` | —（已废弃） | 已废弃（computeState 以 conflicts 字段替代 409） |
| `TOOL_RESULT_TOO_LARGE` | — | 单条工具结果超 token 上限：**截断 + 结构化提示**（不终止对话；同时写调试日志使用量类别） |
| `CLOUD_NOT_CONFIGURED` | 409 | 409 云盘未配置（`cloud.json` 的 webdav url/username/password 三项未齐）就调用需要云端的动作（已实现） |
| `CLOUD_AUTH_FAILED` | 502 | 502 云盘认证失败（上游 401/403：凭据被吊销、应用密码错误、权限不足）；不自动重试，引导去设置页核对（已实现） |
| `CLOUD_UNREACHABLE` | 502 | 502 云盘不可达（网络 / DNS / TLS / 超时 / 上游 5xx）；本地功能不受影响（已实现） |
| `CLOUD_QUOTA_EXCEEDED` | 502 | 502 云盘配额耗尽（上游 507 或 403 带配额提示：空间或上传流量用尽，免费账户 1GB/月）（已实现） |
| `CLOUD_BACKUP_TOO_LARGE` | 400 | 400 备份包超过云盘单文件上限（`MAX_CLOUD_FILE_BYTES`，**推送前本地判定**，不等服务器回 413）（已实现） |
| `CLOUD_CONFLICT` | 409 | 409 推送时云端 head ≠ 本机 `lastPushedFileName`（另一台机器写过）→ 弹出裁决（保留云端 / 用本机强推）（已实现） |
| `CLOUD_FILE_NOT_FOUND` | 404 | 404 拉取指定的云端备份不存在（已被保留策略清理或被手动删除）；云端还没有可拉取的备份（先在本机推送一份）同码（已实现） |
| `NO_PROJECT_OPEN` | 409 | 409 无当前项目（服务端扩展码，复用） |

- REST 错误响应统一 `{ success: false, error: { code, message } }`；**SSE 流内无独立 `error` 事件**——错误以 `agent_end` 帧的 `stopReason`（`error`/`aborted`）与 `errorMessage` 表达（见 [80-api-chat.md](./80-api-chat.md)）。
- HTTP 状态码约定：200 成功 / 400 参数 / 404 不存在 / 409 冲突 / 500 服务端错误（端点级特例见各模块文档）。
- `DELTA_CONFLICT` 为修订废弃码（computeState 改 skipped/conflicts 字段呈现），保留枚举兼容历史引用。

