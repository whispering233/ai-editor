# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T04 db 注释去重（117 块）

- **目标**：`packages/db/src` 的 117 个 ≥5 行生产注释块（1,055 行）按「红线 > ② > ③ > ① > ④」重写；该包扣空行净减 **≥550 行**（两份审计预测 678–708）；② 的事实搬进契约文档后源码留指针
- **改动范围**：下表块所在的 `packages/db/src/**` 生产文件 + `docs/db/*.md` / `docs/design/10-data-model.md` / `docs/api/20-api-backup.md` 的 `> 实现：…` 增补；**不改 `*.test.ts`、不改代码逻辑、不删 `expect`**
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 全 0；`pnpm --filter @whispering233/ai-editor-db test` 全绿
  2. `git diff --numstat` 扣空行：`packages/db/src` 净减 ≥550；块逐块落位（块内 ≤2 行、文件头 ≤5 行且带 1 行指针），并给出「文件 → 改前 → 改后」表
  3. ② 搬运与删除同 commit；新增指针先验后删、不带行号
  4. 红线零丢失：被删行含「不得 / 必须 / 唯一 / 单源 / 禁止」的逐条对照（新行仍含 / 搬进 docs 的哪一行）
  5. 只动注释：剥掉注释后代码与 `HEAD~1` 逐字相同
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §9.1 / §9.2 / §9.3
- **注意**：`migrations/**` 里的 schema 时代代号（`G2` / `F1-F9` / `J1` / `K2` / `v1…v18`）按 §9.3 **provenance 例外不删**；同块里的其它事实照判。

