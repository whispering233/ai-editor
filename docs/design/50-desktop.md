# 桌面版（Electron 外壳）

> **定位**：把「本地优先的创作工具」变成用户下载安装包、双击即用的桌面软件。桌面版是**外壳**，不是第二个产品——数据语义、API 契约、SSE 帧集、UI 视觉契约全部不变，`packages/server` 不改一行。CLI/npm 形态（`npx ai-editor` + 浏览器访问）**保留**，两条分发渠道并存。

## 1. 进程与生命周期

| 项 | 决定 | 理由 |
| :--- | :--- | :--- |
| 服务形态 | 主进程内 **in-process** 调用 `startServer()`，不开子进程 | 渲染进程天然独立，主进程的同步阻塞（sqlite/zip）只延迟 HTTP 响应、不冻结窗口；上 `utilityProcess` 是无人需要的崩溃隔离 |
| 窗口加载 | `http://127.0.0.1:<实际端口>` | 前端 API 用相对路径 `API_BASE="/api/v1"`，必须与 server 同源；`file://` 下相对路径会打空 |
| 端口策略 | **分段独占**：显式传入 shared `PORT_RANGES.desktop`（与 web 生产 / dev 分段互不相交，见 `build.md` §端口策略），被占才在窗口内 +1 | `localStorage` 按 origin 隔离，端口变化 = 主题/面板偏好重置 ⇒ 本分段刻意不动（改基端口 = 已发布用户偏好全量重置）。偏好存 `<创作根>/.ai-editor/config.json` 是错的（那不是展示层偏好）；自定义协议 `app://` 反代能彻底解决但要写协议层 + 验证 SSE 透传，当前不值得 |
| 单实例 | `requestSingleInstanceLock()`，第二实例唤起已有窗口 | 顺带把「本分段起点被自己占用」的概率压到接近零 |
| 退出 | 关窗即退出，复用 `ServerHandle.close()`（停自动备份调度 + 关 HTTP + 释放项目连接） | 灭掉「进程退出但 WAL 未收敛」的风险；无托盘、不驻留 |
| 开发形态 | 主进程内 in-process 起 server，窗口加载 `http://127.0.0.1:<实际端口>`（`pnpm --filter ai-editor-desktop start`） | 与生产同形态（同一段启动代码），不在 Electron 里另起子进程；代价是**无 HMR**——改前端要重建 client，需要 HMR 时用浏览器形态（`pnpm dev` + :5173） |

**不变式**：桌面版启动路径**不得**依赖 `process.cwd()` 或命令行参数——macOS 下 cwd 是 `/`，双击启动没有可控参数。

### 1.1 退出前的未保存内容（flush 通道，2026-11）

正文只在页面自己的保存动作里落盘，而空闲自动保存（`AUTOSAVE_DELAY_MS`）窗口内的改动还没落盘 ⇒ 关窗是「最后一次落盘机会」，必须经一条通道，**不得在 `before-quit` 里抢跑 `closeServer()`**（落盘要打 HTTP，服务端得活到那时）：

1. 主进程 `win.on("close")` 拦一次：`preventDefault()` → `webContents.send("desktop:flush-request")` → 等渲染侧 `desktop:flush-done(ok)` 回执，上限 `FLUSH_TIMEOUT_MS`（`main.ts`）。
2. 渲染侧 flush = **栈顶保存动作**：`await triggerSaveShortcut()`（`save-shortcut.ts` 的注册栈）。`null` / `undefined` / `true` = 成功（`null` = 本页无保存动作）；`false` 或 reject = 失败。判定单源 = `client/src/lib/desktop-flush.ts` 的 `flushSucceeded`，接线在外壳层 `AppShell`（任意页面关窗都落盘）。
3. 失败或超时 → **一次**原生确认框（`type: "warning"`，按钮 `["留在这里", "仍要退出"]`，`defaultId: 0` 且 `cancelId: 0`）：选「留在这里」不关窗并落日志；选「仍要退出」照关并落日志（用户选择留痕）。
4. 成功 → 直接关。等待期间的第二次 close 只 `preventDefault()`、不再发请求（防重入标志），选「留在这里」后复位。
5. **两条退出路径的次序**（`app.quit()` 的 `before-quit` **先于**窗口 `close`，所以它不能抢在前头关服务端——落盘要打 HTTP）：
   - X 按钮：`window.close` → flush → 真关 → `window-all-closed` → `app.quit()` → `before-quit`（此时已无窗口）→ `closeServer()`。
   - 菜单「退出」：`app.quit()` → `before-quit`（**有窗口 ⇒ 跳过 `closeServer()`**）→ 窗口 `close` → flush → `window-all-closed` → `app.quit()` → `before-quit`（无窗口）→ `closeServer()`。判定单源 = `quit-sequence.ts` 的 `shouldCloseServerOnBeforeQuit`（次序看不见，只能靠纯函数 + 单测钉住）。
   - flush 失败时用户在确认框选「留在这里」会**取消整个 quit**（Electron 语义：取消窗口 close 即取消 quit），**此时服务端仍活着**，应用可继续使用——这是上述次序的主要收益，不是权宜之计。

6. **服务端已被主动关掉时不再拦**：更新安装（`closeServer()` → `quitAndInstall`）与切换书库（`closeServer()` → `app.relaunch()` + `app.quit()`）都是「先关服务端再 quit」——此时 flush 的 HTTP 必然失败，拦下去只会弹假警报，还可能让「留在这里」取消掉正在进行的安装。判定单源 = `quit-sequence.ts` 的 `shouldSkipFlushOnClose`（复用 `closing` 标志）。

**不做**（有意）：浏览器形态的 `pagehide` 兜底（flush 通道只属桌面版；浏览器形态改由 `beforeunload` 在**有未落盘改动**时给原生确认，见 `DESIGN-layout-components.md` `settings-leave-guard`）、崩溃 / 断电恢复（另一个问题域）——触发条件 = 出现「断电 / 崩溃丢一段字」的真实反馈；方向 = localStorage 草稿 + 启动恢复提示，但先要定「草稿与服务端哪份更新」（等于引入第二份真相）。

## 2. 配置与数据位置

> 实现：默认书库目录是**候选链**（`<文档>/AI Editor` → `<主目录>/AI Editor` → `<userData>/AI Editor`，逐个试 `mkdir`）：跳过 OneDrive 重定向的文档目录（书库内放 `data.db` 与备份 zip，实时云同步有锁竞争），且 Windows「文档」可能被重定向到不存在的路径——不兜底就是首次启动即崩。

| 载体 | 内容 | 归属 |
| :--- | :--- | :--- |
| `<userData>/desktop.json`（应用级） | `projectRoot`（书库位置，绝对路径）、`zoom`（界面缩放 factor，见 §4.1）、`window`（窗口尺寸 / 位置 / 最大化，可缺省，见 §4.3） | 桌面版专属，见 `config.md` |
| `<userData>/logs/ai-editor.log` | 主进程 console 输出（含 server 启动日志） | 桌面版专属；GUI 用户没有终端，日志是唯一排障线索 |
| `<创作根>/.ai-editor/config.json` | `debug` / `lastProject` | 服务端，语义不变 |
| pi 配置目录（缺省 `~/.ai-editor/pi-agent/`） | 凭据 / 模型 / settings | 本机级，**桌面版与 CLI/浏览器形态共用同一份**——桌面版不发明第二份凭据真相源；与用户自己的 pi CLI 目录（`~/.pi/agent`）隔离，见 `config.md` §1 |

