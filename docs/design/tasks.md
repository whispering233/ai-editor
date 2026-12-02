# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

本轮口径 = **零对外契约变更的治理批**（不含用户体验修复与结构重构）。执行顺序按下方排列串行（`packages/client/src` 内多张卡改动范围有交集）。

### T11 字段渲染器接 `id`（4 处生成的标签）

- **目标**：由字段配置驱动的 4 处标签（`character-detail` / `EntityDetail` / `HookPanel` / `OutlineDetail` 的 `{f.label}`）也能关联到控件
- **改动范围**：`components/character/character-detail.tsx` 的 `FieldControl`、`pages/EntityDetail.tsx` 的 `FormField`、`pages/HookPanel.tsx` 的 `HookDataField`、`pages/OutlineDetail.tsx` 的 `FieldControl`（各加 `id?: string` 并逐分支透传）
- **依赖**：T03（复用 `field` 组件；同改这三个页面文件）
- **验收**：
  1. 4 个渲染器的 `id` 在循环里由 `f.key` 派生（如 `profile-${f.key}`），`grep -rc 'mb-1 text-sm font-medium text-foreground'` 降到 **2**（只剩两个「自定义字段」小标题）
  2. 复合控件分支（标签编辑器 / 关系选择器等无 `id` 入口的）保留旧形态并在代码里注明原因，不硬塞 `htmlFor`
  3. `pnpm typecheck` + client test 绿；浏览器核人物页与设定详情页像素
- **回滚**：`git revert <sha>`
- **参考**：`docs/ui/DESIGN.md` §Components `field`
