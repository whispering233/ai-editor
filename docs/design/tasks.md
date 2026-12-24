# 开发任务清单（Task Cards）

## 当前

### T01 抄写右栏按范文段落自动换行
- **目标**：抄写页右栏打字区的派生显示文本按范文 `blocks` 段落边界自动插入 `\n`（当前字进入后续段落时先补出中间全部换行，含空行；首部空行不显示，完成时不带尾随换行）；用户仍无需也不能手动输入 Enter/空白，对比规则、统计与存储不变。
- **改动范围**：`packages/client/src/lib/copying.ts`、`packages/client/src/lib/copying.test.ts`、`packages/client/src/components/copying/copy-typing-area.tsx`、`packages/client/src/pages/copy-pages.test.tsx`、`packages/client/src/pages/copy-wiring.test.ts`；不改 shared / server / db / api、不改 `ai-editor:copy:{projectId}` 形状、不新增本机 key。
- **依赖**：无
- **验收**：
  1. `pnpm -r build` 后 `pnpm --filter @whispering233/ai-editor-client test` 全绿（含新派生用例与 `docs-ledger` / `comment-ledger` / `design-discipline`）。
  2. `pnpm typecheck` 与 `pnpm lint` 通过。
  3. 浏览器核对（先 `pnpm -r build` 再整页重载）：右栏文字按范文段落自动换行（含空行多换行）、跨段退格换行随位置回退、首部空行不显示、完成态无尾随换行；Enter/空格仍被拦截，错字回显、IME 组合与完成态行为不变；记录证据。
- **回滚**：`git revert <sha>`；无数据迁移，`ai-editor:copy:{projectId}` 形状不变。
- **参考**：`docs/design/60-practice.md` §10.2–§10.3、`docs/ui/DESIGN-pages.md`「作家文风练习区」抄写页条目。
