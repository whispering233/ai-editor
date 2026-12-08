# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T04 prepack 中断自愈
- **目标**：上次中断残留的 `.package.json.publish-backup` 在脚本开头自动恢复；正常收尾**不回滚**（备份留给 `postpack` / 发布脚本的 `finally`）。
- **改动范围**：`scripts/prepare-package-for-publish.mjs`、新增 `packages/server/src/publish-scripts.test.ts`；不改 `restore-package-json.mjs` 与 `publish-packages.mjs`。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-server test` 全绿；两例：残留备份 → 恢复且备份删除；正常替换（自包含假 workspace 根）→ `package.json` 是替换后、**备份仍在**。
  2. 手测：临时目录造残留备份 → 跑脚本 → `package.json` 回到备份内容、备份消失。
  3. 变异探针（临时副本）：把自愈移到 `workspace:` 扫描之后 → 第一例红；把 `exit` 兜底改成无条件恢复 → 第二例红。
- **回滚**：`git revert <sha>`；不涉及已发布包（脚本下次运行自愈）。
- **参考**：`docs/design/build.md`「prepack / postpack 的中断自愈」。
