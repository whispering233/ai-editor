# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡，完成后清卡（历史见 `CHANGELOG.md`）；未排期项进 `backlog.md`；执行纪律见 `AGENTS.md`「协作流程」。

## 当前

**批次：桌面版「帮助 → 关于」与版本更新说明**（设计契约 = `50-desktop.md` §4.2 / §5.2 / §6、`ui/DESIGN.md` `about-dialog`、`build.md`「构建与打包」、`CHANGELOG.md` 头部）

依赖顺序：卡 1 →（卡 2 ∥ 卡 3）→ 卡 4 → 卡 5 → 卡 6。本机在 `feature/ux` 单写者顺序执行（`AGENTS.md`：本机不在 worktree 里跑验证）。
每卡的硬完成判据：**`git log` 出现该卡新 commit + `git status` 干净 + 卡内列出的命令全绿**；未 commit 不许报 PASS。

### 卡 1 — shared：版本说明抽取与项目常量

- 新增 `packages/shared/src/constants/project.ts`：`REPO_URL`、`RELEASES_PAGE_URL`、`ABOUT_RELEASE_NOTE_LIMIT`，并加进 `constants/index.ts` barrel。
- 新增 `packages/shared/src/utils/release-notes.ts`：`extractReleaseNotes(markdown, limit)` → `{ version, date, highlights: string[] }[]`（**`version` 为裸 semver**；跳过 `Unreleased`；缺 `### Highlights` → `highlights: []`；容忍无段头的坏样本 —— 现有 v0.0.58 段 `### Added` 挂在 v0.0.59 段尾）+ `releaseTagUrl(version)`（补 `v`）+ `releaseNotesPageUrl()`。加进 `utils/index.ts` barrel。
- `release-notes.test.ts`：多版本切片 / 跳过 Unreleased / 缺节空数组 / `limit` 生效 / 坏样本段 / `vX.Y.Z` 与 `X.Y.Z` 两种输入同结果。
- 判据：`pnpm --filter @whispering233/ai-editor-shared build && pnpm --filter @whispering233/ai-editor-shared test` 绿。

### 卡 2 — desktop：关于信息能力与菜单入口

- 新增 `packages/desktop/src/about-info.ts`：**零 electron 依赖**的纯函数（入参 `appVersion` / `versions` / `libraryRoot` / `logFile`）+ `about-info.test.ts`。
- `main.ts`：菜单「帮助」新增「关于」（`installMenu` 注入回调，同 `onCheckUpdates` 的注入方式；`rebuildMenu` 自动带上）→ `win.webContents.send("desktop:open-about")`（`isDestroyed()` 守卫，同 `pushZoomState`）；`ipcMain.handle("desktop:get-about-info")` **注册在 `openWindow` 内、`loadURL` 之前**（同 zoom 三件，`logFile` 是局部量）。
- `preload.cts`：`getAboutInfo()` / `onOpenAbout(handler)`（返回注销函数）。
- 判据：`pnpm --filter ai-editor-desktop test` 绿。

### 卡 3 — desktop：更新提示「查看更新说明」

- 新增 `packages/desktop/src/update-prompt.ts`：纯函数（按钮表 + 索引 → `"install" | "notes" | "later"`，默认与 Esc 仍指「稍后」）+ 单测。
- `updater.ts`：`promptInstall` 用三枚按钮（立即重启安装 / 查看更新说明 / 稍后）；选「查看更新说明」→ 注入的 `openExternal(releaseTagUrl(version))`（**不直调 `shell.openExternal`**，走 `main.ts` 同一条协议白名单 + 日志）。
- `main.ts`：把 `openExternal` 注入 `UpdateDeps`。
- 判据：`pnpm --filter ai-editor-desktop test` 绿；`manualCheckInFlight` 的单框纪律不变（手动路径仍只弹一个框）。

### 卡 4 — client：构建期内联 + 纯函数

- `vite.config.ts`：加载期读仓库根 `CHANGELOG.md` → shared `extractReleaseNotes(…, ABOUT_RELEASE_NOTE_LIMIT)` → `define` 注入 `__RELEASE_NOTES__`；文件缺失即构建失败（有意）。
- 新增 `src/vite-env.d.ts` 声明 `__RELEASE_NOTES__`。
- 新增 `src/lib/release-notes.ts`：`RELEASE_NOTES`（`typeof __RELEASE_NOTES__ === "undefined" ? [] : …` 守卫）+ `isCurrentVersion(entry, appVersion)` 纯函数 + 单测。
- 判据：`pnpm --filter @whispering233/ai-editor-client build`（含 `tsc --noEmit`）绿；单测绿。

