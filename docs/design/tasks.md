# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

批次：**段落批注 + 同批契约收口**（设计契约已提交，见各卡「参考」）。

依赖与并行（`改动范围` 有交集必须串行；下表同 wave 内可并行）：

| wave | 可并行 | 说明 |
| :--- | :--- | :--- |
| 1 | T03、T07、T08 | tools+常量 / `api.ts`（project 段）+ `routes/project.ts` / agent 用量 |
| 2 | T04 | `api.ts`（context 段）+ `chat.ts` |
| 3 | T09 | `routes/project.ts` + `api.ts`（export 段），须等 T07 |
| 4 | T05 | client 批注面，须等 T04（端点 T02 已合入） |
| 5 | T06 | 生命周期收尾 |
| 6 | T12 | 批次收尾 |

已合入并清卡：T01（批注表与查询层）、T02（批注端点）、T10（五栏 hook 收敛）、T11（一致性四件套）。

T04 的依赖含 T08（同一响应字段的相邻改动），T03 → T04 → T05 → T06 → T12 是主线。

### T03 `submit_annotations` 工具

- **目标**：AI 能一次提交 ≤ N 条批注；编造原句 / 跨段引用 / 超上限一律抛错且不写半批，重复原句静默跳过
- **改动范围**：`packages/tools/src/**`、`packages/shared/src/constants/tool.ts`（新增 `ANNOTATION_TOOLS` / `annotation` 家族 / `TOOL_DETAILS_TO_CLIENT` 一条 + 总数注释 63→64）、`packages/agent/src/runtime/tools.ts`（门控一行 + 注释：`annotationExclusive` 只在 `ToolContext.annotationReview` 注入时装配）；`constants/annotation.ts` 由 T01 建，本卡只消费；不改路由
- **依赖**：无
- **验收**：
  1. 工具单测覆盖四条校验（非子串 / 含空行跨段 / 超上限 / 空字段）各自抛错且库内零新增；重复 `quote` 返回 `skipped` 且不报错
  2. `shared/constants` 的分组断言更新为 64，且工具 `description` 里的上限与常量插值同值（有断言）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/api/tool-calling.md`「段落批注（自动，2026-12）」、`docs/design/95-annotations.md` §3.3–§3.4

### T04 审稿上下文与工具门控

- **目标**：带 `context.annotation_review` 的那一轮才注册批注工具并注入审稿段；追问轮与非法组合各有确定行为
- **改动范围**：`packages/shared/src/types/api.ts`（仅 chat `context` 段）、`packages/server/src/chat-context.ts`、`routes/chat.ts`、`packages/agent/src/runtime/resources.ts`；不改前端
- **依赖**：T03（工具存在）、T02 与 T08（同文件 `api.ts` / `chat.ts` 的串行约束）
- **验收**：
  1. 门控用例：带 context 的请求工具面含 `submit_annotations`，同一会话追问轮不含
  2. 互斥用例：`annotation_review` × `branch_from` / `branch` / `completion` / `deduction` 各自 400 `VALIDATION_ERROR`；注入段含章号、章名与「只锚定你确实读到的原句」
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/api/80-api-chat.md`「POST /api/v1/chat」、`docs/design/95-annotations.md` §3.2

### T05 写作页批注面

- **目标**：写作页能从页头进批注抽屉、点「审这一章」拿回意见、正文出现可点的高亮，失效锚点不静默消失
- **改动范围**：`packages/client/src/**`（`lib/annotation-anchor.ts` 新、`components/manuscript/annotation-*` 新、`pages/Writing.tsx`、相关 store / api）；不改服务端
- **依赖**：T02、T04，且 T11 已合入（同目录串行）
- **验收**：
  1. 锚点纯函数真值表：精确命中 / 空白归一后命中 / 两段文本都不匹配 ⇒ orphan 三类各有断言
  2. 抽屉用例：无批注时仍可点「审这一章」、生成中按钮禁用；orphan 行落在末尾并标「位置已失效」
  3. 浏览器核对一次（由 `ui-verifier` 执行，截图 ≤3 张）：点高亮 ⇒ 抽屉打开并**选中该行**（正文滚动定位 + 闪底）、点行同路径、三种状态切换后徽标计数变化
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/95-annotations.md` §4–§5、`docs/ui/DESIGN.md`「`writing-page`」的「页头「批注」图标按钮 + 批注抽屉」一栏

### T06 批注生命周期收尾

- **目标**：删章 / 清回收站 / 恢复历史版本三种情况下批注的行为与契约一致，不留孤儿行
- **改动范围**：`packages/db/src/queries/trash.ts`、`packages/server/src/routes/annotation.ts`、对应测试
- **依赖**：T05
- **验收**：
  1. 用例：章 purge 后 `annotation_records` 零残留；章软删后列表为空、还原后原样可见
  2. `pnpm -r test` 全绿（含既有回收站用例）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/95-annotations.md` §6、`docs/db/10-db-novel.md`「无软删：生命周期跟随章」

