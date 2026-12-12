# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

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
