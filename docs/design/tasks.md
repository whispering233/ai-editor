# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T06 首访外观三件
- **目标**：首访无主题偏好时跟随系统深浅色；`document.title` 随书 / 页 / 章变化且 outline 到达后更新；系统开启「减少动态效果」时关掉骨架脉冲与过渡。
- **改动范围**：`packages/client/index.html`、`packages/client/src/hooks/use-theme.ts`、`packages/client/src/components/AppShell.tsx`、`packages/client/src/index.css`、新增 `packages/client/src/lib/theme.ts` 与 `packages/client/src/lib/document-title.ts`、对应纯函数与 SSR 用例。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；真值表：`stored=null + prefersDark → dark`、`stored=light + prefersDark → light`、`stored=dark + prefersLight → dark`；标题派生（无项目 / 书 / 章 / 未知首段）；`PAGE_LABELS` 覆盖 `KNOWN_ROUTE_SEGMENTS` 每个首段，且与左栏导航项 label 同值。
  2. `pnpm lint` 全绿；node 环境（无 `window`）调用两个纯函数不抛错。
  3. 浏览器三景：清 localStorage + 系统深色 → 首帧不闪白；打开某章 → 标签标题为「书名 · 章名」；DevTools 模拟 reduced-motion → 骨架不脉冲。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` §Colors「首访主题」/ §Do / §导航与外壳「窗口 / 标签标题」、`docs/design/50-desktop.md` §4.3「窗口标题」。
