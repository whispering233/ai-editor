# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 窗口尺寸 / 位置 / 最大化记忆

- **目标**：关闭并重开桌面端后，窗口回到上次的尺寸、位置与最大化状态；改界面缩放、切换书库都不会把窗口几何与缩放互相顶掉。
- **改动范围**：`packages/desktop/src/`（新增 `window-state.ts` / `window-state.test.ts`，改 `config.ts` / `config.test.ts` / `main.ts`）；不改服务端 / 客户端 / 数据库 / 设计文档。
- **依赖**：无
- **验收**：
  1. `pnpm --filter ai-editor-desktop test` 全绿，新增用例覆盖：解析坏值（`NaN` / 字符串 / 宽高 ≤ 0）、越界三分支（同屏夹逼含「宽高被抬到下限后重新夹 `x`」/ 跨屏保留 / 交集不足回落）、负坐标、`workArea` 小于最小尺寸、最大化标记透传、携带矩阵（只传 `projectRoot` / 带 `zoom` / 带 `window` / 都带）。
  2. 「改一条不丢另一条」有断言：只改缩放的写入后文件里 `window` 仍在，只写窗口几何后 `zoom` 仍在；`config.ts` 里「必填键 / 整对象覆写」的注释同步改写为单管道契约。
  3. 真机 dev 态（`pnpm --filter ai-editor-desktop start`）人工核对三项：改尺寸+位置 → 关 → 开，一致；最大化 → 关 → 开，仍最大化；`desktop.json` 里 `window` 与 `zoom` 同时存在。
- **回滚**：`git revert <sha>`；无数据迁移（`window` 是可省键，旧文件读不到即回落默认）。
- **参考**：`docs/design/50-desktop.md` §4.3、`docs/design/config.md`（`desktop.json` 行）。

### T02 单实例唤起

- **目标**：重复启动不再开第二个窗口，而是唤起已有窗口；第二个实例立即退出、不再占用端口段。
- **改动范围**：`packages/desktop/src/main.ts`。
- **依赖**：T01（同一个 `main.ts`，必须串行）。
- **验收**：
  1. 拿不到 `requestSingleInstanceLock()` 时立即退出且不建窗（该申请在 `whenReady` 之前）；`second-instance` 里唤起已有窗口（`restore()` + `focus()`）。
  2. `pnpm --filter ai-editor-desktop test` 与 `pnpm typecheck` 全绿。
  3. 真机 dev 态：第二次启动不新开窗口，已有窗口被提到前台，日志里有对应一行。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/50-desktop.md` §1（「单实例」行）。