**userData 的平台含义**（Electron `app.getPath('userData')` = `appData` + 应用名）：Windows `%APPDATA%\AI Editor\`、macOS `~/Library/Application Support/AI Editor/`、Linux `~/.config/AI Editor/`。

**首次启动**（`desktop.json` 不存在 / 无 `projectRoot` / **JSON 不可读**——`readDesktopConfig` 读不到就返回 null，包括文件损坏）：**直接使用候选链上第一个可用目录**（不弹任何对话框）——先让用户进得去软件，要不要换目录是之后的决定（设置页「通用 → 书库位置」随时可改）；读不到时会**重写配置**（自愈；日志里表现为「首次启动：使用默认书库位置」）。

**书库位置候选链**（单一实现 = `packages/desktop/src/config.ts` 的 `libraryRootCandidates`）：

1. `<文档>/AI Editor`——符合用户直觉；但**文档目录被 OneDrive 重定向时跳过**（书库内有 `data.db` 与备份 zip，不放实时同步盘：锁竞争与冲突风险）
2. `<主目录>/AI Editor`——不进云同步，用户自己找得到
3. `<userData>/AI Editor`——必定可写（兜底）

已保存的位置**不可用**时（盘拔了 / 目录被删 / 无写权限）也走同一条链回退并改写配置；**全部不可用才报错退出**（弹原生错误框）。没有这层兜底就是「首次启动直接崩」——Windows 的「文档」是已知文件夹（`SHGetKnownFolderPath`），可能被重定向到**并不存在**的路径（OneDrive 卸载后的注册表残留是常见成因），此时 `mkdir` 直接抛错。

**启动失败（端口耗尽 / 库打不开等）**：弹原生错误框 + 退出——桌面版用户没有终端，堆栈得看得见（完整日志落盘属 K3）。

**切换书库**：设置页 → 二级 tab「通用」→「书库位置」→ 原生目录框 → 写 `desktop.json` → `app.relaunch()`（不搞运行时热切换创作根：`setProjectRoot` 的热切换语义会让「创作根」这个概念在会话中途变两次）。

**边界**：`desktop.json` 只属于桌面版；CLI 形态永远由启动参数决定创作根，二者互不读取。`desktop.json` 不进项目文件、不进备份 zip、不进任何 API 响应。

## 3. 包结构、模块格式与不变式

新增 `packages/desktop`（private，不发布 npm）：依赖链多一层 `shared → db → tools → agent → server → desktop`。

| 产物 | 模块格式 | 原因 |
| :--- | :--- | :--- |
| 主进程 | **ESM** | 主进程走 Node ESM loader；与全仓 ESM 一致 |
| preload | **必须 CJS**（源文件 `preload.cts`） | 沙箱 preload 不支持 ESM（Electron 官方 ESM 文档明列）——问题 4 定了 `sandbox: true`，所以这不是风格选择而是硬约束 |

窗口安全基线：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`。preload 经 `contextBridge` **只暴露能力函数**（目录选择、关窗落盘回执、界面缩放三件套、关于两件，见 §1.1 / §4.1 / §4.2），不暴露 fs / shell / ipcRenderer 原语；通道名在 `preload.cts` 里写字面量而非 import——沙箱 preload 只能 `require("electron")`。

**三处形状与通道名的守卫**：`AboutInfo` / `ZoomState` 在主进程、preload、client 三处各自声明（preload 是沙箱 CJS，只能 `require("electron")`；client 不依赖 desktop 包，也不该为此新增依赖），`desktop:*` 通道名在 `preload.cts` 与 `main.ts` 各写一遍——加字段 / 改通道时漏一处**不会报错**，只会让那一侧静默拿到 `undefined`，或直到打包态才撞 `No handler registered`（Windows 本机打包冒烟当前不可用，见 `build.md`「桌面版（electron-builder）」）。唯一守卫 = `packages/desktop/src/bridge-contract.test.ts`：只读源码文本，断言①三处 `AboutInfo` 键集相同；②三处 `ZoomState` 键集相同；③三处 `ZoomIntent` 字面量联合相同（preload 内联 / `zoom.ts` / client `desktop.ts`）；④`desktop:*` 字面量集合在 `preload.cts` 与 `main.ts` 相等；⑤`DesktopBridge` 方法名与 preload `exposeInMainWorld` 的顶层键相等；⑥`ipcMain.handle` ↔ `ipcRenderer.invoke`、`webContents.send` ↔ `ipcRenderer.on`、`ipcRenderer.send` ↔ `ipcMain.on` 三个方向的通道配对（`flush-request` / `flush-done` 在 `main.ts` 是常量，守卫必须先解析 `const` 再比对）。它不替代类型检查（`.test.ts` 不进 `pnpm typecheck`），只防跨进程双写漂移。

## 4. 原生能力边界

| 能力 | 处理 |
| :--- | :--- |
| 目录选择 | preload `pickDirectory()` → 主进程 `dialog.showOpenDialog({properties:['openDirectory']})`。client 侧**能力检测**（无该 API 则不渲染按钮），浏览器形态保留手输路径框 |
| 关窗前落盘 | 主进程拦 `win.close` → preload 转发的 `onFlushRequest(handler)` → 渲染侧保存后回执 `ok`；口径与失败分支见 §1.1。不暴露 `ipcRenderer` 原语 |
| 界面缩放 | preload `getZoomState()` / `setZoom(intent)` / `onZoomChanged(handler)` → 主进程 `setZoomFactor` + 写 `desktop.json`；只收**意图**（`"in"` / `"out"` / `"reset"` 白名单），**不收数字**，档位表与 clamp 留在主进程。可见性与控件口径见 §4.1 |
| 应用菜单 | 最小模板：Edit 角色（undo/redo/cut/copy/paste/selectAll）+ 视图（界面缩放三项，见 §4.1）+ reload + devtools（仅 dev）+ 打开书库目录 + 打开日志目录 + 帮助（版本行 + 检查更新… + 关于，见 §4.2）+ quit/close。**macOS 上不设菜单 ⇒ Cmd+C/V 失效**（输入框粘贴全废），菜单是刚需不是装饰 |
| 外链与导航 | `setWindowOpenHandler` → **一律 deny** + `shell.openExternal`；`will-navigate` 只放行同源 `http://127.0.0.1:<端口>`（含 SPA hash 变化），其余 `preventDefault` 后转外部浏览器；**非 http(s) 协议直接丢弃**（不调 openExternal）。参考资料页有 `target="_blank"` 外链，不拦就弹出无地址栏的怪窗口 |
| 导出下载（项目 zip / 小说文档 zip / 纯文本 TXT） | **零改动**：Electron 默认弹保存对话框（只有显式调 `setSavePath` 才会静默落盘）；三条导出共用同一 `<a download>` 管道，「目录选择」未做 |
| 不做 | 「在浏览器中打开」入口（web 能力由 CLI 形态承担）、API key 首配向导、托盘、多窗口、拖拽导入、`showDirectoryPicker`（Chromium 的 File System Access API 拿不到绝对路径，对「打开项目」无用） |

### 4.1 界面缩放（整站，2026-11）

桌面版提供**整站**缩放：Electron 的 layout zoom（`webContents.setZoomFactor`）——让 layout viewport 的 CSS px 变少、DPR 变大，语义与浏览器 `Ctrl/Cmd + =/-/0` 完全一致。**不是** `transform: scale`（不参与布局、会破 ProseMirror 命中测试与画布拖拽坐标），也**不改**任何 `--writing-*` 偏好（正文视觉字号仍由写作设置四档决定，缩放只是等比放大）。**浏览器形态不做任何事**：原生页面缩放已覆盖，我们拦键反而夺走无障碍能力。

