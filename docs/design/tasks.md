# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 主题存储的失败面守卫
- **目标**：localStorage 被禁（企业策略 / 隐私模式）时，主题读不抛错（回落系统偏好）、写不抛错（静默，DOM 与 state 仍切换）；FOUC 首帧与挂载后同口径。
- **改动范围**：`packages/client/src/lib/theme.ts`、`packages/client/src/hooks/use-theme.ts`、`packages/client/index.html`、`packages/client/src/lib/theme.test.ts`。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；`theme.test.ts` 新增用例覆盖：读正常 / `getItem` 抛 / `window` 缺失 / 写正常 / `setItem` 抛（写法照既有 `vi.stubGlobal` 口径）。
  2. `theme.test.ts` 新增源码顺序断言：`index.html` 内联脚本的 `prefersDark` 赋值在 `try {` 之前（存储失败时仍跟随系统）。
  3. 变异探针（临时副本）：去掉 `readStoredTheme` 的 `try` 后对应用例变红。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` 主题段（FOUC 脚本与 `use-theme` 同口径）。

### T02 桌面桥契约守卫
- **目标**：`AboutInfo` / `ZoomState` / `ZoomIntent` 三处形状、`desktop:*` 通道名或 `DesktopBridge` 方法名任一处漂移时测试红，把「只有打包态才炸」的缺陷前移到单测。
- **改动范围**：新增 `packages/desktop/src/bridge-contract.test.ts`；不改主进程 / preload / client 的生产代码。
- **依赖**：无
- **验收**：
  1. `pnpm --filter ai-editor-desktop test` 全绿；守卫按 interface / 对象边界切片（避开 `AboutInfoInput` 前缀串味），并解析 `main.ts` 的 `const` 通道名。
  2. 变异探针（临时副本）三次各红一次：删 preload `AboutInfo` 一个字段、改一个通道名、把 `ipcRenderer.on` 改成 `send`。
  3. 方向配对覆盖 `desktop:flush-request` / `desktop:flush-done`（两者在 `main.ts` 是常量）。
- **回滚**：`git revert <sha>`；纯新增测试文件。
- **参考**：`docs/design/50-desktop.md` §3「三处形状与通道名的守卫」。

### T03 isRecord 谓词单源（7 处）
- **目标**：6 处重复的正谓词 + `pi-agent-dir.ts` 同文件的第二处反向条件收敛到 shared `isRecord` / `asRecord`，行为不变；其余反向内联形态已在 backlog 登记，不在本卡扩面。
- **改动范围**：新增 `packages/shared/src/utils/object.ts` 与 `object.test.ts`、`packages/shared/src/utils/index.ts`；改 `packages/client/src/lib/runtime-params.ts`、`packages/client/src/lib/models-config.ts`、`packages/client/src/lib/analysis-config.ts`、`packages/client/src/lib/context-report.ts`、`packages/db/src/queries/field-path.ts`、`packages/server/src/pi-agent-dir.ts`（两处）。
- **依赖**：无
- **验收**：
  1. `pnpm -r build` 后 `pnpm typecheck` 全绿（shared 先建）。
  2. `object.test.ts` 真值表覆盖：普通对象 / `null` / 数组 / 函数 / 类实例 / `Object.create(null)`；`pnpm --filter @whispering233/ai-editor-shared test` 与 client / db / server 相关测试全绿。
  3. 仓内 grep `=== "object" && .* !== null && !Array.isArray` 在 6 个目标文件归零（不扩到其余包）。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/backlog.md`「判定重复族」与「`isRecord` 的反向内联形态」。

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
