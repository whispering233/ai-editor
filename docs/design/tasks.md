# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 客户端请求/响应类型改为从 shared schema 派生
- **目标**：`client/src/lib/api.ts` 里手抄的 `*Body` / `*Res` interface 改为从 `shared/types/api.ts` 已有 zod schema 派生（`z.input<>` / `z.infer<>`），手抄块净减 ≥200 行，且 client 运行时行为零变化
- **改动范围**：`packages/client/src/lib/api.ts`、`packages/shared/src/types/api.ts`（只补导出别名，不改 schema 结构与校验语义）；不改 `apiFetch` 信封解包、不碰 SSE
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck` 全绿
  2. `pnpm -r test` 全绿（`client/src/lib/api.test.ts` 1741 行原样通过，断言不改）
  3. `git diff --numstat` 本卡净减 ≥200
  4. 汇报附「interface → schema」逐条映射表；无对应 schema 的（如 `ChapterSnapshotSummary`、`ExportDownloadRes`、`SettingsLlmConfig`）逐条列出并保留手写
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §9「逐池重测」与 §5「已被实测划出菜单的项」

### T02 删除本机副本改共享单源
- **目标**：四处重复实现收敛成 shared/client 单源——`cloneJsonRecord`、`isMember`、`stringTagsOf` 新增到既有 utils，`pad2` 从 `format.ts` 导出；`asRecord` 两份本地副本删除；`messageOf` 6 份收敛；净减 ≥70 行
- **改动范围**：`packages/shared/src/utils/{object,compare,format}.ts`、`packages/client/src/{lib,stores,components,pages}` 中的调用点、`packages/server/src/local-date.ts`、`packages/db/src/queries/entity.ts`（仅 tags 过滤）；**不含 `components/entity/setting-rail.tsx` 与 `pages/HookPanel.tsx`**（归 T03，避免与本卡并行冲突）
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm -r test` 全绿；`pnpm lint` 绿
  2. `git diff --numstat` 本卡净减 ≥70
  3. `asRecord` 两份副本合并前，列出 `stores/chat.ts:247` 与 `lib/deduction-generation.ts:32` 的输入形状，证明调用点不会收到数组（shared `isRecord` 排除数组，本地副本不排除——这是行为差异不是纯重构）
  4. `messageOf` 只收 6 份 `(err, fallback)`；`lib/reference-source.ts` 与 `server/routes/settings.ts` 的单参版本保留
  5. `pad2` 的 8 处消费方全部改为 import，本地 `pad` 闭包删除
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §9「两个合并前必须复核的行为差异」

### T03 详情页与工作台抽逻辑 hook
- **目标**：把逐字节同构的页面逻辑抽成窄 hook（**不抽 markup 组件**），并顺手收敛交集文件里的本地副本，净减 ≥400 行
- **改动范围**：新增 `packages/client/src/hooks/{use-practice-draft-page,use-entity-detail-load,use-tree-inline-edit,use-inline-rename,use-reloadable-list,use-relation-metadata-form}.ts` 与 `packages/client/src/lib/{entity-delete,tree-drag}.ts`；改动 `pages/{EntityDetail,FreeDetail,PracticeDetail,TimelineDetail,ReferenceDetail,ReferenceList,Timeline,HookPanel,Trash,StyleNotes}.tsx`、`components/{character,entity,timeline,settings,outline-canvas}/**`
- **依赖**：无（与 T02 无交集，可并行）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm -r test` 全绿
  2. `git diff --numstat` 本卡净减 ≥400
  3. 先只做 Free/Practice 一对（相似度 0.96–0.99）并记录实测净减，再按同一比例外推到其余页；外推后若单页净减 <40 则停止该页
  4. 涉及 UI 的改动整页重载后在浏览器核一次（含离开守卫、保存态文案、删除确认真实生效）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §5「一个宽 `useDetailRecord` 覆盖全部详情页」否决项 —— 只抽同构的窄 hook，差异大的页面继续各写各的

### T04 测试冗余零风险清理
- **目标**：删冗余断言与重写样板而不减少任何行为分支覆盖，净减 ≥150 行
- **改动范围**：`packages/client/src/lib/api.test.ts`、`packages/client/src/lib/relation-types.test.ts`、`packages/shared/src/constants/constants.test.ts`、`packages/server/src/routes/{project,backup,deduction,deduction-drafts,practice}.test.ts`、`packages/server/src/cloud/webdav.integration.test.ts`
- **依赖**：无
- **验收**：
  1. `pnpm -r test` 全绿
  2. `git diff --numstat` 本卡净减 ≥150
  3. 改前改后 `expect(` 出现次数对比，条数不得减少（只允许合表与抽助手）
  4. 五处 `HOST_HEADERS` 统一为 `test-support/http.ts` 的口径，两种旧写法（带 / 不带端口）都不再出现
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §9「测试重复」行

### T05 移动排序函数去重与测试合表
- **目标**：`moveEvent` 与 `moveTimepoint`（逐字节相同、只差 type 字面量）合并为一份私有实现，对应测试改表驱动，净减 ≥280 行
- **改动范围**：`packages/db/src/queries/entity.ts`、`packages/db/src/queries/entity.test.ts`、`packages/server/src/routes/deduction-drafts.test.ts`
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-db test` 与 `pnpm -r test` 全绿
  2. `git diff --numstat` 本卡净减 ≥280
  3. 四条分支逐条对应保留：顺序重排 / `order` 越界 clamp / `NULL` sort_order 沉底 / 不存在或已软删返回 `null`
  4. `moveEvent` 与 `moveTimepoint` 的公开签名、事务边界、`updated_at` 只更新被移动行 —— 三项行为逐条对照改前实现
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §9「测试重复」与「结构重复」两行

### T06 agent 包导出面收缩
- **目标**：删掉 `agent/src/index.ts` 里零消费的 21 个 `export` 与 56 个 `export type`，公开面只保留真实消费者用到的符号，净减 77 行
- **改动范围**：`packages/agent/src/index.ts` 单文件
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm -r test` 全绿
  2. `git diff --numstat` 本卡净减 = 77（删 77 行，无新增）
  3. `node_modules/.bin/knip --no-progress --include-entry-exports` 中 `packages/agent/src/index.ts` 的 unused exports / unused types 归零
  4. **保留** `shared/types/api.ts` 的 35 个零引用 `*ResSchema`（257 行）——它们是 `docs/api` 契约的唯一代码镜像，不在本卡范围
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §9「导出面里最容易被误删的一类」
