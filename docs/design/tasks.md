# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

### T05 CHANGELOG 发布前收口
- **目标**：按 `CHANGELOG.md` 头部口径与「CHANGELOG 只记用户可见变更」决策，修正 `[Unreleased]`：补 `### Highlights`（2–5 条纯文本短句，无 markdown 强调语法），删除工程向的文档清理/可读性整理明细，仅保留用户可见变更（许可证 MPL-2.0 变更；无功能变化）。
- **改动范围**：`CHANGELOG.md`；不改版本号、不改代码
- **依赖**：无
- **验收**：
  1. `CHANGELOG.md` `## [Unreleased]` 下含 `### Highlights`（2–5 条纯文本、无 `**` / 反引号），不含任务卡编号、测试计数、文档清理或代码整理等内部过程明细；保留许可证由 MIT 变更为 MPL-2.0 的用户可见条目
  2. `pnpm --filter @whispering233/ai-editor-shared exec vitest run src/utils/release-notes.test.ts` 全绿
- **回滚**：`git revert <sha>`；纯文档
- **参考**：`CHANGELOG.md` 头部说明、`docs/design/50-desktop.md` §4.2