| 项 | 决定 | 理由 |
| :--- | :--- | :--- |
| 档位 | `80 / 90 / 100 / 110 / 125 / 150 / 175 / 200`（%）—— `packages/desktop/src/zoom.ts` 的 `ZOOM_FACTORS` 是唯一定义处，本表是契约（改档位必须同步；`zoom.test.ts` 断言字面值） | 直接取 Chromium 自己的 `kPresetZoomFactors`（`components/zoom/page_zoom_constants.cc`）在 80%–200% 的那一段——没有理由发明第二套；靠近 100% 步长更细，200% 满足 WCAG 1.4.4「放大 200% 不丢内容」。⚠ 不要照抄 `1.2^level` 的连乘链（`0.83 / 1.2 / 1.44`）：那是 Electron 菜单 role 的 ±0.5 level 与 VS Code 整数 level 的工程产物，Chromium 自己的 UI 档位就是上面这张整齐表 |
| 键位 | `Ctrl/Cmd + =` 放大、`Ctrl/Cmd + -` 缩小、`Ctrl/Cmd + 0` 回 100%。判定在**主进程** `before-input-event`：`input.type === "keyDown"`、`input.key` ∈ `=` `+` `-` `0`（含小键盘 `NumpadAdd` / `NumpadSubtract` / `Numpad0`，按 `input.code` 兜住）、须 Ctrl 或 Cmd、非 Alt。**在可编辑区内同样生效**（与整栏快捷键的「可编辑区不抢键」相反：正文里按 `Ctrl+=` 没反应只会被当成坏了） | 按 `input.key` 判天生吃各键盘布局（德语 `+` 是不带 Shift 的独立键），且避开 Electron accelerator 的三个已知坑：`CommandOrControl+Plus` 曾整条不触发（electron#14742）、macOS 显示成 `Shift Cmd =`（#1507）、非美布局绑不上。**菜单项因此不挂 accelerator**（挂了会与 `before-input-event` 双触发） |
| 持久化 | `<userData>/desktop.json` 的可省键 `zoom`（factor 数值；缺失 / 不在阶梯上 → `1`），每次档位变化后原子写一次；写失败只落日志、不影响本次生效 | 缩放是长期偏好不是会话瞬态；`desktop.json` 已是桌面版唯一应用级载体。**写入只有一条管道**（`writeDesktopConfig`，入参只写调用方拥有的键，省略的键由 writer 从盘上读回携带，口径见 §4.3）⇒ 换书库与启动自愈都不必手动带 `zoom`，也就不会漏带 |
| 应用时机 | 建窗时 `show: false`；在 `did-finish-load` 里先 `setZoomFactor(zoom)`、再按需恢复窗口最大化（§4.3）、最后 `win.show()`（`did-fail-load` 也 show，避免加载失败时窗口永不出现）。缩放与 `show()` **每次加载都执行**（Chromium 每次导航都会把缩放重置）；最大化恢复只执行**一次** | 已实测（Electron 44.3.0，隐藏窗口探针）：① `loadURL` **之前**的 `setZoomFactor` 是**空操作**（读回仍 1）；② **每次导航都会把缩放重置回 100%**；③ `did-finish-load` 早于 `ready-to-show` ⇒ 「先重放再显示」用户看不到那一帧 100%。⚠ 不要写成「`loadURL` 前预热」。最大化是一次性恢复态，`did-finish-load` 在 reload / 后续导航时重复触发，用一次性标志隔开（不能只比 `isMaximized()`：用户还原后 reload 会以为自己还在最大化） | 已实测（Electron 44.3.0，隐藏窗口探针）：① `loadURL` **之前**的 `setZoomFactor` 是**空操作**（读回仍 1）；② **每次导航都会把缩放重置回 100%**（Chromium 按 host 记的缩放与渲染进程重建）；③ `did-finish-load` 早于 `ready-to-show` ⇒ 「先重放再显示」用户看不到那一帧 100%。**不要**把 `setZoomFactor` 写在 `loadURL` 前当作预热——它是死代码 |
| 入口 | 应用菜单「视图」：`放大` / `缩小` / `实际大小 · 125%`（第三项标签带当前百分比；到端点时对应项 `enabled: false`；每次档位变化重建一次菜单） | `Menu.setApplicationMenu` 是主进程内同步调用，**零 IPC**——菜单是主进程自己的事，不走通道 |
| 可见性（2026-11） | 三处同源：① 设置页「通用 → 界面缩放」卡常驻显示当前百分比（`aria-live="polite"` 的文本）；② 每次档位变化弹一条 toast（`界面缩放 125%`，`kind: info`，`key: "zoom"` ⇒ 连按只升级同一条、3s 自动消失）；③ 应用菜单第三项标签。**「快捷键」tab 不显示当前值**（纯说明页，见 `../ui/DESIGN-pages.md` 设置页「快捷键」区） | 原实现只有菜单标签，用快捷键改档后用户没有任何可见反馈（2026-11 用户反馈「没有一处显示缩放比例」）。toast 复用既有 `showToast(msg, kind, key)` 的同槽位升级语义，**零新组件**；不新建常驻底栏（会让全站布局让位，收益不匹配） |
| 设置页控制（2026-11） | 「通用 → 界面缩放」卡内 `− \| N% \| +` 步进（端点置灰）+「恢复 100%」（已在 100% 时置灰）。**client 不持档位表**：`percent / atMin / atMax / atDefault` 全部由主进程给（与菜单同一份端点判定），客户端代码里不出现 `80` / `200` 字面量 | 不引第二条档位真相源（数值单源）；步进与菜单同形，零新交互词汇，误触最多跨一档。8 档 `Segmented` 被否：仓内现役最大 5 项、antd 不换行，200% 窄屏（中栏 ≈320 CSS px）会截断——恰好在最需要它的场景失效 |
| 通道（2026-11） | 三个能力 / 三个通道：`desktop:get-zoom-state`（invoke，挂载读一次）/ `desktop:set-zoom`（invoke，只接受 `"in"` / `"out"` / `"reset"`）/ `desktop:zoom-changed`（主进程 → 渲染层推送，`applyZoom` 末尾统一发一次）。state = `{ percent, atMin, atMax, atDefault }` | 照抄 flush 那条既有样板（invoke + 主动推 + preload 返回注销函数）。**不收数字**：客户端传档位值等于把 clamp / 阶梯 / 写盘口径分叉到渲染层。⚠ 三个 handler 的注册点必须在 `await win.loadURL()` **之前**——`AppShell` 开机即订阅，晚注册会拿到 `No handler registered`（既有三条 handler 在 loadURL 之后注册，只因它们都等用户操作才会被调，不适用本条） |
| 与其它缩放面的关系 | 正文走写作设置四档（`--writing-font-size`）、画布走 xyflow 0.25–2 视口缩放（`CANVAS_MIN_ZOOM` / `CANVAS_MAX_ZOOM`）；**画布 LOD 阈值不随界面缩放改变**（`canvasLodLevel` 只读视口 zoom） | 三个缩放对象各有自己的键位、载体与语义，不互相解释；界面缩放不参与任何布局计算 |

**已知后果（有意，非缺陷）**：桌面断点 = `matchMedia("min-width: 1024px")`。默认窗口 1280px 下 125% 恰好 1024（仍桌形态），**150% 起 CSS 宽度 853 < 1024 ⇒ 三栏翻成窄屏抽屉形态**——与浏览器里按 `Ctrl+=` 的结果完全一致；窄屏形态本身全功能（抽屉 + 返回条已真机验证），不接受用「布局不许变」换掉 200% 可访问性。

**不做**（有意）：浏览器形态拦键（原生页面缩放已覆盖）、随界面缩放调整画布 LOD、「快捷键」tab 显示当前比例（它是纯说明页）、常驻底栏百分比（见上表「可见性」的理由）。

### 4.2 「关于」与版本更新说明（2026-11）

> 实现：`CHANGELOG.md` 的 `version` 一律**裸 semver**（头写 `## [vX.Y.Z]`，而 `app.getVersion()` 与 updater 的 `info.version` 是 `X.Y.Z`）——只有展示与 Release URL 才补 `v`；缺 `### Highlights` 的版本保留并给空数组（界面显示占位，不做硬门禁）；切段只用 `## [`，段头缺失的坏样本按上一段处理、不报错。

「帮助 → 关于」是**桌面版唯一**的应用信息面：应用名 + 版本 + 最近若干版本的更新要点 + 桌面环境块 + 「完整更新日志」外链。**浏览器形态没有这个入口**（菜单是桌面专属），但内容与渲染都在渲染层（见下「内容通道」）。

