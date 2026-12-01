# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成后清卡（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

本批全部串行（共享 `packages/server/src/chat-context.ts` / `packages/client/src/pages/Deduction.tsx`）；无并行卡。

### T03 零大纲空态与新建推演弹窗（含 P0 死路）
- **目标**：没有卷时不再出现「新建推演」死路；弹窗支持章之后 / 卷末，空书可一键建第 1 卷；页头显示卷起点；章分支不列根级章。
- **改动范围**：`packages/client/src/pages/Deduction.tsx`、`packages/client/src/lib/deduction-path.ts`（卷锚点文案）、`packages/client/src/lib/deduction-draft.ts`（卷锚点继承文案判据）、`packages/client/src/lib/outline-tree.ts`（卷选项派生）、`packages/client/src/components/deduction/**`、相关测试；不改服务端。
- **依赖**：无
- **验收**：
  1. 空书进入推演页显示 onboarding（建第 1 卷 CTA；讨论入口由 T05 接线）；建卷后创建推演成功，页头显示「起点 · 第 1 卷 卷首」；不再出现「请选择起点章」死路。
  2. 有卷的书：弹窗两种起点；章分支只列属于卷的可见章；卷分支显示卷首 / 卷末；根级章不出现；卷锚点的副大纲页头显示「继承自主大纲 · 到『卷名』」，不显示「上游副大纲」。
  3. `pnpm -r build && pnpm typecheck && pnpm lint && pnpm -r test` 全绿；浏览器整页重载后核空书、章起点、卷起点三条路径。
- **回滚**：`git revert <sha>`；新建卷是正常大纲写操作，可手动删除；无迁移。
- **参考**：`docs/ui/DESIGN.md` `deduction-page`「空态」「新建推演」；`docs/design/70-deduction.md` §1.1；`docs/api/140-api-deduction.md`「POST sessions」。

### T04 故事前提参数
- **目标**：空卷第 1 卷根轮可填写故事前提，前提随轮落档并注入；未填时不能生成；重跑根轮不丢前提。
- **改动范围**：`packages/shared/src/constants/deduction.ts`（`MAX_DEDUCTION_PREMISE_CHARS` / `DEDUCTION_OPENING_CHAPTER_COUNT`）、`packages/shared/src/types/deduction.ts`（`premise`）、`packages/server/src/chat-context.ts`（参数注入）、`packages/client/src/components/deduction/deduction-params-dialog.tsx`、`packages/client/src/lib/deduction-generation.ts`、`packages/client/src/pages/Deduction.tsx`（生成禁用 / 重跑预填）；相关测试。
- **依赖**：T03
- **验收**：
  1. 根轮 + 卷锚点 + 空卷：前提字段显示；为空时「生成下一轮」禁用；保存后启用；生成请求的 `params.premise` 落库并在注入段出现。
  2. 章锚点 / 非空卷 / 后续轮：前提不注入；根轮重跑时参数面板预填该轮前提。
  3. `pnpm -r build && pnpm typecheck && pnpm lint && pnpm -r test` 全绿；浏览器核空卷首轮与重跑。
- **回滚**：`git revert <sha>`；`premise` 只在 params JSON 内，无迁移。
- **参考**：`docs/design/70-deduction.md` §1.1 / §3.4；`docs/api/140-api-deduction.md`「故事前提」/ constants；`docs/ui/DESIGN.md` `deduction-page`「参数面板」「重跑本轮」。

### T05 讨论入口与 deduction_prep 焦点
- **目标**：零大纲空态可一键和 AI 讨论开篇；焦点注入筹备说明；讨论是普通聊天会话（进列表），离开页面 / 出现可见卷 / 关闭小条即撤销。
- **改动范围**：`packages/shared/src/types/api.ts`（chat context）、`packages/server/src/chat-context.ts`（筹备注入）、`packages/client/src/lib/focus.ts`、`packages/client/src/components/chat/ChatPanel.tsx`（focus 文案）、`packages/client/src/pages/Deduction.tsx`（CTA 接线）、`packages/client/src/stores/ui.ts`、`packages/client/src/components/AppShell.tsx`、`packages/client/src/components/main-panel/MainPanel.tsx`（打开聊天）、`CHANGELOG.md`（`[Unreleased]`）；相关测试。
- **依赖**：T03、T04
- **验收**：
  1. 点击「先和 AI 讨论开篇」打开聊天并设置 `deduction_prep`；focus 小条显示「正在讨论：开篇筹备」；首条消息注入筹备说明。
  2. 讨论会话出现在聊天列表；`sessions/deduction/` 不新增；离开推演页 / 新建卷 / 关闭小条后焦点撤销。
  3. `pnpm -r build && pnpm typecheck && pnpm lint && pnpm -r test` 全绿；`CHANGELOG.md` 的 `[Unreleased]` 有对应条目、无卡片编号；浏览器走通「空书 → 讨论 → 建第 1 卷 → 填前提 → 生成三候选 → 存副大纲 → 提升」。
- **回滚**：`git revert <sha>`；无迁移。
- **参考**：`docs/design/70-deduction.md` §1.1 / §3.1；`docs/api/80-api-chat.md` `deduction_prep`；`docs/design/20-context.md`「推演筹备」；`docs/ui/DESIGN.md` `deduction-page`「空态」/ `focus-strip`。
