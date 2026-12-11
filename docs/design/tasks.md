# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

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