| 项 | 决定 | 理由 |
| :--- | :--- | :--- |
| 载体 | 应用内 `Dialog`（渲染层），**不用** `app.showAboutPanel()` | Electron 在 Windows 上的实现就是一只 Win32 消息框（`browser_win.cc` 的 `ShowAboutPanel`）：只认 `applicationName` / `applicationVersion` / `copyright` / `credits` 四个字段，纯文本、无链接、无滚动 ⇒ 承载不了更新要点。主流 Electron 应用同样自绘（VS Code 走应用内 HTML 对话框、Signal 走随包 `about.html` 独立窗口） |
| 内容通道 | **构建期**把 `CHANGELOG.md` **最近 `ABOUT_RELEASE_NOTE_LIMIT` 段（含当前版本）** 的 `### Highlights` 内联进 client 包（唯一解析点 = shared 的 `extractReleaseNotes`，由 client 的构建配置读仓库根文件后注入）；版本号与桌面环境块走 preload `getAboutInfo()` | 单一读取路径：dev 与打包同路，无 asar 新增资源、无「dev 态读仓库、打包态读 asar」的两条分叉。**版本号只有一个来源 = `app.getVersion()`**（与菜单里的 disabled 版本行同源），构建期**不注入**版本 ⇒ 两处不可能对不上 |
| 版本号口径 | 解析结果里的 `version` 一律是**裸 semver**（去掉 `## [vX.Y.Z]` 的 `v`），与 `app.getVersion()` / electron-updater 的 `info.version` 同形；**只有展示与 URL 时补 `v`**（`releaseTagUrl` 负责后一半） | 同一份数据被三处消费（当前版本判定 / 版本头展示 / Release 外链），不归一就会出现「当前版本永不展开」与「Release 页 404」这类静默错 |
| 版本范围 | 最近 `ABOUT_RELEASE_NOTE_LIMIT` 段（含当前版本）；当前版本默认展开、其余折叠；缺 `### Highlights` 的版本显示一行占位（不回落工程向正文） | 桌面更新天然跨版本（真机记录有 0.0.44 → 0.0.48 的连跳），只给当前版本会漏掉中间版本的要点；构建期多切几段是零运行时代价，且**不需要任何本地状态**（不做「已见版本」记忆） |
| 文案来源 | `CHANGELOG.md` 每个版本段的说明节 `### Highlights`（2–5 条**纯文本**短句，不用 markdown 强调语法）；同一段也是 GitHub Release 正文 | 单源：一条条目同时进 Release 页首屏与关于弹窗；工程向的 Added / Changed 正文不进用户视野。**纯文本**是为了不把渲染器拖进这个面（按行渲染即可，`**` / 反引号会原样显示，纪律写在 `CHANGELOG.md` 头部） |
| 打开通道 | 菜单项 → `desktop:open-about` 推送 → 渲染层订阅后打开弹窗（同 `onZoomChanged` 的推送样板）；窗口未就绪时丢弃这一次点击 | 菜单是主进程自己的事，渲染层只是订阅者；不为此新增路由或 URL 状态 |
| 更新提示联动 | 「新版本 vX 已下载」原生对话框三枚按钮：立即重启安装 / **查看更新说明** / 稍后（默认与 Esc 仍是「稍后」）；选「查看更新说明」→ 外部浏览器打开该 tag 的 Release 页（`.../releases/tag/vX.Y.Z`）。看完回到应用后，**再点一次「检查更新…」会从缓存秒回并重新弹安装框**（手动路径的既有行为），不另开第二次入口 | 用户问「这次改了什么」的时刻就是这一刻；**不**把 feed 里的 HTML 转纯文本塞进消息框（长文案撑爆网格框），也**不**为此新增「已见版本」状态。外链必须走 `main.ts` 的同一条 `openExternal`（协议白名单 + 日志），不在 `updater.ts` 里直调 `shell.openExternal` |
| 完整更新日志 | 外链目标 = `.../releases`（**不是** `blob/main/CHANGELOG.md`） | CHANGELOG 即 Release 正文（`release.yml` 从它建 Release），给用户看的应该是带标题与日期的发布页，而不是一份 1521 行的工程日志 |
| 不做（有意） | 更新后首次启动自动弹 What's new、`app.showAboutPanel()`、关于里的版本历史搜索 / 过滤 / 复制诊断 | 自动弹需要本地「已见版本」状态，与「最近 N 版」列表重叠；原生面板见「载体」；其余是未被要求的能力（优先做成一行文本而不是控件） |

**首日内容（交付时的必做事）**：上线那个版本必须把 `CHANGELOG.md` 里**最近 `ABOUT_RELEASE_NOTE_LIMIT` 个已发布版本**的 `### Highlights` 补齐（补写历史段只改仓库内文本，不会回头改已发布的 GitHub Release 正文）——否则关于页首屏是「1 段要点 + N−1 段占位」，把「最近更新」这段的收益归零。之后的纪律由 `CHANGELOG.md` 头部承担（每版必写）。

### 4.3 窗口几何记忆（2026-12）

> 实现：`before-quit` 在系统关机 / 重启时**不发**，故 `blur` 与关窗前各补写一次几何；关窗补写挂在**独立**的 `close` 监听上（flush 通道那个在「服务端已关闭」与用户「留在这里」两处会提前返回）。越界兜底按「完全落屏内 → 夹宽高再夹位置 / 跨屏或溢出 → 只要求可见交集 ≥ 抓取下限 / 交集不足 → 主屏居中 + 默认尺寸」三支——双屏拉通是正常用法，一律夹进单屏会把窗口越改越小。

启动时恢复上次的**尺寸 / 位置 / 最大化**状态。此前建窗只写死默认尺寸、几何从不落盘 ⇒ 每次重开都回到默认大小与居中位置（最大化用户同样回默认）。