| 文件:行号 | 块行数 | 类（审计参考） |
| :--- | ---: | :--- |
| queries/annotation.ts:1-11 | 11 | ①③†④ |
| queries/backup-stats.ts:1-13 | 13 | ①④ |
| queries/compute-state.ts:20-33 | 14 | ①③ |
| queries/compute-state.ts:74-81 | 8 | ①③ |
| queries/deduction.ts:113-118 | 6 | ①③† |
| queries/deduction.ts:144-148 | 5 | ③④ |
| queries/deduction.ts:163-168 | 6 | ①③ |
| queries/deduction.ts:190-196 | 7 | ②③ |
| queries/deduction.ts:236-241 | 6 | ② |
| queries/deduction.ts:246-250 | 5 | ② |
| queries/deduction.ts:279-284 | 6 | ①③† |
| queries/deduction.ts:314-324 | 11 | ①③† |
| queries/deduction.ts:348-352 | 5 | ② |
| queries/deduction.ts:357-364 | 8 | ①③† |
| queries/delta.ts:51-62 | 12 | ①②③④ |
| queries/delta.ts:104-117 | 14 | ①③ |
| queries/delta.ts:156-164 | 9 | ② |
| queries/delta.ts:176-182 | 7 | ① |
| queries/delta.ts:202-215 | 14 | ③②① |
| queries/delta.ts:238-245 | 8 | ① |
| queries/delta.ts:275-285 | 11 | ①③ |
| queries/document-snapshots.ts:1-10 | 10 | ①④ |
| queries/document-snapshots.ts:81-88 | 8 | ①③† |
| queries/document-snapshots.ts:189-197 | 9 | ①③ |
| queries/document.ts:1-5 | 5 | ①③† |
| queries/document.ts:60-69 | 10 | ①③ |
| queries/document.ts:100-107 | 8 | ①③ |
| queries/document.ts:128-134 | 7 | ③② |
| queries/document.ts:149-154 | 6 | ③② |
| queries/entity-endpoints.ts:1-5 | 5 | ② |
| queries/entity-endpoints.ts:18-22 | 5 | ③④ |
| queries/entity.ts:352-360 | 9 | ①③ |
| queries/entity.ts:407-417 | 11 | ①③ |
| queries/entity.ts:475-479 | 5 | ④ |
| queries/entity.ts:513-520 | 8 | ④③ |
| queries/entity.ts:548-560 | 13 | ①③ |
| queries/entity.ts:606-618 | 13 | ①③ |
| queries/entity.ts:648-662 | 15 | ①③ |
| queries/entity.ts:778-784 | 7 | ③① |
| queries/entity.ts:819-829 | 11 | ③① |
| queries/entity.ts:858-867 | 10 | ①③ |
| queries/field-path.ts:1-6 | 6 | ① |
| queries/json-columns.ts:1-13 | 13 | ①③† |
| queries/migration.ts:1-20 | 20 | ① |
| queries/migration.ts:74-80 | 7 | ③④ |
| queries/migration.ts:113-124 | 12 | ①③ |
| queries/migration.ts:137-154 | 18 | ①④ |
| queries/migration.ts:205-211 | 7 | ③ |
| queries/migration.ts:225-241 | 17 | ①③②④ |
| queries/migration.ts:326-335 | 10 | ③② |
| queries/migration.ts:342-350 | 9 | ③ |
| queries/outline-metadata.ts:20-27 | 8 | ①③ |
| queries/outline-ops.ts:1-5 | 5 | ①②④ |
| queries/outline-ops.ts:53-62 | 10 | ① |
| queries/outline-ops.ts:151-159 | 9 | ①③ |
| queries/outline-ops.ts:224-232 | 9 | ① |
| queries/outline-ops.ts:259-267 | 9 | ①③ |
| queries/outline-ops.ts:399-404 | 6 | ① |
| queries/practice.ts:1-22 | 22 | ①③† |
| queries/practice.ts:149-154 | 6 | ①④ |
| queries/practice.ts:186-197 | 12 | ③④ |
| queries/practice.ts:212-217 | 6 | ①③† |
| queries/practice.ts:228-233 | 6 | ①③† |
| queries/practice.ts:295-300 | 6 | ①④ |
| queries/practice.ts:332-336 | 5 | ① |
| queries/practice.ts:347-353 | 7 | ①③† |
| queries/practice.ts:368-372 | 5 | ①③† |
| queries/relation.ts:1-22 | 22 | ①④ |
| queries/relation.ts:132-141 | 10 | ①③ |
| queries/relation.ts:295-308 | 14 | ①③† |
| queries/relation.ts:457-461 | 5 | ① |
| queries/relation.ts:466-473 | 8 | ①③ |
| queries/relation.ts:523-532 | 10 | ①③ |
| queries/trash.ts:1-23 | 23 | ④②① |
| queries/trash.ts:54-68 | 15 | ①③ |
| queries/trash.ts:100-110 | 11 | ①③ |
| queries/trash.ts:138-144 | 7 | ③④ |
| queries/trash.ts:162-170 | 9 | ③②① |
| queries/trash.ts:200-205 | 6 | ③④ |
| queries/writing-stats.ts:1-9 | 9 | ① |
| connection.ts:12-18 | 7 | 1 / 1 / 1† / 2 |
| index.ts:1-5 | 5 | 1 / 1 / 0 / 1 |
| query-db.ts:1-10 | 10 | 0 / 2 / 1† / 2 |
| schema.ts:1-5 | 5 | 2 / 0 / 0 / 1 |
| schema.ts:10-14 | 5 | 0 / 0 / 0 / 3 |
| tables.ts:1-13 | 13 | 4 / 2 / 0 / 1 |
| tables.ts:159-168 | 10 | 5 / 1 / 0 / 2 |
| migrations/legacy-sessions.ts:1-5 | 5 | 1 / 2 / 1† / 1 |
| storage/atomic.ts:1-5 | 5 | 2 / 0 / 0 / 2 |
| storage/atomic.ts:16-37 | 22 | 3 / 0 / 4† / 7 |
| storage/atomic.ts:91-99 | 9 | 2 / 0 / 0 / 3 |
| storage/outline.ts:22-37 | 16 | 1 / 2 / 2† / 3 |
| storage/outline.ts:93-100 | 8 | 2 / 0 / 1† / 2 |
| storage/outline.ts:115-123 | 9 | 1 / 2 / 0 / 3 |
| storage/project.ts:20-35 | 16 | 2 / 2 / 2† / 3 |
| storage/project.ts:70-79 | 10 | 2 / 0 / 1† / 3 |
| storage/project.ts:84-91 | 8 | 3 / 0 / 1† / 2 |
| storage/project.ts:96-102 | 7 | 2 / 0 / 0 / 2 |
| test-support/index.ts:1-7 | 7 | 4 / 0 / 0 / 0 |
| test-support/schema-shape.ts:1-5 | 5 | 2 / 0 / 0 / 1 |
| test-support/temp-db.ts:1-8 | 8 | 4 / 0 / 0 / 0 |
审计补记：`queries/` 80 块 / 760 行里 ① 密度最高的是 `migration.ts`（20 行单块，`docs/design/10-data-model.md` §7 已逐条覆盖）；`storage/*.ts` 的 JSDoc 若按「去 `@param` 后的散文」计，净减应下调约 30 行。**块清单以本表为参考、以「`packages/db/src` 里所有 ≥5 行生产注释块」为准**（Fixer 须自扫核对）。

