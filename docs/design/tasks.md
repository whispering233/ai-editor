# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T05 调试页与提示词卡（client）

- **目标**：`#/debug` 渲染「提示词」卡：`Segmented` 三项、只读态（内置 / 覆盖）与编辑态、「自定义 / 编辑 / 恢复默认 / 查看内置原文」、来源徽标与字数、超限就地报错、保存 toast「下一轮对话生效」；草稿脏态注册离开守卫
- **改动范围**：`packages/client/src/pages/Debug.tsx`（新）、`packages/client/src/components/debug/prompt-override-card.tsx`（新）、`packages/client/src/lib/api.ts`、相关测试；不改导航与路由
- **依赖**：无
- **验收**：
  1. `pnpm -r build` 后 `pnpm --filter @whispering233/ai-editor-client test -- debug` 全绿
  2. 组件测试：未覆盖时只读且「自定义」可点；进编辑态后未改动时「保存」禁用；超限显示 `FieldError` 且不清空输入；「恢复默认」只在只读态出现
  3. 源码/行为断言：注册 `useUnsavedGuard`（dirty 时离开页面先确认）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md` `debug-page`、`docs/design/20-context.md` §1.1

### T06 导航入口与路由登记（client）

- **目标**：左栏底部区出现「调试模式」（顺序：立即备份 → 同步云端 → 设置 → 调试模式 → 主题），点击进 `#/debug`；小说与练习工作区都可达，无项目时按钮不禁用
- **改动范围**：`packages/client/src/components/nav/NavRail.tsx`、`packages/client/src/main.tsx`、`packages/client/src/hooks/use-route.ts`、`packages/client/src/lib/workspace-route-guard.ts` 与其测试；不改页面内容
- **依赖**：T05
- **验收**：
  1. `pnpm -r build` 后 `pnpm --filter @whispering233/ai-editor-client test` 全绿（含更新后的 `PRACTICE_ALLOWED_SEGMENTS` 断言）
  2. `parseHashRoute("#/debug")` 不回退；`workspaceRedirectPath("practice", route)` 对 `#/debug` 返回 `null`
  3. 导航按钮走 `leaveTo()`（源码断言）且无项目时 `disabled` 不为真
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md` `debug-page` / `sidebar`、`docs/design/60-practice.md` §9「路由守卫」
