# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

### T01 暂停 npm 自动发布
- **目标**：暂停 npm 自动分发——`publish.yml` 仅保留 `workflow_dispatch` 手动入口并注释保留 `push.tags: ["v*"]` 触发块；`release.yml` / `desktop.yml` 照常随版本 tag 运行；README / CHANGELOG 与设计文档契约一致
- **改动范围**：`.github/workflows/publish.yml`、`.github/workflows/desktop.yml`、`README.md`、`CHANGELOG.md`；不改发布脚本、依赖、测试与 `release.yml`
- **依赖**：无
- **验收**：
  1. `.github/workflows/publish.yml` 的 `on:` 仅含 `workflow_dispatch`，`push.tags` 触发块以注释保留，`permissions` / job / steps 不变；`.github/workflows/desktop.yml` 头注释不再声称与 `publish.yml` 同触发
  2. `README.md` 保留 CLI 安装命令并注明 npm 自动发布暂停（已发布版本仍可安装）；`CHANGELOG.md` 的 `[Unreleased]` 含对应 `### Changed` 条目
  3. `pnpm --filter @whispering233/ai-editor-client exec vitest run src/docs-ledger.test.ts` 通过，`git status` 干净
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md#正式发布链路`、`docs/design/50-desktop.md`
