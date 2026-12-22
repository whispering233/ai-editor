# 设计文档地图（docs-map）

本文件是**设计文档的唯一索引与阅读顺序来源**。`AGENTS.md` 只放协作纪律与代码级硬约束，不重复这里的索引；新增 / 移动 / 重命名文档时同步改本文件。

## 阅读顺序

`docs/design/00-master-design.md`（产品定位与设计原则）→ `docs/design/architecture.md`（技术栈 / 分包与依赖方向 / pi 嵌入形态）→ 详细设计（`10-data-model.md` → `20-context.md` → `30-agent-loop.md`；按改动面再读 `40-cloud-sync.md` / `50-desktop.md` / `60-practice.md` / `70-deduction.md`）→ `docs/api/`（先 `00-api-index.md` + `api-public.md`）与 `docs/db/`（先 `00-db-index.md`；字段与文件格式「是什么」）→ 前端改动必读 `docs/ui/DESIGN.md`（视觉与布局唯一契约入口）及同目录 `DESIGN-layout-components.md` / `DESIGN-pages.md` / `DESIGN-rules.md`（改样式先改对应文档）。

## 设计（`docs/design/`）

| 文件 | 内容 |
| :--- | :--- |
| `00-master-design.md` | 产品定位、设计原则、非目标（含「批量导入边界」声明） |
| `architecture.md` | 技术栈、分包与依赖方向、pi 嵌入形态、工作区类型与能力收窄 |
| `10-data-model.md` | 数据模型与存储：outline.json / project.json / `sessions/`、编号与章序口径、恢复覆盖语义、`computeState` |
| `20-context.md` | 上下文与提示词：分层注入、聚焦章、预算与分页常量 |
| `30-agent-loop.md` | Agent 循环与提案：工具派发、提案生命周期 |
| `40-cloud-sync.md` | 云端存档：WebDAV 协议与实测口径、状态机、冲突裁决、拉取语义 |
| `50-desktop.md` | 桌面版（Electron 外壳）：进程形态、打包、图标身份、安装器与卸载清理、自动更新 |
| `60-practice.md` | 作家文风练习（`kind = practice`）：预置作家、专属表、工具面收窄、抄写练习（复用范文样本，本机进度与统计） |
| `70-deduction.md` | 剧情推演：沙盘边界、树与副大纲的分工、生成链路与成本口径、提升语义 |
| `80-text-analysis.md` | 小说分析（纯本地文本统计）：文本源、分词与词表、三视图口径、常量与实测边界 |
| `85-diagnostics.md` | 作品体检（确定性规则诊断）：检查项、严重级、扫描口径、页面行为与边界 |
| `90-inline-completion.md` | 章正文行内补全：红线例外的边界、上下文口径、零工具装配、输出止损、触发与节流、评测闭环 |
| `95-annotations.md` | 段落批注：AI 审稿意见的锚点（引用原句）、四通道分工、生成与校验、位置降级与失效、生命周期 |
| `96-entity-highlight.md` | 内联实体高亮：写作页正文实体名装饰、悬停卡、全量名录端点与开关 |
| `97-find-replace.md` | 章内查找 / 替换：匹配口径与键位、单事务替换、强制快照留档与两层撤销 |
| `100-epub-export.md` | EPUB 3 导出：包结构、卷/章在 TOC 的表达、命名与有损边界 |
| `110-docx-export.md` | Word（.docx）导出：OPC 包结构、投稿稿式排版、分页与页码 |
| `build.md` | 运行、构建、打包、发布链路与验证命令 |
| `config.md` | 配置载体与读写边界 |
| `tasks.md` | 【临时】当前任务卡清单（完成后清空） |

## API（`docs/api/`）

