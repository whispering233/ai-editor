# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 源码注释悬空编号清理

- **目标**：`packages/*/src` 注释里的悬空阶段编号 / 卡号归零（实测生产 578 处 / 158 文件、测试 283 处 / 149 文件），`comment-ledger` 在源码侧可拦 `卡 N` / `S<n>.<m>` / `G<n>` / `F<n>` / `T<n>.<m>`
- **改动范围**：`packages/*/src/**/*.ts(x)` 的**注释文本**、`packages/client/src/comment-ledger.test.ts`；不改代码逻辑、不改 `docs/`、不动字符串与夹具
- **依赖**：无
- **验收**：
  1. 临时扫描脚本对 `packages/*/src` 的注释行返回 0 命中；放行清单只有三类——`packages/*/src/migrations/` 头的版本 / schema 时代代号、`卡 N` 后接 `px|行|个|高|宽|档`（UI 卡片尺寸）、`H4` / `H22` / `S3`
  2. `pnpm -r build && pnpm typecheck && pnpm -r test` 全绿；`comment-ledger` 自检覆盖上述三类放行与「删编号后不得留残句」
  3. `git diff` 的 `+` / `-` 侧去缩进后只允许 `//` `*` `/*` `*/` 开头或空行；删编号留下的半句必须整括号 / 整句重写
- **回滚**：`git revert <sha>`
- **参考**：`docs/research/21-code-metrics.md` §9.3、`AGENTS.md`「代码注释不写行号引用」

### T02 注释去重批次 1（45 个已审计块）

- **目标**：下表 45 个块按「红线 > ② > ③ > ① > ④」重写；`packages/*/src` 扣空行净减 **≥670 行**（预测 −841）；38 条 ② 在事实所属的契约文档可查
- **改动范围**：下表 45 个块所在的 **37 个文件**、`docs/api/*.md` / `docs/design/*.md` 的 `> 实现：…` 增补、`packages/client/src/comment-ledger.test.ts`（新增指针解析断言）；**不动测试用例体、不删任何 `expect`**
- **依赖**：T01（同批文件先清编号，避免二次改动）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 全绿
  2. `git diff --numstat` 扣空行：`packages/*/src` 净减 ≥670；45 块逐块落位——块内 ≤2 行、文件头 ≤5 行且带 1 行指针 `见 docs/xx.md §<小节标题>`
  3. oracle 逐块比对（不抽样）：38 条 ② 在目标文档命中；红线项（约束词 / 错误码 / 跨文件指针）零丢失；新增指针全部可解析
  4. ② 的搬运在同一 commit 内完成（先写 docs 段落、再删注释），`git diff --stat docs/` 新增行数 ≥ 38
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §9.1（判据与优先级）、§9.3（指针格式与例外）

**45 块清单**（`①/②/③/④` = 审计判定的条数，`†` = 该块 ③ 里含约束词；锚点行号为审计快照，删除前须按 `§9.1` 重新 grep 确认后按**章节名**留指针）：