| 项 | 决定 | 理由 |
| :--- | :--- | :--- |
| 记什么 | `x` / `y` / `width` / `height` / `maximized` 五项；**不记全屏** | 单窗口写作应用几乎不用全屏，而全屏恢复要连 `display.id` 一起存并做多屏回落（VS Code 那段代码的复杂度主要在此）；收益不匹配 |
| 载体 | `<userData>/desktop.json` 的**可省键** `window`（缺省 = 从未存过 ⇒ 默认尺寸居中） | 桌面版唯一应用级载体（§2）；不另起 `window-state.json`——那会在同一目录制造第二份真相源 |
| 写入契约 | `writeDesktopConfig` 的入参只写调用方拥有的键（`projectRoot` 必填，`zoom` / `window` 可省），**省略的键由 writer 从盘上读回携带**；盘上文件读不出时未提供的键回落缺省 | 「改缩放」那段代码里不再出现 `window`、「窗口落盘」那段里不出现 `zoom` ⇒ 「漏带键 = 静默重置」在**结构上**不可能发生；比「必填键 + 编译器逼问」更强的是**调用方根本不需要知道别的键** |
| 几何读取 | 一律 `getNormalBounds()`；只在 `isNormal()`（非最大化 / 非最小化 / 非全屏）时更新内存几何；坐标 `Math.round()` | 官方说明：任何状态下 `getNormalBounds()` 都返回 normal 几何；`isNormal()` 是最省事的「此刻几何可信」判据（最小化时不会拿异常值覆盖）；Electron 不喜欢非整数坐标 |
| 落盘时机 | `resize` / `move` / `resized` → 内存更新 + 防抖落盘；`maximize` / `unmaximize` **立写**；`blur` 与关窗前各补写一次；**值未变不写盘** | 官方 NOTE：`before-quit` 在系统关机 / 重启时**不发** ⇒ 不能只靠退出路径；最大化是离散状态，防抖会让「最大化后马上关」丢状态；两处补写都带「值未变跳过」，正常使用不增加写盘次数，只为崩溃 / 强杀 / 系统重启兜底。⚠ 关窗补写必须挂**独立的 `close` 监听**：flush 通道那个监听在「服务端已主动关闭」与用户选「留在这里」两处都会提前返回，把补写吞掉（`preventDefault` 不影响同事件的其他监听） |
| 越界兜底 | 目标屏 = `screen.getDisplayMatching(存的几何)`，然后三支：①**完全落在**该屏 `workArea` 内 → 只把宽高夹到 `[最小尺寸, workArea]`，再按夹后的宽高重新夹一次 `x` / `y`（宽度被抬到最小尺寸时右边缘会溢出）；②**跨屏或溢出**该屏 → 不挪位置、不缩尺寸（只把宽高抬到不小于最小尺寸），只要求与目标屏的交集 ≥ 可抓阈值；③交集不足 → 丢弃存储值，回落「主屏 `workArea` 居中 + 默认尺寸（再夹进 `workArea`）」 | ①处理分辨率 / 缩放变小；②双屏拉通是**正常用法**，一律夹进单屏就是每次启动把窗口压小（修 bug 修出回归）；③副屏被拔时存的坐标可能落在已不存在的坐标系里（多屏坐标可为负），必须能救回来 |
| 数据源 | `screen.getAllDisplays()` 的 **`workArea`**（扣任务栏 / dock），不用 `bounds` | 用 `bounds` 会让恢复后的窗口压在任务栏下面；`screen` 只能在 `ready` 之后用，而建窗本来就在 `whenReady` 里 |
| 恢复次序 | 与界面缩放共用 `did-finish-load`：`setZoomFactor(zoom)` → 若存的是最大化则 `maximize()` → `show()` | `maximize()` **会顺带显示还没显示的窗口**（官方原文）⇒ 放在 `loadURL` 之前或 `show: false` 期间调用，用户会先看到一帧 100% 缩放的窗口，缩放重放就白做了 |
| 不做（有意） | 全屏记忆、「重置窗口大小与位置」入口、暴露给渲染层的窗口状态能力 | 夹逼已保证窗口永远抓得到（≥ 可抓阈值）；重置入口还带一组新语义（是否同时清最大化、清完再最大化算不算新状态），为低频操作不划算；渲染层不需要知道窗口多大 |

**数值（契约；常量单源 = `packages/desktop/src/window-state.ts`，改值必须同步本表并更新 `window-state.test.ts` 的字面值断言）**：

| 数值 | 值 | 理由 |
| :--- | :--- | :--- |
| 默认尺寸 | `1280 × 860` | 与既有观感一致；只在首启 / 配置损坏 / 交集不足时用 |
| 最小尺寸 | `960 × 640` | 界面缩放改变的是 CSS px 而不是窗口 DIP 尺寸（§4.1）⇒ `minWidth` **不能**用来保证「桌面三栏形态」（1024 DIP 的窗口在 125% 缩放下已只有 819 CSS px）。它唯一能保护的是「窄屏形态没被压烂」，故按「100% 缩放下落在窄屏形态但功能完整、80% 缩放下回到桌面形态」给，不对齐 1024 断点。⚠ **两处必须自己夹**：恢复值要夹到不小于最小尺寸（官方注明 `minWidth`/`minHeight` 只约束用户手动拖动、不阻止代码 `setBounds` 出格），而建窗时的 `minWidth`/`minHeight` 还要按目标屏 `workArea` 再夹一次（800×600 的小屏上 960 的下限会把窗口顶出屏外） |
| 可抓阈值 | 横 ≥ `160`、纵 ≥ `120`（DIP） | 只要保证标题栏与窗口边框抓得到；对齐单边 128px 那一档的工程惯例（VS Code 用 128px 单边） |
| 防抖 | `600ms` | 落盘是 tmp + rename 的原子写，比非原子实现可以更省；600ms 内用户无感，拖动时的写盘次数压到个位数 |

**已知边界（有意，非缺陷）**：① 窗口被拖成「只有边缘一条露在屏上」按 ②支是**合法状态**，重启后依旧如此——用户能自己拖回来，且不做重置入口（见上表「不做」）；② 两个实例同时跑（单实例锁见 §1）时各自写 `window`，最后写的赢；③ 跨不同 `scaleFactor` 的显示器移动窗口时 Electron 是否补发 `resize` **官方文档未提**，故不当作事实写；几何本来就取 `getNormalBounds()`，不依赖那条事件；④ **服务端已被主动关闭时不写**（换书库与更新安装都是「先 `closeServer()` 再退出」）：那两条路径上内存里的书库路径已不是将要生效的那一份，补写会把 `projectRoot` 覆回旧值——宁丢最后 600ms 的几何，不可丢换书库。

**窗口标题**：不设 `BrowserWindow.title`，跟随渲染层 `document.title`（「书名 · 页名或章名」；派生单源 = `packages/client/src/lib/document-title.ts`）。菜单 / 更新对话框的标题仍由主进程给（它们不是窗口标题）。

## 5. 打包与发布

- **工具**：electron-builder（多平台安装包格式开箱即用）+ `pnpm deploy --prod` 生成扁平部署目录（pnpm 符号链接树会让打包器漏收 `@whispering233/*` workspace 依赖）。兜底方案 = esbuild 把主进程与 workspace 依赖 bundle 成单文件 + better-sqlite3 external + 手工拷 `.node`。
  - **`--legacy` 已不需要（pnpm 12 起）**：pnpm 11 默认拒结非 injected workspace 的 deploy（`ERR_PNPM_DEPLOY_NONINJECTED_WORKSPACE`），12.2+ 的默认实现把链接的 workspace 依赖改写成 `file:` 写入专用 deploy lockfile——升级后 `pack.mjs` 已去担此 flag，且打包产物经实测可用（窗口 + preload + 建库全通）。若将来被要求降回 pnpm 11，需重新加回。
  - **`electron-builder` 需显式 `linux.executableName`（实测）**：应用目录 package.json 的 name 带 scope（`@whispering233/...`）→ 推导出的可执行名含 `@`，AppImage 工具链拒收（仅允许字母/数字/`-`/`_`/`.`/空格）。另需 `npmRebuild: false`（N-API 模块无需针对 Electron 重编译）。
- **原生模块**：`asarUnpack` 放 `**/*.node`。better-sqlite3 v13 是 N-API（`NAPI_VERSION=10`）+ 预编译 8 平台 `.node`，在 Electron 44.3.0（内置 Node 24.18.1）**免 rebuild 直接可用**——已实测（dev 态与打包态各建库一次）。
- **平台矩阵（2026-09 定）**：**本地只打 Linux 包测试**（`pnpm desktop:dist` → AppImage）；**Windows 包由 CI 出**（nsis，唯一的自动出包平台）；macOS（dmg）暂不做——无 mac 环境可验。将来有真实用户需求再恢复三平台 matrix（`desktop.yml` 里两个平台项已注释保留）。Windows 本地交叉构建需 Wine（electron-builder 官方口径），本仓不往开发机装该依赖。
- **签名**：首版不做（macOS 首次需右键打开、Windows 有 SmartScreen 提示，README 写明）。触发条件 = 用户量起来或 SmartScreen 提示成为反馈主题（**不再是「上自动更新」**——Windows 更新已在未签名下跑通，信任锚与安全边界见 §5.2）。
- **自动更新**：**Windows 安装态已启用**（electron-updater 6.8.9 + GitHub Releases；macOS 仍受签名阻塞）——时机/反馈/安装口径与安全边界见 §5.2。
- **CI**：`.github/workflows/desktop.yml`，与 `publish.yml` 同触发（push `v*` tag），**只跑 windows-latest**，产物挂到该 tag 的 GitHub Release（并额外上传 CI artifact 供本地下载验）。发布纪律见 `build.md`。
- **版本号**：与根 `version` 同源，同一 tag 同时产 npm 包与桌面安装包。

## 5.1 卸载时的数据清理（Windows NSIS）

