# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T16 阅读列排版（复用写作面偏好）
- **目标**：阅读列按写作面偏好渲染字体 / 字号 / 行高 / 纸张 / 纹理；补 `.reading-surface` 规则后变量真正生效（不是白底默认字体）；不新增偏好 key。
- **改动范围**：`packages/client/src/components/blocknote/blocknote.css`（`.reading-surface` 规则）、`packages/client/src/pages/Reading.tsx`（挂 `style` / `data-writing-paper`）、`packages/client/src/pages/reading.test.tsx`（新，SSR 断言 class/属性）、`packages/client/src/components/blocknote/styles-ledger.test.ts`（若断言 CSS 变量消费者清单，同步）。
- **依赖**：T15
- **验收**：
  1. 单测：阅读列挂 `toWritingCssVars` 结果 + `data-writing-paper`；`.reading-surface` 规则消费 `--writing-font` / `--writing-font-size` / `--writing-line-height` / `--paper-bg`（源码级断言，风格同 `styles-ledger`）；`pnpm typecheck`/`lint`/client 测试全绿。
  2. 浏览器像素核对：改写作面字号 / 纸张后进阅读页，阅读列字号与背景随之变化（整页重载 + 计算样式断言）；深色主题下纸张与文字可读。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` `reading-page`（排版复用段）、`docs/design/config.md`（`ai-editor:writing`）。