| 文件 | 内容 |
| :--- | :--- |
| `00-api-index.md` | 端点总索引（快速查找） |
| `api-public.md` | 公共请求 / 响应约定、公共头、错误包裹 |
| `error-code.md` | 错误码说明 |
| `10-api-project.md` | 项目管理与工作区（创建 / 打开 / 关闭 / 删除 / 列表 / 配置 / 规则 / 提示词） |
| `15-api-project-export-import.md` | 项目导出与导入（zip / 小说文档 / 纯文本 / EPUB / Word） |
| `20-api-backup.md` | 备份、恢复、重命名（命名格式与统计段） |
| `30-api-entity.md` | 实体 CRUD、名录与人物提及、参考资料导入导出 |
| `35-api-entity-order-hook.md` | 实体排序移动与伏笔专用端点 |
| `40-api-relation.md` | 关系管理 |
| `50-api-delta.md` | Delta 变更追踪 |
| `60-api-outline.md` | 大纲操作 |
| `70-api-trash.md` | 回收站 |
| `80-api-chat.md` | AI 对话、SSE 帧集、提案确认、会话状态栏 |
| `90-api-settings.md` | 系统设置 |
| `100-api-cloud.md` | 云端存档端点（状态 / 推送 / 拉取 / 冲突 / 导入新书） |
| `110-api-manuscript.md` | 章正文（块文档）读写 |
| `120-api-practice.md` | 文风练习端点 |
| `130-api-writing-stats.md` | 码字统计（按天） |
| `140-api-deduction.md` | 剧情推演端点（推演会话 / 轮次选中 / 副大纲 / 提升） |
| `150-api-analysis.md` | 小说分析端点（全书文本统计快照） |
| `160-api-context.md` | 上下文报告端点（调试页：会话清单 / 组成报告 / 按需全文） |
| `170-api-search.md` | 检索端点（命令面板：章正文 + 实体名称；结构命中在客户端本地） |
| `180-api-diagnostics.md` | 作品体检端点（确定性规则诊断；只读 GET） |
| `190-api-annotations.md` | 段落批注端点（按章列出 / 三态切换 / 删除；小说） |
| `tool-calling.md` | Tool Calling 设计：定义 / 分级 / 设计原则 / 执行契约与工具目录入口 |
| `tool-calling-auto.md` | 自动工具目录（查询 / 外部检索 / 分析 / 伏笔 / 推演 / 批注） |
| `tool-calling-proposals-execution.md` | 提案类与执行类工具目录 |

## 数据与界面

| 文件 | 内容 |
| :--- | :--- |
| `docs/db/00-db-index.md` | 数据模型索引：事实源、13 表清单、全局字段约定、表级关系 |
| `docs/db/10-db-novel.md` | 小说七表（`entities` / `relation_records` / `delta_records` / `document_records` / `document_snapshots` / `writing_stats_daily` / `annotation_records`） |
| `docs/db/20-db-practice.md` | 练习三表 |
| `docs/db/30-db-deduction.md` | 剧情推演三表 |
| `docs/db/40-db-files.md` | 文件型契约：存储布局、`outline.json`、`project.json`、`AGENTS.md`、`prompts.json`、`sessions/`、`.backups/` |
| `docs/ui/DESIGN.md` | 视觉与布局唯一契约入口：色 / 字号 / 圆角 / 间距 token、front matter、antd 映射表与文档地图 |
| `docs/ui/DESIGN-layout-components.md` | Layout / Elevation & Depth / Shapes / Components / antd 组件 token 覆盖 |
| `docs/ui/DESIGN-pages.md` | 页面与区域契约：设置 / 调试 / 备份与云端 / 根首页 / 书架 / 概览 / 回收站 / 练习 / 统计 / HUD / 分析 / 体检 |
| `docs/ui/DESIGN-rules.md` | Do's and Don'ts / Rejected / Known Gaps / Iteration Guide |

## 调研（`docs/research/`）

| 文件 | 内容 |
| :--- | :--- |
| `10-novel-analysis.md` | 小说分析的决策依据：中文分词选型、词云实现、关键词算法与停用词 provenance、竞品指标取舍 |
| `11-inline-completion.md` | 行内补全的实测：并发可行性（已验证）、两臂离线评测的指标表与结论 |
| `12-writing-companion.md` | 写作陪伴与诊断的竞品调研：Story Bible / Review / 可见性 / 中文校对，候选清单与不采纳理由 |
| `13-overview-page.md` | 项目概览页竞品参考与书级故事字段（premise / logline / concept）的语义层级与采纳理由 |
| `20-ui-scale.md` | UI 规模与包体积：测量口径（主线程任务时长 / 最长单次长任务）、千章书基线、虚拟滚动的依赖结论 |

## 状态与演进

- `CHANGELOG.md`（仓库根）：逐版本事实，发布正文来源。
- `docs/design/tasks.md`：当前任务卡（完成后清空，历史只留在 `CHANGELOG.md`）。
- `docs/docs-map.md`（本文件）：索引与阅读顺序。