### T07 项目级故事前提

- **目标**：作者能在项目概览页写一段「这本书讲什么」，它稳定进入系统提示且可回显、可清空
- **改动范围**：`packages/shared/src/types/project.ts` 与 `types/api.ts`（project 段）、`packages/server/src/routes/project.ts`（仅 config 读写）、system prompt 装配（premise 段）、`packages/client/src/pages/Dashboard.tsx`；不改导出
- **依赖**：无（`api.ts` 与 T02 / T04 / T09 串行）
- **验收**：
  1. 用例：GET/PUT 往返（写入 / 清空 / 越界 400 / 练习工作区 400 `KIND_MISMATCH`）；旧 `project.json` 缺键读为 `""`
  2. 装配用例：前提非空时 system prompt 含该段且位于内核提示词之后；同一前提两次装配逐字节相同（前缀稳定性）
- **回滚**：`git revert <sha>`；`premise` 是可选键，旧版本读新文件忽略之
- **参考**：`docs/design/10-data-model.md` §17、`docs/api/10-api-project.md`「GET/PUT /project/config」

### T08 历史会话占用估算

- **目标**：打开历史会话能看到占用（标注为估算），与实时实测值不混用
- **改动范围**：`packages/agent/src/runtime/`（用量计算）、`packages/server/src/routes/chat.ts`（历史响应）、`packages/client/src/components/chat/`（状态栏渲染）
- **依赖**：无（与 T02 并行，`api.ts` 不参与）
- **验收**：
  1. 用例：历史响应 `contextUsage.estimated === true` 且 `tokens > 0`；实时帧无 `estimated` 键；无模型时该键整体省略
  2. 渲染用例：`estimated` 时数字带 `~` 前缀，缺值时仍走 `? · 窗口`
- **回滚**：`git revert <sha>`；无迁移
- **参考**：`docs/design/20-context.md` §2.1、`docs/api/80-api-chat.md`「会话用量字段」

### T09 导出章区间

- **目标**：md / TXT / EPUB / DOCX 四条正文出口可按章区间导出，编号仍是全书编号
- **改动范围**：`packages/shared/src/**`（query schema + 区间过滤纯函数）、`packages/server/src/routes/project.ts`（仅四个 export 端点）、`packages/client/src/components/shelf/export-book-dialog.tsx`；不改项目包导出
- **依赖**：T07（同文件串行）
- **验收**：
  1. 端点用例：区间导出条目数 = 区间内可见章数；编号为全书章号；部分包含的卷仍出卷标题；区间内无章的卷不出现；越界 / 倒序 / 空区间 400
  2. 纯函数真值表单测覆盖「只给 from」「只给 to」「都不给 = 全书」
- **回滚**：`git revert <sha>`；无迁移
- **参考**：`docs/api/10-api-project.md`「章区间范围」节、`docs/design/00-master-design.md` 导出出口段

### T12 批次收尾

- **目标**：批次交付可发布——CHANGELOG 的 Highlights 面向用户、文档与实现一致、无残留任务卡
- **改动范围**：`CHANGELOG.md`、`docs/**`（仅一致性修正）、`docs/design/tasks.md`
- **依赖**：T02–T11
- **验收**：
  1. `pnpm typecheck` / `pnpm lint` / `pnpm -r test` 全绿
  2. `CHANGELOG.md` 的 `## [Unreleased]` 内含 `### Highlights`（2–5 条、纯文本、无强调语法）；`docs/` 中不再有「未排期」与本批实现矛盾的表述
- **回滚**：`git revert <sha>`
- **参考**：`docs/design/build.md` 发布链路、`AGENTS.md`「协作流程」
