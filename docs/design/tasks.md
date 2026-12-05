# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

T01 / T02 / T03 已完成。当前：只剩 T04。

### T04 工程基线：Windows dev + react-hooks

- **目标**：Windows 上 `pnpm dev` 可用；ESLint 能拦住条件调用 hook。
- **改动范围**：`packages/server/package.json`（cross-env devDependency + dev script）、根 `package.json`、`pnpm-lock.yaml`、`eslint.config.js`；不改生产代码，不新增 CI。
- **依赖**：无
- **验收**：
  1. Windows 本机 `pnpm --filter @whispering233/ai-editor-server dev` 能启动（短时运行，日志见 dev 端口；不残留进程）。
  2. `pnpm lint` 全绿；临时在早退后加一个 `useState`，规则报错后还原（不提交）。
  3. `pnpm typecheck` 全绿。
  4. 存量违例先跑一次 `pnpm lint`：≤5 处机械修；>5 处且需重构则停卡拆独立卡。
- **回滚**：`git revert <sha>`；只动开发依赖与配置。
- **参考**：`docs/design/build.md`「开发态」、`AGENTS.md`「测试与验证」。