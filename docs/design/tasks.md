# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

批次：**段落批注 + 同批契约收口**（设计契约已提交，见各卡「参考」）。

依赖与并行（`改动范围` 有交集必须串行；下表同 wave 内可并行）：

| wave | 可并行 | 说明 |
| :--- | :--- | :--- |
| 1 | T01、T10、T11 | 互不重叠（db / client hooks / client 组件+css） |
| 2 | T02、T08 | `api.ts`（批注段）vs 服务端 chat（历史占用） |
| 3 | T03、T07 | tools+常量 vs `api.ts`（project 段）+ `routes/project.ts` |
| 4 | T04 | `api.ts`（context 段）+ `chat.ts`，须等 T02 与 T08 |
| 5 | T09 | `routes/project.ts` + `api.ts`（export 段），须等 T07 |
| 6 | T05 | client 批注面，须等 T02 与 T04，且等 T10 / T11 收尾（同目录） |
| 7 | T06 | 生命周期收尾 |
| 8 | T12 | 批次收尾 |

### T01 批注表与查询层

- **目标**：`annotation_records` 落库可用——`SCHEMA_VERSION` 抬到 17，按章列 / 建 / 改状态 / 删四条查询就位且坏数据不打挂
- **改动范围**：`packages/db/src/tables.ts`、`schema.ts`、`migrations/`（新增 017 并登记）、`queries/annotation.ts`、`packages/shared/src/constants/annotation.ts`（新建：状态枚举 + 上限常量，单一出处）；不改其它包
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-db test` 全绿，新增用例覆盖：迁移 16→17 幂等、`CREATE_TABLES_SQL` 与 017 DDL 去注释后逐字相等
  2. 查询用例覆盖排序（`open` 优先 → 其余按 `updated_at` 降序 → 同档 `id` 码元升序）与「章软删 ⇒ 列表为空」
- **回滚**：`git revert <sha>`；纯 DDL 无数据搬移，手工回退 `user_version` 到 16 即无残留（表留着不报错）
- **参考**：`docs/db/10-db-novel.md`「`annotation_records` 段落批注表」、`docs/design/95-annotations.md` §2

### T02 批注端点

- **目标**：`GET /annotation?chapter_id` / `PATCH /annotation/:id` / `DELETE /annotation/:id` 按契约可用，小说工作区外一律 400
- **改动范围**：`packages/server/src/routes/annotation.ts`（新）、`mounts.ts`、`packages/shared/src/types/api.ts`（仅 annotation 段）；不改前端
- **依赖**：T01
- **验收**：
  1. 新增 `routes/annotation.test.ts` 全绿，覆盖三端点的 200 / 400（缺 `chapter_id`、非章）/ 404（`ANNOTATION_NOT_FOUND`）/ 409（无项目）/ 章软删（GET 空列表、PATCH/DELETE 404）
  2. `kind-guard.test.ts` 通过（`/annotation` 已登记进 `ROUTE_MOUNTS` 并从同一张表派生探针）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/api/190-api-annotations.md`、`docs/api/error-code.md`（`ANNOTATION_NOT_FOUND`）

### T03 `submit_annotations` 工具

- **目标**：AI 能一次提交 ≤ N 条批注；编造原句 / 跨段引用 / 超上限一律抛错且不写半批，重复原句静默跳过
- **改动范围**：`packages/tools/src/**`、`packages/shared/src/constants/tool.ts`（新增 `ANNOTATION_TOOLS` 与 `TOOL_DETAILS_TO_CLIENT` 一条）；`constants/annotation.ts` 由 T01 建，本卡只消费；不改路由
- **依赖**：T01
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
- **依赖**：T02、T04，且 T10 / T11 已合入（同目录串行）
- **验收**：
  1. 锚点纯函数真值表：精确命中 / 空白归一后命中 / 两段文本都不匹配 ⇒ orphan 三类各有断言
  2. 抽屉用例：无批注时仍可点「审这一章」、生成中按钮禁用；orphan 行落在末尾并标「位置已失效」
  3. 浏览器核对一次（由 `ui-verifier` 执行，截图 ≤3 张）：点高亮开浮层、点行滚动定位、三种状态切换后徽标计数变化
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

### T10 五栏 hook 收敛

- **目标**：五个 rail hook 的存储 / 解析 / 拖拽 / 收起逻辑收成一处，行为与持久化格式不变
- **改动范围**：`packages/client/src/hooks/**`（`use-persisted-rail.ts` 新 + 五个 hook 改调用）；不改页面与 localStorage key
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿，`*rail*.test.ts` 与 `use-panels.test.ts` 零改动通过
  2. 五个 key 名与默认值 / 上下限字面量在源码中各仍只出现一次（源码扫描断言）
- **回滚**：`git revert <sha>`；纯重构无数据迁移
- **参考**：`docs/ui/DESIGN.md`「`writing-page`」的「宽度与收起」一栏、`BACKLOG` 已清条目（本批排期）

### T11 一致性四件套

- **目标**：链接是蓝的、行是单击进的、列表失败统一成一种错误条、空态只剩一种形态
- **改动范围**：`packages/client/src/**`（9 处链接 / 4 处双击 / 8 处 `Alert` / 2 处空态）、`index.css`（`--color-link`）、`design-discipline.test.ts`（两条守卫）
- **依赖**：无
- **验收**：
  1. 新增守卫探针：往任一正文链接写回 `text-primary hover:underline` ⇒ `link-shell` 红；在 `ChatPanel.tsx` 之外写 `Alert type="error"` ⇒ `alert-error-shell` 红
  2. `pnpm --filter @whispering233/ai-editor-client test` 全绿；浏览器核对链接字色与四处单击进入（截图 ≤3 张）
- **回滚**：`git revert <sha>`；无迁移
- **参考**：`docs/ui/DESIGN.md` §Colors「Link」、`error-banner`、`data-row`、`empty-state`

### T12 批次收尾

- **目标**：批次交付可发布——CHANGELOG 的 Highlights 面向用户、文档与实现一致、无残留任务卡
- **改动范围**：`CHANGELOG.md`、`docs/**`（仅一致性修正）、`docs/design/tasks.md`
- **依赖**：T01–T11
- **验收**：
  1. `pnpm typecheck` / `pnpm lint` / `pnpm -r test` 全绿
  2. `CHANGELOG.md` 的 `## [Unreleased]` 内含 `### Highlights`（2–5 条、纯文本、无强调语法）；`docs/` 中不再有「未排期」与本批实现矛盾的表述
- **回滚**：`git revert <sha>`
- **参考**：`docs/design/build.md` 发布链路、`AGENTS.md`「协作流程」
