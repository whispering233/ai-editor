# 开发任务清单（Task Cards）

## 当前

### T01 抄写练习双栏重构与可见输入区
- **目标**：抄写页改为左栏范文、右栏可见 `Input.TextArea` 打字区的等宽双栏；移除隐藏 1px textarea 的逐字定位与滚动，使 IME 候选栏跟随真实光标；逐字对比、统计与存储口径保持不变。
- **改动范围**：`packages/client/src/lib/copying.ts`、`packages/client/src/lib/copying-input.ts`、`packages/client/src/lib/copying.test.ts`、`packages/client/src/components/copying/**`、`packages/client/src/pages/CopySession.tsx`、`packages/client/src/pages/copy-pages.test.tsx`、`packages/client/src/pages/copy-wiring.test.ts`；不改 shared / server / db / api、不改 `ai-editor:copy:{projectId}` 形状、不新增本机 key。
- **依赖**：无
- **验收**：
  1. `pnpm -r build` 后 `pnpm --filter @whispering233/ai-editor-client test` 全绿（含 `copying` / `copy-pages` / `copy-wiring` / `docs-ledger` / `comment-ledger` / `design-discipline`）。
  2. `pnpm typecheck` 与 `pnpm lint` 通过。
  3. 浏览器核对（先 `pnpm -r build` 再整页重载）：桌面双栏等宽、窄容器范文上/打字区下堆叠、两栏独立滚动；左栏当前字自动滚入且错字保留范文原字标红；右栏中文 IME 组合后候选栏跟随真实光标、空白与粘贴/撤销/方向键被拦截、完成态可退格回改；记录核对结果与截图。
- **回滚**：`git revert <sha>`；无数据迁移，`ai-editor:copy:{projectId}` 形状不变。
- **参考**：`docs/design/60-practice.md` §10.2–§10.3、`docs/ui/DESIGN-pages.md`「作家文风练习区」抄写页条目。
