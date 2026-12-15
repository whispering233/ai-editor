# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T13 Markdown 导入前置流程收敛
- **目标**：`chapter-editor.tsx`、`ReferenceDetail.tsx`、`ReferenceList.tsx` 的 Markdown 导入前置流程（readTextFile → plan → error / confirm-lossy / apply）收敛到共享 helper，保留各自 plan 函数、确认文案尾句（覆盖本章/覆盖正文/新建参考资料）、编辑器未就绪提示与 apply 动作
- **改动范围**：`packages/client/src/lib/document-io.ts` 或新建 `packages/client/src/lib/import-flow.ts`、`packages/client/src/components/manuscript/chapter-editor.tsx`、`packages/client/src/pages/ReferenceDetail.tsx`、`packages/client/src/pages/ReferenceList.tsx`
- **依赖**：T12（客户端卡串行）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过
  2. 三条 confirm 文案尾句与异常 toast 逐字保留；不把 zustand store 依赖带入 `document-io` 纯函数单测；浏览器整页重载抽检三处导入入口；`git diff --numstat` 净减 > 0
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §10

### T14 无项目空态组件收敛
- **目标**：`Deduction.tsx`（1 处）、`Outline.tsx`（2 处）、`OutlineCanvas.tsx`（1 处）的无项目空态收敛为共用组件，文案与「回到首页打开或创建书籍」链接动作不变
- **改动范围**：`packages/client/src/pages/Deduction.tsx`、`packages/client/src/pages/Outline.tsx`、`packages/client/src/pages/OutlineCanvas.tsx`、`packages/client/src/components/ui/**`（新建空态组件或复用 `empty-state.tsx`）
- **依赖**：T13（客户端卡串行）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 通过，`outline.test.tsx` 文案断言通过
  2. 浏览器整页重载抽检大纲页（空态/无项目）、大纲画布、剧情推演无项目态；`git diff --numstat` 净减 > 0
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §10

### T15 收口：test-support 文档登记与全量回归
- **目标**：同步 `docs/design/build.md` 的 test-support 表（登记 T01/T02/T04 新增模块与导出），在全部执行卡完成后跑全量验证并汇总 `git diff --numstat` 净减
- **改动范围**：`docs/design/build.md`（仅测试装配表及必要说明）；不改代码
- **依赖**：T13、T14
- **验收**：
  1. `docs/design/build.md` 的 test-support 表与实际 `packages/*/src/test-support/**` 一致
  2. `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 无新增失败（Windows 本机既有 WebDAV 403 / 端口基线除外），汇总各卡实际净减并汇报
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」、`docs/research/21-code-metrics.md` §10