### T05 tools / shared / desktop / agent 注释去重（135 块）

- **目标**：四个包的 135 个 ≥5 行生产注释块（1,014 行）按同一判据重写；四包合计扣空行净减 **≥470 行**（审计预测 600–665）
- **改动范围**：下表块所在的 `packages/{tools,shared,desktop,agent}/src/**` 生产文件 + `docs/api/tool-calling.md` / `docs/design/{20-context,30-agent-loop,50-desktop,80-text-analysis,85-diagnostics}.md` / `docs/ui/DESIGN.md` 的 `> 实现：…` 增补；**不改 `*.test.ts`、不改代码逻辑、不删 `expect`**
- **依赖**：无（与 T04 并行；两侧文档落点不重叠，合入前主会话做冲突预检）
- **验收**：同 T04 的 1–5（包名换成 `tools` / `shared` / `desktop` / `agent` 逐个 `pnpm --filter` 跑），净减门槛 470
- **回滚**：`git revert <sha>`
- **参考**：`docs/research/21-code-metrics.md` §9.1 / §9.2 / §9.3
- **注意**：`shared/src/constants/*` 的「数值单源」类注释若 docs 无等价表述，按 ③ 留 1 行（不要判 ①）；`desktop` 的落点主文档是 `docs/design/50-desktop.md`。