| # | 文件:行号 | 块行数 | ①②③④ | ① 的 docs 锚点 |
| :-- | :--- | ----: | :--- | :--- |
| 1 | `packages/db/src/migrations/index.ts:1-43` | 43 | 4 / 2 / 3 / 1 | `design/10-data-model.md:88`、`db/00-db-index.md:13` |
| 2 | `packages/tools/src/executor/hook.ts:1-35` | 35 | 6 / 1 / 3† / 1 | `api/tool-calling.md:473`、`:459-466`、`:463`、`design/10-data-model.md:64` |
| 3 | `packages/tools/src/proposal/delta.ts:1-31` | 31 | 5 / 1 / 2 / 1 | `api/tool-calling.md:355` `:357`、`design/10-data-model.md:58`、`api/50-api-delta.md:13`、`:64` |
| 4 | `packages/db/src/migrations/003_timepoint.ts:1-30` | 30 | 2 / 1 / 4† / 0 | `api/30-api-entity.md:21`、`:25` |
| 5 | `packages/db/src/queries/compute-state.ts:1-29` | 29 | 5 / 1 / 2† / 1 | `design/10-data-model.md:52`、`:58`、`:75`、`:60` `:62`、`api/50-api-delta.md:133` |
| 6 | `packages/db/src/queries/entity.ts:1-29` | 29 | 2 / 1 / 3† / 3 | `design/10-data-model.md:75`、`db/10-db-novel.md` |
| 7 | `packages/client/src/stores/chat.ts:1-28` | 28 | 3 / 2 / 0 / 1 | `api/80-api-chat.md:114-126`、`ui/DESIGN.md:836`、`:856` |
| 8 | `packages/client/src/components/entity/setting-rail.tsx:1-27` | 27 | 7 / 1 / 2 / 1 | `ui/DESIGN.md:769`、`:772`、`:671`、`design/config.md:18` |
| 9 | `packages/client/src/pages/FreeDetail.tsx:1-27` | 27 | 6 / 1 / 1 / 1 | `api/120-api-practice.md:167`,`:212`、`:83-85`、`design/60-practice.md` §4/§6、`ui/DESIGN.md` |
| 10 | `packages/db/src/queries/migration.ts:293-319` | 27 | 4 / 0 / 2 / 1 | `design/10-data-model.md:88-90`、`:92` |
| 11 | `packages/tools/src/proposal/types.ts:1-27` | 27 | 5 / 1 / 1 / 1 | `api/tool-calling.md:345`、`:357`、`design/30-agent-loop.md` §2 |
| 12 | `packages/db/src/queries/compute-state.ts:150-175` | 26 | 5 / 0 / 2 / 1 | `design/10-data-model.md:58`、`api/50-api-delta.md` |
| 13 | `packages/client/src/components/blocknote/command-help.tsx:1-25` | 25 | 4 / 1 / 2 / 1 | `ui/DESIGN.md:606`、`:265` |
| 14 | `packages/client/src/components/blocknote/editor-toolbar.tsx:1-25` | 25 | 5 / 1 / 1 / 1 | `ui/DESIGN.md:597`、`:402` `:413` |
| 15 | `packages/db/src/queries/delta.ts:1-25` | 25 | 2 / 1 / 3† / 3 | `design/10-data-model.md:75`、`db/10-db-novel.md:109` |
| 16 | `packages/client/src/components/manuscript/chapter-editor.tsx:1-24` | 24 | 6 / 2 / 1 / 1 | `api/110-api-manuscript.md:25` `:47`、`:72`、`:105`、`:113`、`ui/DESIGN.md:597` |
| 17 | `packages/client/src/components/settings/auto-backup-panel.tsx:1-24` | 24 | 6 / 1 / 1 / 1 | `api/10-api-project.md:208`、`:227`、`api/20-api-backup.md:17`,`:112`,`:146` |
| 18 | `packages/client/src/pages/Timeline.tsx:1-24` | 24 | 5 / 1 / 1 / 2 | `api/30-api-entity.md:21` `:23` `:25`、`api/tool-calling.md:411-416` |
| 19 | `packages/server/src/backup.ts:241-264` | 24 | 4 / 1 / 2 / 1 | `api/20-api-backup.md:112`、`:17`、`:84`-`112` |
| 20 | `packages/db/src/queries/deduction.ts:1-23` | 23 | 6 / 1 / 1† / 1 | `db/30-db-deduction.md:53`、`:9`、`db/00-db-index.md:39` |
| 21 | `packages/server/src/backup.ts:1-23` | 23 | 6 / 2 / 1 / 0 | `design/10-data-model.md:137` `:140`、`api/20-api-backup.md:17`、`db/40-db-files.md:108` |
| 22 | `packages/server/src/backup.ts:943-964` | 22 | 5 / 1 / 0 / 1 | `api/20-api-backup.md`、`api/10-api-project.md:555`、`design/40-cloud-sync.md` §4 |
| 23 | `packages/tools/src/query/practice.ts:1-22` | 22 | 5 / 1 / 1 / 0 | `api/tool-calling.md:122` `:145`、`:141`、`:157`、`design/20-context.md` 截断显式告知 |
| 24 | `packages/server/src/backup.ts:445-465` | 21 | 4 / 1 / 1 / 0 | `api/20-api-backup.md:17`、`api/10-api-project.md:555` |
| 25 | `packages/server/src/json-body.ts:1-21` | 21 | 2 / 0 / 3† / 1 | `api/api-public.md:10`、`api/30-api-entity.md:213` |
| 26 | `packages/server/src/consistency.ts:1-20` | 20 | 3 / 0 / 2 / 1 | `design/30-agent-loop.md:55`、`:34` |
| 27 | `packages/server/src/cloud/auto-push.ts:1-20` | 20 | 4 / 1 / 1 / 0 | `design/40-cloud-sync.md:323`、`:190`-`:206`、`:208` |
| 28 | `packages/server/src/backup.ts:749-767` | 19 | 3 / 0 / 2 / 1 | `design/10-data-model.md`、`design/40-cloud-sync.md` §4、`api/20-api-backup.md:17` |
| 29 | `packages/tools/src/analysis/hook.ts:1-19` | 19 | 3 / 1 / 2 / 1 | `api/tool-calling.md:300`、`:313`、`:286`、`design/10-data-model.md` §4 |
| 30 | `packages/tools/src/executor/index.ts:1-19` | 19 | 3 / 1 / 1 / 1 | `api/tool-calling.md:446`、`:395`、`:499` |
| 31 | `packages/tools/src/proposal/reorder-timepoints.ts:1-19` | 19 | 5 / 0 / 1 / 1 | `api/tool-calling.md:411-416`、`:12`、`api/30-api-entity.md:25` |
| 32 | `packages/shared/src/utils/backup.ts:1-18` | 18 | 5 / 1 / 1 / 0 | `api/20-api-backup.md:17` |
| 33 | `packages/tools/src/proposal/outline.ts:1-17` | 17 | 4 / 1 / 1 / 1 | `design/10-data-model.md:25`、`api/tool-calling.md:387`、`:395` |
| 34 | `packages/shared/src/utils/backup.ts:70-85` | 16 | 3 / 1 / 1 / 1 | `api/20-api-backup.md:17` |
| 35 | `packages/shared/src/utils/backup.ts:114-128` | 15 | 3 / 1 / 1 / 0 | `api/20-api-backup.md:17` |
| 36 | `packages/desktop/src/main.ts:265-277` | 13 | 4 / 0 / 1 / 0 | `design/50-desktop.md:82`、`:94` |
| 37 | `packages/desktop/src/config.ts:62-73` | 12 | 3 / 0 / 1 / 0 | `design/50-desktop.md:48-54` |
| 38 | `packages/shared/src/utils/release-notes.ts:1-12` | 12 | 1 / 2 / 1 / 0 | `design/50-desktop.md:114`（构建期内联、唯一解析点、版本号唯一来源 `app.getVersion`、不注入版本）、`design/build.md:102` |
| 39 | `packages/desktop/src/main.ts:151-161` | 11 | 2 / 1 / 1 / 0 | `design/50-desktop.md:134`（`getNormalBounds` / 只在 `isNormal` 更新）、`:150` |
| 40 | `packages/desktop/src/window-state.ts:107-117` | 11 | 3 / 0 / 1 / 0 | `design/50-desktop.md:136` |
| 41 | `packages/shared/src/types/api.ts:433-443` | 11 | 4 / 0 / 0 / 0 | `api/10-api-project.md:322`-`:342` |
| 42 | `packages/shared/src/utils/ability-panel.ts:31-41` | 11 | 3 / 1 / 1† / 0 | `db/10-db-novel.md:44`、`design/10-data-model.md:201` |
| 43 | `packages/agent/src/index.ts:1-5` | 5 | 1 / 0 / 0 / 0 | `design/architecture.md:14`、`:54` |
| 44 | `packages/agent/src/runtime/context-estimate.ts:1-5` | 5 | 2 / 0 / 0 / 0 | `design/20-context.md:92`、`api/80-api-chat.md:161` |
| 45 | `packages/agent/src/runtime/context-report.ts:1-5` | 5 | 1 / 1 / 0 / 0 | `design/20-context.md` §2.2、`api/160-api-context.md:6` |
