# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡，完成后清卡（历史见 `CHANGELOG.md`）；未排期项进 `backlog.md`；执行纪律见 `AGENTS.md`「协作流程」。

## 当前

本轮主题 = **补漏 + 清账**（不动观感语言、不加新能力）。能力项（键盘可达性 / 定位入口 / 首访外观 / 画布右键菜单）已登记 `backlog.md`，不在本轮。

> **执行模型（本机实测口径）**：串行、单写者，**就在当前 `feature/ux` worktree 里做**——`AGENTS.md` 明写「本机不要在 `git worktree` 里跑验证」（新检出无根 `node_modules` 与 `packages/*/dist`，`pnpm -r exec` 直接拒跑）。因此本轮**不建临时 worktree**；一卡一 commit，每卡「实现 fixer + 独立 oracle」，oracle 用 `cp -r` 真副本做变异探针。
>
> **顺序**：卡 1 → 卡 3 → 卡 5 → 卡 2 → 卡 4（卡 2 / 4 同改 `HookPanel.tsx`，必须串行且 2 在前）。

### 卡 1（P0）人物详情未保存守卫

**问题**：人物详情持有 dirty 表单（`components/character/character-detail.tsx:856`，`SaveStatus` 在 `:706`）但**没有任何离开守卫**。工作台有 4 个 `navigate` 落点，其中 3 个会丢稿：`CharacterWorkbench.tsx:138`（rail 切人）、`:167`（窄屏「人物列表」返回条）、`:207`（新建后切到新角色）；`:105` 是「列表就绪后自动选首个」，此时详情未挂载、无稿可丢，**豁免**。全仓 `useUnsavedGuard` 调用点 = 4（EntityDetail / OutlineDetail / TimelineDetail / Settings）。

**改动**

- `character-detail.tsx`：加 `confirmDiscard`（`useUiStore.getState().confirm`，文案「放弃未保存的修改？/ 当前角色的修改尚未保存，切换后将丢失」）+ `useUnsavedGuard(dirty, confirmDiscard)`。**仅叶子注册**，壳不注册（模块槽单槽，两级会互相覆盖/双弹）。
- `CharacterWorkbench.tsx`：
  - 新增 `selectCharacter(nextId)`：`if (nextId === (id ?? null)) return;`（`character-rail.tsx:119` 对已选中行也会触发 `onSelect`，不挡会白弹框，先例 `Outline.tsx:865`）→ `void confirmLeave().then((ok) => ok && navigate(...))`。
  - 窄屏返回条（`:167`）同样过 `confirmLeave()`。
  - **新建入口**（`:146` 的 headerExtra 与 `:157` 的 emptyAction）收口为 `openCreate()`，在**打开弹窗前**过 `confirmLeave()`；`onCreated` 之后的 `navigate`（`:207`）不再过守卫——此刻新角色已建成，旧稿在开窗前已确认放弃（这个次序是刻意的，写进注释）。
- 只问一次：同一动作内不得既调外壳 `confirmLeave()` 又让叶子再问一遍。

**判据**

- 新增 `character-leave-guard.test.ts`（源码扫描型，同 `settings-leave-guard.test.ts` 风格）：
  ① `character-detail.tsx` 必须出现 `useUnsavedGuard(`；
  ② `CharacterWorkbench.tsx` 中 `navigate(entityDetailPath("character"` 的每一处都必须在**所在函数体内**过 `confirmLeave()`——判定不看文件前缀（`selectCharacter` / `backToList` 在前面都调过，取前缀会给后面任意未守卫的导航作证）；白名单 = 两处显式豁免：`resolveListRouteSelection` 自动选首个、`CreateCharacterDialog` 的 `onCreated`（守卫已在 `openCreate` 开窗前问过）；
  ③ `selectCharacter` 必须含同 id 早退。
- `rg -U "useUnsavedGuard\(" packages/client/src --glob '!*.test.ts*'` 命中 5 处（4 处存量 + 人物）。
- `pnpm typecheck` / `pnpm lint` / `pnpm -r test` 绿；`git status` 干净。

### 卡 2（P1）失败不再伪装成空态

**问题**：两处把「请求失败」说成「没有内容」——① 会话列表把 `null`（未加载**或失败**）与 `[]` 并成同一句「暂无历史会话」（`ChatPanel.tsx:341-342`；store 的 `sessionsError` 在 ChatPanel 里 0 命中，而概览页 `Dashboard.tsx:1257` 有独立失败态）；② 伏笔「只看已写未回收」失败降级为空集合（`HookPanel.tsx:203-206`），筛选开启后整页显示「没有命中」；同一份数据还驱动**行内徽标**（`HookPanel.tsx:817`），失败时徽标静默消失。同页 `depEdgesFailed` 已有可见降级（`:194-199` → 回收对话框 `:704-706`），是现成范式。

**改动**