| 文件:行号 | 块行数 | 类（审计参考） |
| :--- | ---: | :--- |
| analysis/conflict.ts:1-7 | 7 | 3/0/2/2 |
| analysis/consistency.ts:104-112 | 9 | 7/0/2/0 |
| analysis/hook.ts:128-133 | 6 | 2/0/2/2 |
| analysis/hook.ts:409-424 | 16 | 8/2/4/2 |
| analysis/hook.ts:513-522 | 10 | 0/6/3/1 |
| analysis/orphan.ts:1-13 | 13 | 7/0/2/4 |
| analysis/orphan.ts:75-80 | 6 | 2/0/2/2 |
| analysis/orphan.ts:102-109 | 8 | 5/0/2/1 |
| analysis/orphan.ts:148-160 | 13 | 3/5/4/1 |
| analysis/path.ts:1-7 | 7 | 4/2/0/1 |
| analysis/path.ts:62-69 | 8 | 0/2/5/1 |
| analysis/suggest.ts:1-8 | 8 | 1/4/2/1 |
| analysis/utils.ts:67-73 | 7 | 3/0/3/1 |
| annotation/submit.ts:1-16 | 16 | 10/0/3/3 |
| context.ts:1-9 | 9 | 0/5/2/2 |
| deduction/submit-round.ts:1-15 | 15 | 9/2/2/2 |
| executor/delta.ts:1-15 | 15 | 4/6/2/3 |
| executor/entity.ts:1-14 | 14 | 6/3/2/3 |
| executor/hook.ts:71-77 | 7 | 3/0/1/3 |
| executor/outline.ts:1-5 | 5 | 3/1/0/1 |
| executor/reference.ts:1-15 | 15 | 7/2/4/2 |
| executor/relation.ts:1-13 | 13 | 6/4/2/1 |
| executor/reorder-timepoints.ts:1-5 | 5 | 2/2/1/0 |
| executor/types.ts:1-5 | 5 | 2/0/2/1 |
| index.ts:1-5 | 5 | 4/0/0/1 |
| proposal/entity.ts:1-5 | 5 | 4/1/0/0 |
| proposal/hook.ts:1-14 | 14 | 7/4/2/1 |
| proposal/reference.ts:1-5 | 5 | 4/1/0/0 |
| proposal/relation.ts:1-15 | 15 | 9/4/1/1 |
| proposal/reorder-timepoints.ts:26-33 | 8 | 6/0/1/1 |
| proposal/types.ts:22-27 | 6 | 5/0/1/0 |
| proposal/types.ts:130-139 | 10 | 5/3/2/0 |
| query/deduction.ts:1-12 | 12 | 9/1/1/1 |
| query/delta.ts:1-11 | 11 | 8/0/0/3 |
| query/entity.ts:1-11 | 11 | 8/0/0/3 |
| query/entity.ts:28-36 | 9 | 6/0/2/1 |
| query/fetch-content.ts:1-8 | 8 | 6/2/0/0 |
| query/manuscript.ts:1-13 | 13 | 10/0/2/1 |
| query/manuscript.ts:133-143 | 11 | 9/0/1/1 |
| query/outline.ts:1-13 | 13 | 11/0/0/2 |
| query/outline.ts:100-106 | 7 | 6/0/0/1 |
| query/outline.ts:128-134 | 7 | 5/0/2/0 |
| query/outline.ts:234-242 | 9 | 8/0/1/0 |
| query/reference.ts:1-5 | 5 | 4/0/0/1 |
| query/reference.ts:39-46 | 8 | 7/0/1/0 |
| query/relation.ts:1-10 | 10 | 7/0/0/3 |
| query/web-search.ts:1-8 | 8 | 7/1/0/0 |
| registry.ts:1-12 | 12 | 7/2/2/1 |
| schemas/annotation.ts:1-13 | 13 | 9/1/2/1 |
| schemas/deduction.ts:1-16 | 16 | 10/2/3/1 |
| schemas/delta.ts:1-5 | 5 | 0/3/2/0 |
| schemas/fetch.ts:1-5 | 5 | 4/0/0/1 |
| schemas/helpers.ts:1-5 | 5 | 0/4/1/0 |
| schemas/practice.ts:1-5 | 5 | 5/0/0/0 |
| schemas/proposal.ts:1-5 | 5 | 4/0/0/1 |
| schemas/proposal.ts:132-138 | 7 | 6/0/1/0 |
| schemas/web-search.ts:1-5 | 5 | 4/0/0/1 |
| test-support/index.ts:1-8 | 8 | 6/0/2/0 |
| agent/runtime/events.ts:1-5 | 5 | 4/0/1/0 |
| agent/runtime/message-projection.ts:1-5 | 5 | 4/0/0/1 |
| agent/runtime/model-selection.ts:1-5 | 5 | 5/0/0/0 |
| agent/runtime/proposals.ts:1-5 | 5 | 5/0/0/0 |
| agent/runtime/resources.ts:1-5 | 5 | 5/0/0/0 |
| agent/runtime/sessions.ts:1-5 | 5 | 4/1/0/0 |
| agent/runtime/system-prompt.ts:1-5 | 5 | 4/0/1/0 |
| agent/runtime/tool-result.ts:1-5 | 5 | 3/0/2/0 |
| agent/runtime/tools.ts:1-5 | 5 | 5/0/0/0 |
| agent/runtime/usage.ts:1-5 | 5 | 5/0/0/0 |
| shared/src/authors/types.ts:1-5 | 5 | ①+③ |
| shared/src/constants/analysis.ts:1-8 | 8 | ① |
| shared/src/constants/annotation.ts:1-5 | 5 | ① |
| shared/src/constants/deduction.ts:1-5 | 5 | ①+③ |
| shared/src/constants/delta.ts:6-10 | 5 | ① |
| shared/src/constants/inline-suggestion.ts:1-9 | 9 | ①+③ |
| shared/src/constants/inline-suggestion.ts:11-15 | 5 | ① |
| shared/src/constants/mentions.ts:1-5 | 5 | ① |
| shared/src/constants/ports.ts:1-5 | 5 | ① |
| shared/src/constants/practice.ts:1-5 | 5 | ① |
| shared/src/constants/project.ts:1-5 | 5 | ①+③ |
| shared/src/constants/prompt.ts:1-5 | 5 | ① |
| shared/src/constants/prompt.ts:23-31 | 9 | ① |
| shared/src/constants/search.ts:1-5 | 5 | ① |
| shared/src/constants/snapshot.ts:1-5 | 5 | ① |
| shared/src/constants/workspace.ts:1-5 | 5 | ① |
| shared/src/index.ts:1-5 | 5 | **②** |
| shared/src/test-support/index.ts:1-6 | 6 | ① |
| shared/src/types/ability-panel.ts:1-7 | 7 | ① |
| shared/src/types/api.ts:279-284 | 6 | ① |
| shared/src/types/api.ts:395-400 | 6 | ① |
| shared/src/types/api.ts:458-467 | 10 | ① |
| shared/src/types/api.ts:791-799 | 9 | **②**+① |
| shared/src/types/api.ts:1149-1155 | 7 | ① |
| shared/src/types/api.ts:1710-1719 | 10 | ① |
| shared/src/types/backup.ts:1-5 | 5 | ① |
| shared/src/types/cloud.ts:1-5 | 5 | ① |
| shared/src/types/cloud.ts:32-41 | 10 | ① |
| shared/src/types/cloud.ts:158-165 | 8 | ① |
| shared/src/types/deduction.ts:1-5 | 5 | **②**+① |
| shared/src/utils/ability-panel.ts:1-5 | 5 | ① |
| shared/src/utils/ability-panel.ts:59-66 | 8 | **③**+② |
| shared/src/utils/backup.ts:106-116 | 11 | ①+③ |
| shared/src/utils/backup.ts:132-142 | 11 | ① |
| shared/src/utils/compare.ts:1-5 | 5 | ① |
| shared/src/utils/deduction.ts:1-5 | 5 | ① |
| shared/src/utils/docx-export.ts:1-5 | 5 | ① |
| shared/src/utils/entity-dictionary.ts:1-5 | 5 | ① |
| shared/src/utils/entity-dictionary.ts:38-43 | 6 | ①+④ |
| shared/src/utils/jsonc.ts:1-5 | 5 | ①+③ |
| shared/src/utils/novel-export.ts:245-252 | 8 | ① |
| shared/src/utils/novel-range.ts:1-8 | 8 | ①+③ |
| shared/src/utils/object.ts:1-5 | 5 | **②** |
| shared/src/utils/outline-numbering.ts:44-51 | 8 | **②**+① |
| shared/src/utils/outline-visibility.ts:1-5 | 5 | ① |
| shared/src/utils/outline-visibility.ts:13-18 | 6 | **④** |
| shared/src/utils/relation-type.ts:1-5 | 5 | ① |
| shared/src/utils/release-notes.ts:36-44 | 9 | ① |
| desktop/src/about-info.ts:1-5 | 5 | ①+**②** |
| desktop/src/config.ts:1-5 | 5 | ①+**②** |
| desktop/src/config.ts:21-28 | 8 | ① |
| desktop/src/config.ts:40-47 | 8 | ① |
| desktop/src/config.ts:105-110 | 6 | ① |
| desktop/src/log.ts:43-49 | 7 | **③** |
| desktop/src/main.ts:1-5 | 5 | ① |
| desktop/src/main.ts:55-61 | 7 | ①+**②** |
| desktop/src/main.ts:351-358 | 8 | ① |
| desktop/src/update-prompt.ts:1-5 | 5 | ① |
| desktop/src/updater.ts:1-5 | 5 | ① |
| desktop/src/window-state.ts:1-5 | 5 | ① |
| desktop/src/window-state.ts:41-46 | 6 | **③**+① |
| desktop/src/zoom.ts:1-5 | 5 | ① |
| desktop/src/zoom.ts:8-14 | 7 | **③** |
| desktop/src/zoom.ts:23-28 | 6 | **③** |
| desktop/src/zoom.ts:50-55 | 6 | ① |
| desktop/src/zoom.ts:77-87 | 11 | ① |