卸载器默认只删程序文件，书库与 `<userData>` 都留在盘上。`packages/desktop/build/installer.nsh` 的 `customUnInstall` 在卸载前问一次「是否同时清除使用数据」，**默认「否」**（保留，便于重装续用）；选「是」则删 `<文档>/AI Editor`、`<主目录>/AI Editor`、`<userData>\AI Editor`。

**删除前提 = 应用签名文件（安全约束，不可省）**：书库目录名 `AI Editor` 是通用名，用户完全可能早就自己建过同名目录放别的东西——无差别 `RMDir /r` 就是**不可恢复的误删**。因此应用每次启动会在书库下幂等写 `.ai-editor/library.json`（`config.ts` 的 `writeLibraryMarker`，内容 `{ app: "ai-editor", createdAt }`），**卸载器只删带这个文件的目录**；同名但无签名的目录一律跳过（提示文案里写明判断依据）。`<userData>` 的存在性检查用 `desktop.json`（同样是本应用写的）。

**已知取舍（有意，非缺陷）**：卸载器**不解析 `desktop.json`** 去精确定位自定义书库——NSIS 读 UTF-8 JSON 有编码坑、用 PowerShell 回传中文路径同样不稳；改为扫默认候选位置，**自定义位置的书库不会被自动删**，提示文案里明确告知（应用内 设置 → 通用 → 书库位置 可见真实路径）。若将来要做精确定位，正解是应用额外写一份 UTF-16LE 路径镜像供 NSIS 读，而不是在卸载器里解析 JSON。

**⚠ 升级路径不是卸载（v0.0.45 修的缺陷，不得回退此守卫）**：安装器覆盖安装前会用 `/S /KEEP_APP_DATA --updated _?=$INSTDIR` 调**旧版卸载器**先清程序文件（`templates/nsis/include/installUtil.nsh`），此时 `customUnInstall` 同样会被执行——v0.0.44 的脚本无条件弹「是否清除使用数据」（`MessageBox` 在 `/S` 静默模式下照样弹），真机表现为**升级时冒出清除数据询问框**，用户若点「是」则书库与 `%APPDATA%\AI Editor` 被删（不可恢复）。