- `ChatPanel.tsx`：`sessionItems` 收 `{ sessions, loading, error }`——**同时在同卡迁移 `chat-panel.test.tsx` 的 6 处直调**（`:357/367/373/381/386/393`）。**失败不伪装成列表项**（会话项只由真实会话构成）：`loading` → 「正在加载会话…」disabled；`empty` → 现有禁用项；`error` → **空数组**，失败面改由弹层内的 `ErrorBanner layout="row"` 承载（`message="会话列表加载失败"` + `onRetry` 就地 `loadSessions`）——**占位项必须 `disabled`**（x 的 `menu` 是整列表属性，非 `disabled` 项会白得「删除会话」触发器，见 `DESIGN.md` `chat-session-item-menu`）。`SessionTitleBar` 从 store 取 `sessionsLoading` / `sessionsError`，标题行刷新钮渲染条件仍是失败态并补 `disabled={disabled || sessionsLoading}`。
- `HookPanel.tsx`：加 `writtenUnresolvedFailed`；**失败时保留上一次成功的数据**（不清空 → 行内徽标不会凭空消失），筛选开启且失败时列表区给 `ErrorBanner layout="row"` + 重试，不渲染「没有命中」。
- 失败态判定抽纯函数（`hookPanelWrittenState({ failed, enabled, items })`），便于无 jsdom 断言。

**判据**

- `sessionItems` 断言 ≥3 条：`sessionItems({error})` = 空数组（失败态不产生「暂无历史会话」）+ loading / empty 两项仍 `disabled` 且文案不同。
- 新增 `chat-panel-wiring.test.ts`（源码扫描）：`onActiveChange` 不再出现失败项哨兵常量、`popupRender` 区间内有 `sessionsError !== null` → `<ErrorBanner` → `onRetry={() => void loadSessions()}`、标题行刷新钮含 `aria-label="重新加载会话列表"` 与 `disabled={disabled || sessionsLoading}`、该哨兵常量全仓 0 命中。
- `hookPanelWrittenState` 真值表含「failed 且集合为空 ≠ empty」。
- 源码扫描：`HookPanel.tsx` 不得再出现 `.catch(() => setWrittenUnresolved([]))`。
- 全量测试绿。

### 卡 3（P1）切章卸载 flush 失败必须可见

**问题**：章正文在 `key={chapterId}` 卸载时 `void autosave.flush()`（`chapter-editor.tsx:265`），而 `saveContent` 的失败分支全是**组件内 state**：`default` → `setSaveError`、`conflict` → `setConflictOpen(true)`、`missing` → `setContent(null)`。组件已卸载 ⇒ 对话框与错误条都不会出现，那几段静默丢失。`flush()` 确实 await 到保存完成（`lib/manuscript.ts:42-48`），`FeedbackHost` 挂在 `AppShell.tsx:191` 根部、不随路由卸载 ⇒ toast 通道可用。

**改动**

- `chapter-editor.tsx`：`unmountedRef` —— **每次 effect setup 复位置 `false`**（`main.tsx:230` 开了 StrictMode，只在初值 / cleanup 里写会让 dev 下 ref 恒 true）。
- 卸载后失败（`default` / `conflict`）：`useUiStore.getState().showToast(<含章名与原因>, "error", "save")`；`missing` 不提示（章已被删，无可保存对象）。
- **不新增第二套保存逻辑**：`saveContent` 仍是唯一出口。

**判据**

- 纯函数 `detachedSaveFailureMessage({ label, action })` 单测 ≥3 条（普通失败 / 冲突 / 无章名）。
- 源码扫描：`chapter-editor.tsx` 的失败分支必须出现 `unmountedRef`（否则变异探针删掉门也全绿）。
- `git diff` 中只有一个 `saveContent` 定义；全量测试绿。

### 卡 4（P1）错误文案收尾（裸底 12–14px 换色 + 手抄 primitive 归并）

**问题**：`--error-text` 落地时只迁了两个 primitive；实测裸底仍有 12 处 12–14px 错误文案用 `text-destructive`（浅色灰底 4.14:1，不达 AA），另有两个文件手抄 `FIELD_ERROR_CLASS = "text-xs text-destructive"`。

**改动（不改字号，只改颜色 / 换组件）**

