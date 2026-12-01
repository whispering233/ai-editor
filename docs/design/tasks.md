# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成后清卡（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

本批全部串行（共享 `packages/server/src/chat-context.ts` / `packages/client/src/pages/Deduction.tsx`）；无并行卡。

### T04 故事前提参数
- **目标**：空卷第 1 卷根轮可填写故事前提，前提随轮落档并注入；未填时不能生成；重跑根轮不丢前提。
- **改动范围**：`packages/shared/src/constants/deduction.ts`（`MAX_DEDUCTION_PREMISE_CHARS` / `DEDUCTION_OPENING_CHAPTER_COUNT`）、`packages/shared/src/types/deduction.ts`（`premise`）、`packages/server/src/chat-context.ts`（参数注入）、`packages/client/src/components/deduction/deduction-params-dialog.tsx`、`packages/client/src/lib/deduction-generation.ts`、`packages/client/src/pages/Deduction.tsx`（生成禁用 / 重跑预填）；相关测试。
- **依赖**：无
- **验收**：
  1. 根轮 + 卷锚点 + 空卷：前提字段显示；为空时「生成下一轮」禁用；保存后启用；生成请求的 `params.premise` 落库并在注入段出现。
  2. 章锚点 / 非空卷 / 后续轮：前提不注入；根轮重跑时参数面板预填该轮前提。
  3. `pnpm -r build && pnpm typecheck && pnpm lint && pnpm -r test` 全绿；浏览器核空卷首轮与重跑。
- **回滚**：`git revert <sha>`；`premise` 只在 params JSON 内，无迁移。
- **参考**：`docs/design/70-deduction.md` §1.1 / §3.4；`docs/api/140-api-deduction.md`「故事前提」/ constants；`docs/ui/DESIGN.md` `deduction-page`「参数面板」「重跑本轮」。

### T05 讨论入口与 deduction_prep 焦点
- **目标**：零大纲空态可一键和 AI 讨论开篇；焦点注入筹备说明；讨论是普通聊天会话（进列表），离开页面 / 出现可见卷 / 关闭小条即撤销。
- **改动范围**：`packages/shared/src/types/api.ts`（chat context）、`packages/server/src/chat-context.ts`（筹备注入）、`packages/client/src/lib/focus.ts`、`packages/client/src/components/chat/ChatPanel.tsx`（focus 文案）、`packages/client/src/pages/Deduction.tsx`（CTA 接线）、`packages/client/src/stores/ui.ts`、`packages/client/src/components/AppShell.tsx`、`packages/client/src/components/main-panel/MainPanel.tsx`（打开聊天）、`CHANGELOG.md`（`[Unreleased]`）；相关测试。
- **依赖**：T04
- **验收**：
  1. 点击「先和 AI 讨论开篇」打开聊天并设置 `deduction_prep`；focus 小条显示「正在讨论：开篇筹备」；首条消息注入筹备说明。
  2. 讨论会话出现在聊天列表；`sessions/deduction/` 不新增；离开推演页 / 新建卷 / 关闭小条后焦点撤销。
  3. `pnpm -r build && pnpm typecheck && pnpm lint && pnpm -r test` 全绿；`CHANGELOG.md` 的 `[Unreleased]` 有对应条目、无卡片编号；浏览器走通「空书 → 讨论 → 建第 1 卷 → 填前提 → 生成三候选 → 存副大纲 → 提升」。
- **回滚**：`git revert <sha>`；无迁移。
- **参考**：`docs/design/70-deduction.md` §1.1 / §3.1；`docs/api/80-api-chat.md` `deduction_prep`；`docs/design/20-context.md`「推演筹备」；`docs/ui/DESIGN.md` `deduction-page`「空态」/ `focus-strip`。