**不变式**：`customUnInstall` 开头必须以 `${isUpdated}`（升级内部调用）或 `${Silent}`（脚本化静默卸载）直接 `Return`——不弹框、不删用户数据、**也不清安装器缓存**（升级时 `%LOCALAPPDATA%\<name>-updater\pending\` 里正躺着正在执行的待装包，且新安装会自己刷新缓存；缓存清理只属用户主动卸载）。`${isUpdated}` 由 `NsisScriptGenerator.flags(["updated", …])` 生成（查命令行里的 `--updated`），上游自己的数据清理也是用 `${ifNot} ${isUpdated}` 护住的（`uninstaller.nsh`）。

**过渡注意（历史，已过去）**：v0.0.44 及更早的卸载器没有这层守卫，所以从那些版本升级时会弹一次清除数据框（旧卸载器已在用户机器上、**无法远程修补**）；自 v0.0.45 起不再弹。真机已验证（2026-09-16：v0.0.46 → v0.0.47 升级全程无该框）。

macOS 无卸载器（拖废纸篓即卸）→ 本机制只对 Windows 生效；将来若需跨平台的「清除数据」，应做成应用内入口（设置页）。

**安装器缓存副本的清理**：`%LOCALAPPDATA%\<name>-updater\installer.exe`（约 130MB）是 electron-builder 的 NSIS 安装器安装时写出的**自身副本**（供差分更新 / `quitAndInstall`，v0.0.44 起被自动更新真正使用），属**程序文件而非用户数据** → 卸载时**无条件清理**（上游默认卸载器不删它，electron-builder#9505）。该目录名派生自包名（`sanitizeFileName(name).toLowerCase() + "-updater"`，**无配置项可覆盖**），因此 desktop 包**有意不带 scope**（`ai-editor-desktop`）——带 scope 会得到 `@whispering233ai-editor-desktop-updater` 这种拼音式怪名；卸载器同时清带 scope 的旧名残留。

### 5.2 自动更新（Windows 安装态，v0.0.44 起）

**形态**：electron-updater（**6.8.9 exact pin**，与 electron-builder 26 同线；7.x 改了 `quitAndInstall` 签名与 `autoInstallEvent` 语义，**不要混用**）+ GitHub Releases（仓库 public ⇒ **app 内不塞任何 token**，更新器走 `/releases/latest` 不碰 API 配额）。只对 **Windows NSIS 安装态**生效：主进程侧 `process.platform === "win32"` 守卫，其他平台不出包也不检查（将来真发 Linux/macOS 更新时另立卡，不在本机制的假定范围内）。

| 项 | 决定 | 理由 |
| :--- | :--- | :--- |
| 检查时机 | 启动后异步一次（不阻塞窗口）+ 菜单「帮助 → 检查更新…」；**无定时器** | 关窗即退出、无托盘驻留，定时检查在真实使用里几乎不触发 |
| 自动路径反馈 | 全静默；下载完成才弹原生对话框（三枚按钮：立即重启安装 / 查看更新说明 / 稍后，口径见 §4.2） | 网络抖动不该打扰写作；GUI 用户排障看日志 |
| 手动路径反馈 | 必有应答且**只弹一个框**：已是最新 vX / 新版本已下载 + 安装按钮（＋「查看更新说明」，见 §4.2）/ 检查失败（附日志路径）；仅当下载确实耗时（秒级判定窗口）时才先给一句「正在后台下载…」 | 用户主动点了却没反应 = 像坏了；反之弹两个框（「正在下载」+「已下载」）是 v0.0.44 真机实测的缺陷 |
| 安装时机 | **只在用户确认后安装**（`autoInstallOnAppQuit = false`）；对话框默认按钮与 Esc 都是「稍后」 | 退出时静默替换撞上游 #7807（Windows 关机/注销杀掉安装器 ⇒ 卸载了没装回），这类故障用户自己修不了 |
| 安装步骤 | 先 `await closeServer()`（收敛 WAL/备份调度，同「切换书库」姿势）→ `quitAndInstall(true, true)`（静默 + 装完拉起应用） | 不在退出中途丢数据；重启后端口与 `localStorage` 偏好不变 |
| 差分更新 | 保持默认开启；要求**每个 Release 三资产齐全** | 零代码；缺旧版 blockmap 只损失那一次带宽（自动回退全量下载） |
| 版本可见性 | 菜单「帮助」两处：`AI Editor vX.Y.Z`（disabled，一眼可见）+「关于」（完整信息面，见 §4.2）。版本号两处同源 = `app.getVersion()` | 升级验证时不必点开弹窗就能确认版本；颜色 / 图标 / 环境信息进「关于」 |
| 签名 | 仍不签名 | electron-updater 在 `app-update.yml` 无 `publisherName` 时**跳过** Authenticode 校验；强制签名的是 macOS，而 macOS 不出包 |

**三条硬约定**：① 提示与安装只在 `update-downloaded` 之后（下载期间不打扰用户）；② 安装前必须先 `await closeServer()`——安装器要替换正在运行的程序文件；③ **手动检查期间对话框由手动流程独占**（`manualCheckInFlight`），事件路径不弹框——否则真机实测会出现「正在后台下载」+「已下载」两个框（差分 0 字节时几乎是瞬间叠在一起）。

**信任锚与安全边界（未签名 + GitHub Releases）**：可执行文件的可信性 = GitHub Releases 的 TLS + 仓库写权限（2FA）+ `latest.yml` 里的 sha512。**sha512 与安装包同源**：挡得住下载损坏/中间人，**挡不住 Release 被篡改**；用户侧 SmartScreen 提示依旧（与首版一致，不新增问题）。消除这条边界的唯一办法 = 代码签名（触发条件见 §9）。

**首次升级路径（不可自动化的一跳）**：第一个带更新能力的版本**必须手动下载安装一次**——老版本里没有更新器。README / CHANGELOG 要写明，否则用户会以为「早该自动升上来」。

**发布侧前置**：每个 Release 必须同时挂 `AI-Editor-<v>-win-x64.exe` + `latest.yml` + `<同名>.exe.blockmap`。**资产名不得含空格**——自动更新要求「磁盘文件名 = 上传后的资产名 = `latest.yml` 里的 `url`」**逐字一致**：GitHub 上传会把空格换成**点**（v0.0.43 实测资产名 = `AI.Editor-0.0.43-win-x64.exe`），而 electron-builder 写进 `latest.yml` 的是把空格换成**短横**的名字，更新器又按 yml 的 `url` 直拼 `/releases/download/<tag>/<名>`（`GitHubProvider.resolveFiles`，**不做资产清单回退**）⇒ 差一个字符就 404、更新全断。因此 `win.artifactName` / `linux.artifactName` / `mac.artifactName` 固定为无空格的 `AI-Editor-…`（macOS 暂不出包，但配置不得留空格——恢复出包时不用再修）。**缺 `latest.yml` ⇒ 所有旧版的检查更新直接失败**（`ERR_UPDATER_CHANNEL_FILE_NOT_FOUND`）；缺 blockmap 只影响带宽。electron-builder 只负责产出这三样与包内 `resources/app-update.yml`（`electron-builder.yml` 的 `publish` 段是这两份元数据的前提），**上传唯一路径仍是 `softprops/action-gh-release`**，`pack.mjs` 显式传 `--publish never` 防两条上传路径打架（CI 也没有 GH_TOKEN 可交给 electron-builder）。完整发布纪律见 `build.md`。

**验证状态（真机，2026-09-16/17）**：连续五跳升级全部成功——v0.0.44→0.0.45（差分 2%）、v0.0.44→0.0.46（1%）、v0.0.46→影子 0.0.47（同载荷，验「无清除数据框」与单框逻辑）、v0.0.46→0.0.47（1%）、v0.0.47→0.0.48（2%，98 个变更块 / 2,115 KB of 132,598 KB）。共同结论：差分下载真的生效（不是全量）、`--updated,/S,--force-run` 静默安装成功、应用自动拉起、版本号确实变化（日志 `Update for version 0.0.48 is not available`）、v0.0.45 起全程无清除数据框；下载时旧缓存 sha512 不匹配会自愈（`Directory for cached update will be cleaned`）。**代码新旧的可靠指纹**：旧代码会打 `disableWebInstaller is set to false …`，v0.0.45+ 不应出现。未专门观测：安装时是否弹 UAC、对话框 Esc/Enter 语义（真机顺手验，见 `build.md`「只能人工验的清单」）。

**差分 base 的位置**：`%LOCALAPPDATA%\ai-editor-desktop-updater\installer.exe`（安装器安装时写出的自身副本）。卸载会清掉它（§5.1）⇒ 卸载后重装的第一次更新回退全量下载，无功能影响。⚠ **差分失败会自动回退全量**（日志形如 `Cannot download differentially, fallback to full download: sha512 checksum mismatch`）——这是上游的设计回退，不是故障；根因是 base 与当前已装版本不一致（中间做过同版本重装 / 卸载清了缓存 / 影子实验）。诊断差分是否真的生效：看 `To download: … KB (N%)` 的比例与 `File has … changed blocks`。

**网络路径（排障口径）**：更新请求走 **Electron 的 `net` 模块**（Chromium 网络栈，跟随系统代理），**不经过** server 侧安装的 undici dispatcher（那是 Node 出站 HTTP 的路径）——两者排障不能混为一谈。实测：网络直连 GitHub 不稳时，自动检查会静默失败（只落日志）。**这是已知缺口**：用户既看不到失败、也永远收不到更新（只有手动点检查才会看到提示）；触发条件 = 出现「版本一直不更新」类反馈，届时在菜单项旁加状态标识或连续失败 N 次后提示一次。

**不做**（有意）：设置页内嵌更新面板（要扩 `DesktopBridge` + client UI）、**更新后首次启动自动弹 What's new**（要新增本地「已见版本」状态，与 §4.2 的「最近 N 版」列表重叠）、灰度 staging、macOS/Linux 自动更新、静默自动安装。**触发重评**：内嵌面板 = 用户反馈找不到检查入口或要看下载进度；灰度 = 需要先给部分人验版本（⚠ 届时 beta 版 Release **必须勾 prerelease**，否则 `/releases/latest` 会把 beta 推给所有正式用户）；macOS/Linux 自动更新 = 相应平台恢复出包（macOS 另需签名与公证，是 electron-updater 的硬前置）；静默自动安装 = 不做。

### 5.3 应用图标（2026-09 起有品牌图标）

**单源 = `packages/client/public/brand-icon.svg`**（与 favicon 同一个文件——有意不复制第二份：图标迭代时两处必须一致，双份必然漂移）。它由 client 侧服务，桌面侧在 `electron-builder.yml` 的 `linux` / `win` / `mac` **三段里各写一行** `icon: "../client/public/brand-icon.svg"`；`resolveIcon` 的查找根包含 `projectDir`（= `packages/desktop`，`pack.mjs` 就是在该目录调 electron-builder），因此该相对路径可解析。

（顶层 `icon` 也可用——`PlatformSpecificBuildOptions` 里有 `readonly icon?: string | null`，`Configuration` 继承它，`config.icon` 确实是 Linux 取值链的末位；本仓选按平台写只是为了三平台意图一目了然，不代表顶层写法无效。）

**转换是自动的**：Windows → `icon.ico`、macOS → `icon.icns`、Linux → **SVG 直接进 scalable 目录**（`app-builder-lib/out/util/iconConverter.js` 的 `doConvertIcon` 对 `set` 格式的 `.svg` 有直通分支，不栅格化）。实测（2026-09，AppImage）：包内只有 `usr/share/icons/hicolor/scalable/apps/ai-editor.svg`（逐字节 = 源文件）、`.DirIcon` 是指向它的符号链接，**不再有任何 PNG 尺寸集**；`.desktop` 的 `Icon=ai-editor` 经 XDG 解析到该 SVG。

**Linux 桌面身份（`desktopName` + `linux.syncDesktopName`，2026-09）**：图标之外，`.desktop` 还带着「这个包是哪只应用」的身份值——`app_id`（Wayland）/ `WM_CLASS`（X11）取自**应用 package.json 的 `desktopName`**（Electron 44 起支持 `app.setDesktopName()` 同名 package.json 字段），而 `electron-builder` 的 `.desktop` **文件名**默认取 `executableName`、`StartupWMClass` 在 `desktopName` 缺失时回退 `productName`——三处各自取值会分叉（旧状态：文件名/真实 WM_CLASS = `ai-editor`、`StartupWMClass` = `AI Editor`）。现取值：`desktopName: "com.whispering233.ai-editor"`（与 `appId` 同值）+ `linux.syncDesktopName: true`（`.desktop` 文件名改为 `desktopName`，builder 27 起默认开启）⇒ **文件名 / `StartupWMClass` / 真实 WM_CLASS 三处同值**。实测（2026-09，AppImage 解包 + WSLg 上 `xprop WM_CLASS`）：包内 `com.whispering233.ai-editor.desktop`（`StartupWMClass=com.whispering233.ai-editor`、`Icon=ai-editor`）与窗口 `("com.whispering233.ai-editor" "com.whispering233.ai-editor")` 一致。**为什么必须设**：`xdg-desktop-portal` 1.21+ 与 GNOME 50 用该身份把 app 解析到 `.desktop` 文件，解析不到就**静默**拒 portal 请求（`globalShortcut` 一类）——`appId` 只覆盖 Windows / macOS 的应用标识，Linux 侧没有替代品。⚠ `desktopName` 必须随应用 package.json 进包（`pnpm deploy` 落 `.deploy/app`，再进 `app.asar`）——改完要在解包里核一遍该字段（`typecheck` 看不到）。

约束与坑（读 `app-builder-lib` 26.15.3 源码 + 实际打包确认，不是推测）：

- **SVG 源仅在做 ico/icns 时经外部工具集栅格化（1024px）**；尺寸校验只对 PNG 源生效（win ≥ 256 / mac ≥ 512）。因此**不需要**在仓里存预生成的 PNG/ICO/ICNS——`buildSourceCandidates` 收 `.svg`。
- **联网只发生在 win/mac 转换**：工具集 `icons@1.1.0` 按需从 `electron-builder-binaries` 下载（`out/toolsets/icons.js` 的 `downloadBuilderToolset`）；**Linux 打包不触发它**（SVG 对 `set` 格式直通），所以本地 Linux 冒烟与 CI 出 Windows 包的风险面不同——**ico/icns 转换的真实产物只能在 CI 出包时复核**。
- **负控制不能只删一段**：Linux 的图标源取值链是 `linux.icon ?? mac.icon ?? config.icon`（`out/targets/LinuxTargetHelper.js` 的 `computeDesktopIcons`）⇒ 只删 `linux.icon` 而留另外两处，包内依然是品牌图，会得出「接不接都一样」的错误结论。有效负控制 = 三处全删（或让 `linux.icon` 指向哨兵文件）。
- **改图标 / 打包身份后必须重新打包并核对产物**（AppImage 解包看 `hicolor/` 与 `.DirIcon`、`.desktop` 的文件名与 `StartupWMClass`、`app.asar` 里的 `desktopName`、真实窗口 WM_CLASS / Windows 安装包）：`typecheck` 与「构建成功」都不代表图标被采纳（图标缺失时 builder 只打一条 warn `reason=application icon is not set`、照用 Electron 默认图标——这正是 v0.0.56 及之前的状态；`desktopName` 缺失同样只打一条 warn、`.desktop` 照生成）。
- **图形口径**（负形、无滤镜/渐变、圆角与安全区、favicon 同一形态）见 `docs/ui/DESIGN-layout-components.md` 的 `app-mark` 条目；本文件只管资产位置与打包链路。
- **已知兼容性口径（有意接受）**：Linux 包只带 SVG 图标；不支持 `hicolor/scalable` 的老 launcher / 第三方 AppImage 集成可能不显示品牌图标（回落默认）。**触发再处理的条件** = 真有 Linux 用户报图标不显示，那时才补一份栅格 PNG（而不是现在预先维护两套资产）。

## 6. 客户端契约增量（唯一改动）

- 设置页新增二级 tab「**通用**」（位置最前：通用 → AI 模型 → 高级 → 项目规则 → 备份 → 快捷键），首项「**界面缩放**」卡（见下），其后「书库位置」= 当前创作根路径（只读文本）+「更改…」按钮（`button-default`）+ 一句说明（更改后需重启应用）。**仅桌面版渲染**（能力检测），浏览器形态该 tab 不出现。
- 「通用」→「界面缩放」卡：`− \| N% \| +` 步进（端点置灰）+「恢复 100%」（已在 100% 时置灰）+ 一句说明；每次档位变化另弹一条 `key: "zoom"` 的 toast。读 / 设 / 收变更各一个 preload 能力，口径见 §4.1。
- 书架页「打开其他路径」保留手输框，桌面版在其右侧多一个「浏览…」按钮（`button-default`）。
- 设置页「快捷键」清单新增三条**桌面专属**的界面缩放条目（`Ctrl/Cmd + =` / `-` / `0`）：条目带 `desktopOnly`，渲染时按 `desktopBridge()` 非空过滤，浏览器形态不出现。键位判定在主进程，**渲染层不拦这三组键**（见 `§4.1`）。
- 「关于」弹窗（见 §4.2）：外壳层订阅一条菜单推送即打开，内容 = 应用名 / 版本（来自 `getAboutInfo()`）/ 最近 N 段 `### Highlights`（构建期内联）/ 桌面环境块（Electron · Chromium · Node、书库位置、日志路径）/「完整更新日志」外链。**不在设置页给第二入口**，也不做「首次启动/更新后自动弹」——浏览器形态因此没有关于入口。契约见 `../ui/DESIGN-layout-components.md` 的 `about-dialog`。