### 卡 5 — client：关于弹窗与菜单推送接线

- 新增 `components/about-dialog.tsx`：`Dialog` + `DIALOG_WIDTHS["2xl"]`；四段结构（应用名 + 版本 / 要点列表：当前版本展开、其余折叠、缺节占位 / 桌面环境块 / 页脚「完整更新日志」外链）；**要点按纯文本行渲染**，不吃 markdown；`notes` 由 prop 传入（测试给 fixture）。
- 新增 `hooks/use-about-request.ts`（订阅 `onOpenAbout` 打开弹窗，同 `use-zoom-notice` 同构）+ `AppShell` 挂载；`lib/desktop.ts` 的 `DesktopBridge` 补两条能力。
- `about-dialog.test.tsx`：当前版本展开、其余折叠、缺节占位、环境块仅 bridge 非空时出现（`react-dom/server` 渲染，不依赖真实 CHANGELOG）。
- 判据：`pnpm --filter @whispering233/ai-editor-client build` + `test` 绿；dev 态 `pnpm --filter ai-editor-desktop start` 点开菜单「帮助 → 关于」看到弹窗（含环境块）。

### 卡 6 — 收口：CHANGELOG、AGENTS 与清卡

- `CHANGELOG.md` 的 `## [Unreleased]` 写本批条目（**含它自己的 `### Highlights`**）+ **回填最近 `ABOUT_RELEASE_NOTE_LIMIT` 个已发布版本**的 `### Highlights`（纯文本短句）。
- 同步 `AGENTS.md`「桌面版」段的 preload 能力枚举（`getAboutInfo` / `onOpenAbout`）。
- 验证残留登记进 `backlog.md`（见下）；清卡。
- 判据：`pnpm typecheck` + `pnpm lint` + 受影响包 `test` 绿；`git status` 干净。

### 本批已知验证盲区（登记，不当 PASS）

- **打包态冒烟**（`pack.mjs` + `scripts/smoke.mjs`）本机不可用（`backlog.md`「开发环境」）⇒ preload CJS / 主进程 ESM 的打包态陷阱由 CI desktop workflow 覆盖。
- **F2 三按钮与外链**：`isUpdateSupported()` 需 win32 + 安装态 ⇒ 本机只能验纯函数，真实对话框发布后真机核对。
- **像素核对**：关于页无浏览器形态入口（有意）⇒ 只能 dev 态 `electron .`（必要时带 `--remote-debugging-port`）截图；另核 200% 缩放下 `2xl` 是否被压到窄档。
- `pnpm -r test` 本机含既有红（`EPERM` / 本地 WebDAV 等），只能按包跑。

## 上一轮

最近一轮（工具阻塞项治理，4 张卡，已全部合入）：`relation.ts` 三处无投影断言补 `SAFETY:`，`entities` 投影断言经 `pnpm typecheck` 实证多余后删除；`migration.ts` / `consistency.ts` / `consistency.test.ts` 四处 SQL 插值注明来源并抑制误报；`http-dispatcher.ts` 两处 `object` 参数注明与 undici `factory` / `clientFactory` 签名对齐。抑制口径已登记进 `AGENTS.md`「测试与验证」；pi-lens 对这 5 个文件 0 diagnostics（2 条为 `pi-lens-ignore` 显式抑制）。

再上一轮两批并行完成：服务端第二轮工程治理（13 张卡，逐卡验证）与前端补漏 + 清账（五张卡：人物详情离开守卫 / 切章卸载 flush 可见 / 样式账本清零 / 失败不伪装成空态 / 错误文案收尾）。变更事实见 `CHANGELOG.md`；契约见 `docs/ui/DESIGN.md`，新增的代码级硬约束已登记进 `AGENTS.md`。

- 未排期项见 `backlog.md`：§前端/UI（含三条「需要真实失败才能看到」的验证残留）、§服务端工程、§桌面版（含 macOS `appMenu` 自带 About 与「帮助 → 关于」重复）。