- 换成组件（语义匹配）：`EntityDetail.tsx:581`、`OutlineDetail.tsx:490`、`project-rules-section.tsx:114`、`EntityList.tsx:390` → `<SaveError>`；`panel-tree.tsx:503` → `<FieldError>`；`create-piece-dialog.tsx` 的 `topicError`、`create-sample-dialog.tsx` 的 `textError` / `importError` → `<FieldError>`（删掉两处 `FIELD_ERROR_CLASS` 常量）。
- 只换类（`text-destructive` → `text-error-text`）：`Dashboard.tsx:670,787,1198`、`EntityDetail.tsx:620`、`HookPanel.tsx:652,916`、`cloud-remote-books-dialog.tsx:77,128`、`chapter-history-drawer.tsx:212`、`delta-create-form.tsx:237`、`node-delta-list.tsx:65`、`cloud-backup-panel.tsx:208`（**裸底，12px，此前被误归红底**）。
- 两个 dialog 的 `submitError`（`create-piece-dialog.tsx:94`、`create-sample-dialog.tsx:165`）只换类：语义上属 `SaveError` 档，但改成 14px 是观感变更，留给 `backlog.md`「错误文案归并的剩余两半」。
- **不动（并在守卫里白名单）**：`context-menu.tsx:155`（危险操作字）、`ErrorBoundary.tsx:41`（图标）与 `:46`（**在 `bg-destructive/10` 卡内**）、`error-banner.tsx:24` / `FeedbackHost.tsx:90` / `compute-preview.tsx:141,184,188,193,251`（红淡底）、`ChatPanel.tsx:1115`（提案 `stale` 状态轴）、`change-summary.tsx:28,34`（`bg-muted` chip 上的状态标记）。
- 新增 `error-text-shell` 源码扫描守卫：`text-destructive` 只允许出现在①同串含 `bg-destructive`，或②**文件级白名单**（`context-menu.tsx` / `ErrorBoundary.tsx` / `error-banner.tsx` / `FeedbackHost.tsx` / `compute-preview.tsx` / `ChatPanel.tsx` / `change-summary.tsx`）；行级白名单会漏 `compute-preview` 的块内行。
- **同卡改文档**：`DESIGN.md:323` 的「`--error-text` 只由 `field-error` 与 `save-error` 消费」已失真 ⇒ 改为「由两个 primitive + 裸底文案直接消费；红淡底 / 危险操作 / 图标 / 状态标记不用它」。

**判据**

- 守卫断言 `text-destructive` 剩余行全部落在 `bg-destructive` 或文件白名单内。
- 浅色 / 深色各一次像素核对（裸底错误文案两态 ≥4.5:1），结论写进卡汇报。
- 全量测试绿（测试文件里没有 `text-destructive` 夹具，新守卫不会被自检样例反噬）。

### 卡 5（P1/CSS）样式账本清零

**问题**：4 个 `--bn-colors-*` 映射在 `@blocknote@0.54.2` 里 `var()` 读取 0 次；`LOD_CLASS.full = "lod-full"` 产出的类在 `canvas-theme.css` 里没有任何规则（规则全是 `.lod-far`）。

**改动**

- `components/blocknote/blocknote.css`：删 **27 `tooltip-text` / 28 `tooltip-background` / 29 `hovered-text` / 32 `selected-background`** 四行（`selected-text` 与 `hovered-background` 库内确有读取，保留），注释写明「这 4 个变量库内只声明不读取」。
- `pages/OutlineCanvas.tsx:127`：`full: ""` + 注释「full 档无专属规则，规则全是 `.lod-far`」；`Record<CanvasLodLevel, string>` 类型不变，`cn()` 忽略空串（`lib/utils.ts` = clsx + twMerge）。
- **`DESIGN.md:389-392` 的映射表：4 行各删一半**（这 4 行都是「活变量 / 死变量」同行登记，整行删会连带删活变量）：389 → 只剩 `menu-text`；390 → 只剩 `menu-background`；391 → 只剩 `selected-text`；392 → 只剩 `hovered-background`（死的是同行的 `selected-background`）。

**判据**

- `pnpm -r build`（下游读上游 dist）+ `pnpm -r test` 绿。
- 画布像素核对：`z >= CANVAS_LOD_FULL_MIN_ZOOM`（`lib/outline-canvas-layout.ts:35`，**引用常量名不复述数值**）与 `z < 常产量` 两档切换仍生效（far 档隐藏第三行 / 徽标、显示数字角标）；DOM 上容器 class 在 full 档不含 `lod-*`。
- `DESIGN.md` 表与实际映射一致：四个死变量名（`--bn-colors-tooltip-text` / `tooltip-background` / `hovered-text` / **`selected-background`**）在 `blocknote.css` 与 `DESIGN.md` 里都 0 命中；`hovered-background`（库内 `var()` 读取 6 次）与 `selected-text`（1 次）仍留在两处。**判据里的名字以 `node_modules/@blocknote/*/dist` 的实测计数为准**（本卡首次登记时把 `hovered-background` / `selected-background` 写反了，已修）。

## 依赖与并行

- **全串行、单写者**（本机 worktree 限制）：卡 1 → 卡 3 → 卡 5 → 卡 2 → 卡 4。
- 卡 2 与卡 4 都改 `HookPanel.tsx`，且卡 4 改的是 `:652/:916`（卡 2 改 `:203-206` 与列表区）——串行顺序不可颠倒。
- 卡 4 的浅/深像素核对需起服务（`pnpm start:test-project`），由 oracle 用浏览器工具完成，**不把截图带进主会话**。
- 不建临时 worktree；不加 CI；不改版本号。