以上都不新增视觉语言：复用 `card` / `caption-text` / `button-default` / `input`，见 `docs/ui/DESIGN-layout-components.md`。

## 7. 已验证结论（K0 打包 spike，2026-09 实测）

三条假设均已在 Linux x64 + Electron 44.3.0 上跑通（`pnpm --filter ai-editor-desktop dist` 一键出 AppImage）：

1. **better-sqlite3 免 rebuild** ✓：Electron 44.3.0 内置 Node 24.18.1 ≥ Node-API 10 门槛（Node 22.14），N-API 预编译 `.node` 直接 load——开发态与打包态各建库一次（`data.db` + 表结构正确），未做任何 electron-rebuild。
2. **`pnpm deploy` 能收集 workspace 依赖** ✓：`.deploy/app` 自包含（`node_modules/.pnpm` 在目标目录内、无 electron/typescript 泄漏），打包产物 `resources/app.asar.unpacked` 内含 `better-sqlite3/prebuilds/linux-x64.node`。
3. **打包产物能起界面** ✓：`release/linux-unpacked/ai-editor` 启动后 server 监听、窗口加载 `http://127.0.0.1:3456/`（React 挂载出书架页 UI），CDP 读到 `window.aiEditorDesktop = { ready: true }`（**沙箱 preload 的 CJS 产物加载成功**），并经 HTTP 建成项目。

**顺带修掉的真实缺陷**（桌面版暴露的）：server 的 bin 自检 `realpathSync(process.argv[1])` 在 Electron 主进程里收到命令行开关（`--no-sandbox`）→ 抛 ENOENT 打挂整个主进程。现改为 try/catch 包裹、解析失败即判否（bin 语义不变）。

**平台覆盖**：Linux（AppImage）已在本机实测（打包 + 启动 + 建库 + 窗口）；**Windows（NSIS）由 CI 产出并已真机闭环**（`.github/workflows/desktop.yml` 只跑 `windows-latest`，升级链路验证见 §5.2）；macOS（dmg）**暂不做**（无 mac 环境可验，`desktop.yml` 的 matrix 项已注释保留）。

## 8. 与既有形态的关系

| 形态 | 启动 | 创作根来源 | 凭据 | 分发 |
| :--- | :--- | :--- | :--- | :--- |
| 桌面版 | 双击安装包 | `desktop.json`（首次启动选择） | 本机 pi 配置目录（两种形态同一份） | GitHub Releases 安装包 |
| CLI/npm 版 | `npx ai-editor [目录]` | 启动参数（缺省 `cwd`） | 本机 pi 配置目录（两种形态同一份） | npm（`publish.yml`） |

- 两者**共用** server 全部逻辑与数据语义；差异只在「创作根从哪来」「凭据之外的偏好存哪」。
- 桌面版不引入任何自建后端；云端存档仍是用户自己的 WebDAV 副本（`40-cloud-sync.md`）。
- 卸载桌面版**不动**创作根目录（用户的书写数据）；`desktop.json` 与日志随 userData 由用户自行处理。

## 9. 顺延项（不进首版）

macOS 公证与 Windows 代码签名（触发 = SmartScreen / 安全提示成为反馈主题，或分发规模需要用户侧验签；Windows 签名一旦写进 `win.publisherName` 会**自动启用**更新包的 Authenticode 校验）、macOS 自动更新（触发 = 恢复 mac 出包；签名与公证是硬前置）、端口 +1 时的偏好丢失兜底（触发 = 真实反馈重复出现；根治要 `app://` 自定义协议反代 `/api/*`，需先验 SSE 透传）、Linux deb/rpm 包（触发 = Linux 用户量起来）、开机自启（不做；触发 = 用户要求，常与「自动备份需要进程活着」的期待相关）。真机验收动作见 `build.md`「只能人工验的清单」。
