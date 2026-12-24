# 设计系统：页面契约

> 由 [DESIGN.md](./DESIGN.md) 拆分；颜色 / 字体 token 见 DESIGN.md，布局 / 组件见 [DESIGN-layout-components.md](./DESIGN-layout-components.md)，规则 / 否决 / 已知边界见 [DESIGN-rules.md](./DESIGN-rules.md)。

### 设置页「通用」区（桌面版专属）

**`tab-general`（设置页二级 tab「通用」）** — 设置页二级 tab 顺序 = **通用 → AI 模型 → 高级 → 项目规则 → 备份 → 快捷键**；**「通用」仅在桌面版渲染**（client 能力检测：无 preload 桥则整个 tab 不出现，浏览器形态的 tab 集合与行为完全不变）。「高级」与「快捷键」两形态恒在（前者是本机级配置，后者是纯说明页），「快捷键」恒在末位——详见下节。

**`zoom-panel`（通用 tab 首项）** — 一张 `card`：`section-title`「界面缩放」+ 一行 `caption-text` 说明（作用于整个界面；正文视觉字号另由写作设置决定）+ 行内控件 = `button-default` 图标按钮「−」（`aria-label` 缩小界面）+ 当前百分比文本（`text-sm`、`tabular-nums`、`aria-live="polite"`）+ 图标按钮「+」（`aria-label` 放大界面），到端点时对应按钮置灰；其后「恢复 100%」（`button-default`，已在 100% 时置灰）。**控件形态与主进程「视图」菜单同形**（逐档步进，不铺 8 档 Segmented），避免两套交互词汇；比例与端点来自 preload `getZoomState()` 下发的 `percent / atMin / atMax / atDefault`，本页**不持档位表**（不出现 80 / 200 字面量）。每次档位变化另弹一条全局 `toast`（`key: "zoom"`，见 `toast`）。**不新增视觉语言**（复用 `card` / `section-title` / `caption-text` / `button-default`）。

**`library-location`（通用 tab 第二项）** — 一张 `card`：`section-title`「书库位置」+ 当前路径只读文本（`caption-text` + 超宽 `truncate` + `title` 给全文）+ 行尾 `button-default`「更改…」；卡片底部一行 `caption-text` 说明（更改后应用会重启）。点击「更改…」→ 原生目录框（preload `pickDirectory`）→ 确认后写应用级配置并重启应用。**不新增视觉语言**（全部复用 `card` / `section-title` / `caption-text` / `button-default`）。

**`dashboard-open-path`（书架页「打开其他路径」行）** — 手输路径 `input` + 右侧 `button-default`「浏览…」（**仅桌面版渲染**，同能力检测）→ 原生目录框 → 选中后直接以该路径打开项目。手输框与按钮同行：**输入框外包一个 `flex-1` 容器**（不给 antd `Input` 挂布局类——`antd-root-override` 守卫禁止在 antd 组件根元素上挂会被无层 CSS 压掉的类；按钮不挂类，自然尺寸）；浏览器形态只有输入框（现有布局不变）。

### 设置页「高级」区（本机级配置，两形态恒在）

**`tab-advanced`** — 内容 = 五张 `card`，顺序固定：

1. `pi-dir`：`section-title`「pi 配置目录」+ 单行 `input`（当前生效目录，可编辑）+ 行内 `button-default`「浏览…」（**仅桌面形态**：`desktopBridge()` 非空，走 preload `pickDirectory()`，与书架「打开其他路径」同款；浏览器形态整钮不渲染）+ 标题行右侧 `button-primary`「保存」（唯一 primary）+ 次行 `button-default`「恢复默认」+ `caption-text`（默认目录值 + 与 pi CLI 隔离）+ 卡片底部一句说明（换目录立即生效、目录不存在会自动创建）。失败（409 在途对话 / 400 非绝对路径）走 `toast` 呈现服务端文案。
2. `search-key`（联网搜索）：`section-title`「联网搜索」+ 标题行右侧 `button-primary`「保存」（唯一 primary，有改动才可点）+ `Input.Password`（**回显当前 key**、眼睛切换明文；空串 = 未配置；弹性宽度挂外层 `div`——antd `Input` 会注入 `min-width: 0`，见 DESIGN-rules.md §Known Gaps）+ `caption-text`（key 只存本机 `~/.ai-editor/search.json`；搜索按次计费、与对话 key 是两份独立配置；未配置时 `web_search` / `fetch_content` 报错并指回这里）。写入 = `PUT /settings/config-file/search.json`（服务端 strict `{ apiKey }` 校验；空串 = 清空），成功 toast「已保存，立即生效」。标题行常备 `icon-button`「重新读取」，**所有状态都可点**（含读取失败 / 解析失败——坏 JSON 就靠它重来；`config-file-editor` / 其它表单保存后没有跨面板刷新信号，缺这个入口只能刷新整页）；dirty 时先 `ui.confirm` 再用磁盘原文覆盖草稿。**dirty 判定仍用解析后的 key**（`loadedKey`，trim 后比较），`loadedText` 只作保存前比对用的原文快照——拿原文判脏会让一次保存后的缩进重排立刻误报。**保存前先重读一次原文**与 `loadedText` 逐字比对（单源 = `lib/config-file.ts` 的 `configFileChanged` / `CONFIG_STALE_MESSAGE`；快照是**原始文件文本**，不是解析后的 key）——不一致就中止并提示，保存成功后把**实际写出的文本**回写为快照。读取失败 / 解析失败（坏 JSON、顶层非对象、`apiKey` 非字符串）时输入与保存禁用，并指路下方 JSON 编辑器修复。**表单保存只写回 `apiKey`**：文件里若另有未知键会被丢弃（strict 契约本就不接受未知键），要保留手写内容就用下方 JSON 编辑器。**不做「测试连接」**（真检测要发真请求且按次计费）。`search.json` 仍保留在下方 `config-file-editor` 的四项里作兜底。
3. `models-providers`（自定义模型）：`section-title`「自定义模型」+ 标题行右侧 `button-primary`「添加」→ 受控 `Dialog`（复用 `components/ui/dialog.tsx`）；卡片主体 = `models.json` 里**自定义 provider** 的行列表（`名称` + provider id（`font-mono`）+ `N 个模型`，行尾 `icon-button` 编辑 / 删除；删除走 `ConfirmDialog` 二次确认并说明会连带模型列表；空列表 = `empty-state` + 「还没有自定义模型服务」）。弹窗字段 = provider 级 `id`（新建必填、之后不可改，改名 = 删旧建新）/ `name` / `baseUrl` / `api` / `authHeader` / `apiKey`（字面量 / `$ENV` / `!命令` 三种写法都按字符串原样存）+ 模型行表格（每行 `id` / `name` / `contextWindow` / `maxTokens` / `reasoning`，可加行 / 删行；必填与约束以 pi `schemas/models.schema.json` 为准，不靠记忆）。**只改这几项**：顶层与 provider 级未知键原样透传（`{...parsed, providers: {...}}`）；`compat` / `cost` / `samplingParams*` / `inputLimits` 等一律留给 JSON。保存 = 组装整份文本走 `PUT /settings/config-file/models.json`；**文件里有 `//` 注释或尾逗号时，保存前弹确认「将丢失 N 处注释 / 尾逗号，原文会备份为 models.json.bak」**（计数单源 = shared `utils/jsonc.ts`，与 pi 的读口径同一套语义）；失败行内展示服务端文案、**不清空弹窗**。`models.json` 的 JSON 兜底仍在最后一张卡「本机配置文件 → 自定义模型」分页——两个入口写同一份文件，卡片文案写明「先保存 JSON 再回来用表单」；标题行除「添加」外再给一枚 `icon-button`「重新读取」（JSON 分页保存后没有跨面板刷新信号，同一口径见 `search-key`）。
4. `runtime-params`（运行参数）：`section-title`「运行参数」+ 标题行右侧 `button-primary`「保存」（唯一 primary，`dirty && !saving` 才可点）+ 标题行 `icon-button`「重新读取」；三个控件 = **重试启用** / **压缩启用** 两个 `Select`（选项「默认（跟随 pi）」/「启用」/「关闭」；**「默认」= 删除该键**，不是写 `true`/`false`——客户端不知道 pi 的缺省值，两态 `Switch` 会把「未设置」伪装成「关闭」）+ **出站空闲超时** `InputNumber`（单位 ms，空 = 删键；**下界 = 0 且 0 的含义是「关闭超时」**（pi schema `minimum: 0`），提示里的数字由 schema 常量插值；**表单只表达整数毫秒**——pi getter 对小数 `Math.floor`，小数虽属 schema 合法但本表单不表达（读到小数 / 字符串 `"disabled"` 即判解析失败并指路下方 JSON，不静默取整或改写成 `0`））+ `caption-text`（只覆盖这三个键；压缩阈值 / 思考预算 / 代理 / 可见模型留在下方 JSON；保存后立即生效）。写入 = `parse → 只改这三项 → stringify` 走 `PUT /settings/config-file/settings.json`；**嵌套对象必须浅合并**（`retry` / `compaction` 的其它字段如 `maxRetries` 与顶层未知键原样保留）；`settings.json` 是严格 JSON ⇒ 不做注释确认、不留 `.bak`，解析失败（被手写进注释 / 尾逗号）→ 控件禁用 + 指路下方 JSON 页。
5. `config-file-editor`：`section-title`「本机配置文件」+ `Segmented`（**四项且恒定四项**：凭据 / 自定义模型 / 运行参数 / 搜索凭据；顺序 = shared `CONFIG_FILE_NAMES`，展示登记单源 = `lib/config-files.ts`，有测试同序守卫）+ 一行 `caption-text`（当前项用途）+ 文件名行（含「文件不存在，保存即创建」与「未保存」两个状态词，`font-mono`）+ 等宽 `TextArea`（`rows=14`、`font-mono text-xs`、关拼写检查）+ 底部 `caption-text`（明文只在本机回传）。保存是唯一 `primary`；校验失败的服务端文案内联展示且**不清空输入**（草稿状态机 = `lib/config-file-draft.ts`）。**标题行另有 `icon-button`「重新读取」**（当前槽位）：dirty 时先 `ui.confirm`，确认后**用磁盘原文覆盖该槽位草稿**（草稿不跨槽位串）；**保存前先重读当前槽位原文**与 `saved` 逐字比对（同一单源 `configFileChanged` / `CONFIG_STALE_MESSAGE`），不一致就中止并提示先重读——否则本页会把另一表单刚写进去的内容整份覆盖；保存成功即把实际写出的文本回写为快照。

### 设置页「快捷键」区

**`tab-shortcuts`（设置页二级 tab「快捷键」）** — tab 内容 = **纯说明页**：无可交互控件、不拉数据；选中态与其余二级 tab 同款（页内 state、不进 URL、刷新回落默认项）。自上而下 = 一张 `card`（`SectionCard`）：`section-title`「快捷键」+ 一行 `caption-text`（「以下快捷键在应用内任意页面生效」）+ 行列表（`data-row` 语言：左 = 组合键徽标 `TypeChip`，右 = 说明文字）。

**组合键文案按当前系统平台化**（Apple = `⌘ + S`，Windows / Linux = `Ctrl + S`），判定与展示的单一来源 = `lib/shortcuts.ts`（纯函数 + 清单常量），**不复用 `@blocknote/core` 的 `formatKeyboardShortcut`**（那会把整块编辑器库拖进设置页 chunk；两者口径一致：Apple → ⌘，其余 → Ctrl）。**清单里的键位引用真实绑定用的常量**（`save-shortcut.ts` 的 `SAVE_SHORTCUT_KEY`、`panel-shortcuts.ts` 的 `PANEL_SHORTCUT_KEY`），不允许清单与绑定各写一份字面量；带 Shift 的条目（右栏 `Ctrl + Shift + B`）由 `ShortcutEntry.shift` 表达。

**界面缩放（仅桌面形态）** — 清单追加三条：`Ctrl + =` 放大界面 / `Ctrl + -` 缩小界面 / `Ctrl + 0` 恢复 100%。条目带 `desktopOnly` 标记，渲染时按 `desktopBridge()` 非空过滤——浏览器形态不出现（免得用户以为键坏了），与「通用」tab 只在桌面形态出现的口径一致。**键位判定不在渲染层**（主进程 `before-input-event`，不挂菜单 accelerator）；档位阶梯、持久化与窄屏翻档口径见 `../design/50-desktop.md` §4.1，本文件只管清单文案与可见性。**本页不显示当前比例**（纯说明页仍是纯说明页）：比例的显示面只有「通用 → `zoom-panel`」卡片与缩放变化时的 toast。

**Ctrl/Cmd + S（全站「保存」）** — 任意页面按 Ctrl/Cmd + S = 执行当前页面的保存动作（正文页 = 用最新内容立即 PUT，不等自动保存计时器；行内编辑态 = 先提交该行；概览页故事卡编辑态 = 提交三字段）。**不生成存档**（不写 `.backups/`、不触发云端推送；备份由自动备份与「立即备份」负责）。边界：

- **无保存动作的页面**：只 `preventDefault`（全站拦下浏览器原生「保存网页」对话框），不做事、不提示。
- **反馈由页面自己给**：`save-status` + 成功 toast（`key: "save"`）；快捷键本身不另发提示。
- **备份入口有三条**：设置页 / 左栏底部「立即备份」（`POST /project/backup`，成功后无条件推送云端）、按 `backup_frequency_minutes` 的自动备份 tick、关闭项目时的收尾推送。快捷键不参与备份。

### 调试页（`#/debug`，一级导航页）

**`debug-page`** — 一级页（入口 = 左栏底部区「调试模式」，不是设置页的 tab：调试是特殊场景，不与通用设置混在一起）。**两种工作区类型都可达**（路由登记三处必须同改：`use-route` 的 `KNOWN_ROUTE_SEGMENTS`（漏 ↦ `#/debug` 被当未知 hash 回退 `#/`）、`workspace-route-guard` 的练习允许清单（fail-closed，漏 ↦ 练习工作区进不去）、`main.tsx` 的 `renderPage`）；**无项目打开也不禁用**（上下文卡本来就是空态；提示词卡也只剩空态——提示词属于书，见下）。页头 = `PageHeader`（标题「调试模式」+ 分割线）；内容 = 纵向 `flex flex-col gap-3` 的 `SectionCard` 列表。**本页不在左栏 Menu 里，没有选中面**（与「设置」同款：靠页头标题识别）。

**`prompt-override`（提示词卡）** — `section-title`「提示词」+ 标题行右侧**唯一** `primary`「保存」（`dirty && !saving` 才可点）+ 次行 `Switch size="small"`「启用本书自定义提示词」（= 书级文件的 `enabled`；关闭后**全部**使用内置，但**文本保留**；**零覆盖时禁用**——没有可停用的内容，`title` 说明）+ `Segmented`（**键集 = 当前这本书适用的键**（shared `PROMPT_KEYS_BY_KIND`）：小说书 = 小说 / 剧情推演 / 行内补全，练习书 = 练习；**不显示不适用的份数**——存了也永远不会生效）。

- **开关说明不写份数**：固定文案「关闭后全部使用内置文本（自定义内容保留，可随时再打开）」。**份数的唯一出处 = shared `PROMPT_KEYS_BY_KIND`**（本卡只渲染这本书适用的那几份）——份数不进文案，写死一个数字必漂。
- **无项目 = 空态**：卡片保留（`SectionCard` 骨架 + 标题），内容换成 `EmptyState`「先打开一本书，再编辑本书提示词。」——不渲染编辑器、不发写请求（端点 409 `NO_PROJECT_OPEN` 不当错误，同 `context-inspector` 口径）。
- **两态（必分）**：**只读态**（正文 = `排版` / `原文` 两档视图，默认 `排版`；按钮 = 未覆盖时 `button-default`「自定义」，已覆盖时「编辑」/「恢复默认」/「与内置对比」）+ **编辑态**（内置原文或覆盖文本复制进可编辑 `TextArea`，只有「保存」与「取消」）。**不预填可编辑态**：没改就保存会静默生成一份不再跟随版本更新的快照（服务端已把「与内置逐字相同」归一为不写该键）。
- **只读态的两档视图**：`排版` = `@ant-design/x-markdown` 渲染；`原文` = `text-block`（行号 + 换行开关）。默认 `排版`。**切换只影响展示**：不落盘、不进书级 `prompts.json`、不改字数统计。**复制入口每个面只一处**：本卡的复制在视图切换行右端（两档视图共用，复制的是**底层文本**——排版态也拿到 Markdown 原文，不是渲染结果）；上下文卡的复制在 `text-block` 右上角（那一面没有视图切换，复制所见即所得的美化文本）。**已知代价（不治）**：markdown 会解释覆盖文本里的 `#` / `*` / 链接等记号——内置四份是「编号列表为主、练习与推演两份含少量加粗」的受控文本，用户自写文本不一定；**有序列表的序号由渲染器顺排**（正文跳号会被重编成 1、2、3，浏览器实测过一条 `10.` 被渲染成 `9.`）；要保真就切「原文」。
- **状态行**：`自定义 / 已停用 / 内置` 来源徽标（无覆盖 → 「内置」；有覆盖且 `enabled:false` → 「已停用」）+ `内置 N 字 · 当前 N 字`（`tabular-nums`；`当前` = `prompts[key] ?? builtin[key]`，与正文显示的字符串同源）+ **旧配置导入**（本机旧 `~/.ai-editor/prompts.json` 有本书适用的键时，行首渲染文字按钮「导入本机旧配置」：只把文本填进草稿、不搬旧 `enabled`、不落盘；旧文件没有可导入内容时不渲染）+ 右端视图切换（`排版` / `原文`）+ `dirty` 时的「未保存」（**整卡脏**，不按当前项——任一份有草稿就标）。
- **「恢复默认」恒显示**（= 删除该键，`ConfirmDialog` 二次确认）：未覆盖时 `disabled` + `title`「当前就在用内置」——保证想恢复的人找得到按钮（徽标为「内置」时整行仍有恢复入口）。**状态行徽标与 `title` 两处都可读**，不只靠 disabled 按钮的 `title`（同 AGENTS.md 对「空卷前提」那条的口径）。**只读态可点 + 未保存改动时禁用**（含 `enabled` 开关的脏态）：恢复是立即落盘的写，而 `handleReset` 提交的是**已落盘的 `enabled`**——若用户拨了开关未保存就点恢复，开关会默默弹回，toast 却说「已恢复」。放进编辑态还多一层自我撤销（服务端已删、草稿还在，下一次保存又写回）。`fileStatus = "invalid"` 时卡片顶部 `ErrorBanner`（`onRetry` = 重新读取）说明「书级覆盖文件已整份忽略」并指路文件路径（书目录 `prompts.json`）；**保存就是修复路径**（整份覆写）。
- **「全部恢复内置」（卡片级）**：**≥1 份覆盖才渲染**（0 份时是死按钮），点击 `ConfirmDialog` 逐项列出将清空的键名（Chrome 式「说清影响面」，不写「全部设置」这种含糊话）。请求体 = `{ enabled, prompts: {} }`（`prompts` 为空对象合法，不删任何 `enabled` 设置）；**归一后一份覆盖也不剩 → 服务端删掉该书 `prompts.json`**（`fileStatus` 回 `missing`，不留空文件进包）；**禁用条件与单键完全相同**（`dirty` 即禁）。
- **「与内置对比」（仅覆盖项）**：只读态里的一个**行内**展开块（与 `context-inspector` 的「查看全文 / 收起」同构、默认收起；不建并排视图——中栏 ≈ 692px，两栏各约 17 汉字/行；**不新建弹窗**——`Dialog` 最大档 672px 读不下中文长行，本页已有「全文行内展开」的约定）。**自绘组件 `components/debug/prompt-diff.tsx`**（**不是 `text-block`**：它需要逐行 `+`/`-` 底色、未变段折叠、行内字符级高亮——折叠与着色都在 diff 层，不往 `text-block` 里塞行结构；渲染复用 `components/ui/text-diff.tsx`，本文件只保留提示词文案与「复制内置原文」），视觉几何（限高 / 等宽 / 描边 / 圆角 / 内滚）与 `text-block` 同一套，但**不做行号**：`+` / `-` 前缀列就是 gutter（diff 有新旧两套行号，一列装不下、也没人靠它定位）。内容 = unified diff：**行级差异 + 变更行内的字符级高亮**（一条准则正好一行，只做行级时改三个字会把整行 200 字标成「变了」；**字符级高亮 = 加粗 + 下划线**，不另起第三档底色——success / error 两档已被行底色用掉，再叠同色系就看不出层次）；未变段折叠为「… 未变 N 行 …」可展开（自绘 `<button>`：它嵌在 20px 文本流里，antd `Button` 的 24px 会把折叠行顶高）；`+` / `-` 行前缀 + **极淡底色**（两个 `@theme inline` 色槽 `--color-diff-add-bg` / `--color-diff-remove-bg`，值只映射到 antd 的 `colorSuccessBg` / `colorErrorBg`——**深色态自动跟随算法切换，不为 diff 另存一套深浅值、不新增字面色值**；`dead-token` 守卫会盯消费者）。**实测对比度（正文色 / 行底色）**：浅色 `+` 行 10.12:1、浅色 `-` 行 11.22:1、深色 `+` 行 11.38:1、深色 `-` 行 11.73:1（四条均 ≥ 4.5:1；深色取 `rgba(255,255,255,0.81)` 与底色合成后计算）。块头 = 「复制内置原文」（复制**紧凑原文**，不是渲染后的 diff）+ 展开/折叠未变段。**内置原文不需要单独的查看入口**：`-` 行就是它，块头另有「复制内置原文」。切换提示词 / 单键恢复成功 / 进入编辑态时对比块自动收起（覆盖已删或上下文已换）。
- **校验失败**（只可能超限）用 `FieldError` 就地展示服务端文案，**不清空输入**；失败态不退出编辑态。
- **草稿纪律**：本页是叶子草稿源，注册 `useUnsavedGuard(dirty, confirm)`（与设置页同一套机制）——**不要**自己调 `confirmLeave()`（那是给页内切换动作用的，本页没有）；切 `Segmented` **不**丢弃当前项草稿。**换书（当前项目切换）不弹假选择**：真正的丢稿确认在页面离开守卫（导航时），这里只做防御性重拉——`config.id` 变了就丢掉旧草稿并给一句可见提示（旧草稿属于上一本书，不能带过去；不实现「取消后仍把草稿留在新书上」）。
- **样式**：复用 `card` / `section-title` / `caption-text` / `button-default` / `button-primary` / `FieldError` / `ErrorBanner` / `Segmented`；新增两件：`components/ui/text-block.tsx` 与 `components/ui/text-diff.tsx`（见 DESIGN-layout-components.md §Components「排版与容器」；`components/debug/prompt-diff.tsx` 只是传提示词文案的薄壳）；diff 两档底色 = `index.css` `@theme inline` 的两个色槽（值映射 antd token），**不新增字面色值**。

**`context-inspector`（上下文组成卡）** — `section-title`「会话上下文」。**只读页内无草稿**（不注册离开守卫）。卡内自上而下：

1. **选择器行**：`Select`（antd）；刷新入口在卡片标题行右侧（`SectionCard` action，默认小按钮 + `ReloadOutlined`，`aria-label="刷新"`，不绑定 loading）。选项按**三组**分组（`聊天` / `剧情推演` / `行内补全`；组集从 shared `CONTEXT_SESSION_TYPES` 派生，**不手写类型数组**）；推演与补全两侧没有 `name`，显示名由客户端派生 `推演 · MM-DD HH:mm` / `补全 · MM-DD HH:mm`（会话名不改写）。默认选中按 `CONTEXT_SESSION_TYPES` 的顺序取第一个非空组的**最新一条**（聊天 → 剧情推演 → 行内补全；都没有 → 空态「还没有会话」；派生单源 = `lib/context-report.ts` 的 `firstContextSessionKey`，**不要**在组件里另写判断链）。选中会话 = 组件态，不写 `localStorage`、不进 URL（刷新回落默认项，与大纲页筛选同口径）。
2. **摘要行**（`caption-text`，`tabular-nums`）：会话名（`Typography.Text`）+ `类型 · 模型 · N 条消息`（类型取自 shared `CONTEXT_SESSION_TYPE_LABELS`，无模型时省略模型段）；同一行右侧 `最近一次请求 N tokens`（来自 `lastRequest`，**没有就整项不渲染**，不写 0 也不写"估算"；`trailingMessages > 0` 时同句补「（其后又有 N 条消息）」）。
3. **压缩提示行**（有压缩时才有，`caption-text`）：「已压缩 N 次 · 最近一次压缩前 N tokens」。**不给「压缩前」开关**（见 [`../design/20-context.md`](../design/20-context.md) §2.2）。
4. **三段占比条**：一条 `h-2` 圆角横条，按**字符数**分三段（系统提示 / 工具声明 / 历史消息），宽度由 `lib/context-report.ts` 的 `layerShares` 派生（**不手写百分比**）；**颜色 = 主色的三档不透明度**（100% / 60% / 30%），**不新增色值**，三段各带一个图例点 + 名称 + 字数。
5. **三个折叠组**（`系统提示` / `工具声明` / `历史消息`）：组头 = 我们自己的 `<button aria-expanded>`（与 `tool-row` 同语义，**不用 antd `Collapse`**：它的头是 `div onClick`），右侧「N 段/个/轮 · X 字 · 占三层字符 N%」（**写「占三层字符」而不是「占比」**：后者会被读成上下文窗口占用，与「本页不给占用百分比」的口径打架）；**默认全部收起**。
   - 系统提示：段行 = 中文标签（未知名回显原名）+ 字数 + 「占本层 N%」 + 预览 + 行尾「查看全文」。**段序保持 pi 的语义顺序**（`preamble` → `project_context` → `cwd`），**不按字数重排**——重排会被读成「顺序可改」。
   - 工具声明：**先按家族一行**（家族标签 + 个数 + 字数），家族下再列工具（`name` 用等宽字体 + 字数 + 「占本层 N%」 + `description` 预览 + 「查看全文」）。**家族内按字数降序**（家族本身已按字数降序）：本卡回答的是「谁是大头」，不是查工具名录。
   - 历史消息：组内最上方在 `leading.messages > 0` 时给一行 `上下文前缀（压缩摘要等）· N 条 · X 字`；轮行 = `第 N 轮` + 字数 + 「占本层 N%」（分母 = 历史消息层，含前缀）+ 预览 + 行尾「查看全文」= 该轮逐条消息。**轮次保持时间顺序**（不排序）。

> 「占本层 N%」的分母是各自那一层（系统 / 工具 / 历史），所以三组之间不可相加；组内各行**也不求和到 100%**（各自四舍五入 + 轮次行不含前缀）。需要「占整体多少」时看组头的「占三层字符 N%」。

- **全文 = 行内展开 + `text-block`，不用 `Dialog`**：`Dialog` 最大档 `DIALOG_WIDTHS["2xl"]`（672px）读不下单行 JSON 参数 schema，会变成横向无限滚；行内展开就在原位置给一个 `text-block`（行号 + 换行开关 + 右上角「复制」→ `showToast("已复制", "success")`；**复制的内容 = 屏幕上看到的那份**，即美化后的文本）——本节没有视图切换，所以复制按钮就住在块里。全文按需向服务端拉一次（报告里只有预览），`truncated` 时块底给一行 `caption-text`「已截断（原文 N 字）」。
- **JSON 美化是展示投影**：`kind = tool` 的全文按「说明 + 空行 + JSON」拆开，JSON 走 `JSON.parse` → `JSON.stringify(…, 2)` 缩进后**整段**给 `text-block`（块内滚动）——**不做二次折叠**：工具 schema 最多几十行，再叠一层「展开全部」只是多点一次，而 `text-block` 本来就不认识行结构；`turn` 里的 `[调用 <name>] {…}` 行同样**行首标记命中 + parse 成功**才美化。**任何一步不成立（`truncated = true` / parse 失败 / 结构不符）就原样展示，不猜、不修补**。美化**不改变字数口径**：行旁的「N 字」恒取**报告里的测量值**（服务端口径，`measureTool`：工具名 + description + 紧凑参数，**不含那个 `\n\n` 分隔符**），与全文 `text` 的 `.length` **本就不等**——不要写 `chars === text.length` 这类断言，也不要把美化后的行数当字数。
- **空态与失败**：无项目（端点 409 `NO_PROJECT_OPEN`，调试页本身无项目也可达）→ `EmptyState`「先打开一本书」，**不是错误样式**；报告拉取失败 → `ErrorBanner`（`onRetry`）；清单为空 → `EmptyState`「还没有会话」。**无会话不是错误**，同样不用错误样式。系统提示读不到（`system.available === false`）→ 组内一行 `caption-text`「本会话没有系统提示快照（旧格式压缩）」，**不显示 0 字**——「读不到」与「空」必须可分辨。
- **状态**：正在用的会话不进 `useChatStore`（本卡**不接管** `sessionId`）；读请求走 `apiFetch` 的 GET（自动计入在途读计数；本卡标题行刷新按钮不绑定 loading）。

### 备份与云端存档（设置页「备份」+ 左栏底部）

**`backup-pane`（设置页 → 二级 tab「备份」）** — pane 内走 `sub-nav` 布局：左 160px 固定两项（「自动备份」/「云端备份」，缺省选中自动备份）+ 右侧面板；**选中态是 node state、不进 URL**（刷新回落默认项，与 AI 模型页同款）。**切换两项前先过 `confirmLeave()`**（有草稿才弹、确认才切；未选中面板仍不挂载、不预拉数据）。两面板**各自一行 `caption-text` 说明**（自动备份沿用原句「跟随当前工作区：备份与频率均为当前工作区独立…」；云端面板有独立 intro：云端是备份的另一块磁盘、本地数据不依赖它）。

**`auto-backup-panel`（自动备份）** — 自上而下：一行操作区（频率 `select` + 备份标签 `input`（占位符「备份名称（可选）」）+ 主操作「立即备份」`button-primary`）；下方「历史备份」列表——行语言 = `data-row`（底部 1px `{colors.hairline-soft}`、hover `{colors.surface-soft}`），行 = 时间（`formatBackupTime`）+ 类型 `type-badge`（自动 / 手动）+ 用户标签（加粗）+ 行尾 `icon-button`（重命名，行内编辑态 = `input` + 确认/取消，现有实现不变）；**设备与统计作为 caption 行**：小说 `苹果本 · 人物32 · 设定58 · 章120`、练习区只有 `苹果本`（**设备恒有；统计仅小说工作区**——练习区无人物/设定/章；**UI 不自行解析文件名**——字段来自 API 的 `device` / `stats?`，存量旧名即使带统计段也不展示）。

**`sync-cloud-button`（左栏底部第二项）** — 与底部区其余三入口同形（无边框文字按钮 + 左对齐标签 + `@ant-design/icons` 图标，不新增形态）；**角标 = 需要用户动手**：`冲突` 与 `云端有更新` 时显示小圆点；`有未推改动` **仅在自动推送关闭时**显示（开启时它会被自动处理，不需要动手）。antd `Badge dot`，颜色走语义 token、**不用预设色**，**两色口径**：`冲突` = error（`var(--ant-color-error)`）、其余 = warning（`var(--ant-color-warning)`）——warning 是「有事可做」而非「出错」，与 `unreachable` 不亮一起保证「红点 = 需要你裁决」唯一；圆点渲染在按钮行尾（`shrink-0`，标签 `flex-1` 把圆点推到最右，不随出现/消失挪动文字））；状态来自打开项目时那次检查 + 每次点击实时复查，**不做轮询**（宿主 = 应用外壳 `AppShell`：左栏收起时 `NavRail` 不挂载，检查与清理都不能只挂在那里；同一时刻的并发请求由 store 合并）（`/status` 每次 2–3 次 PROPFIND，云盘免费额度 600 次/30 分钟）。点击 = 一键状态机（`docs/design/40-cloud-sync.md` §3）：未配置 → 跳设置页并选中「备份 → 云端备份」（**跨页意图经 `stores/cloud.ts` 一次性下传**；设置页二级 tab 的选中态仍不进 URL、刷新回落默认项）；未打开项目 → 禁用；已同步 → toast 提示已是最新；有未推改动 → 直接推送（**但若 `local.backupStale`（有改动未进最新备份）→ 不直接推，改弹 `cloud-stale-backup-dialog`**——两个等权选项：`[立即手动备份并推送]` / `[上传旧备份]`）；**已同步 + `local.backupStale` → 同样弹该框**（`backupStale` 不随同步前移：推过旧包后状态就是「已同步」，此时说「已是最新」会撒谎）；云端更新且本机无改动 → 弹 `cloud-pull-confirm`；冲突 → 弹 `cloud-conflict-dialog`；云端不可达 → toast 错误文案（强调本地功能不受影响）。在途 `loading` 防连点。

**`cloud-backup-panel`（云端备份）** — 三段，每段一张 `card`（`section-title` 标题 + 说明行）（**自动推送说明行须写全触发口径**：**随自动备份频率触发**（创作数据有变更 × 最新备份已涵盖）/ 两次自动推送至少间隔 `AUTO_PUSH_THROTTLE_MS`（节流，不是排程）/ 关闭项目与手动备份各触发一次（不受节流；**关闭项目那次在「有改动未进最新备份」时跳过**）/ **创作数据 = 正文、参考资料、大纲、项目设置 + 项目规则（`AGENTS.md`）**；**聊天记录不进包、不会上云** / **自动备份频率关闭时不排程定时自动推送**（手动备份成功与关闭项目仍各触发一次；推的只能是已存在的本地备份，见 `docs/design/40-cloud-sync.md` §5）；**开着自动推送但频率为「关闭」时，开关下显示一行 `caption-text` 条件提示**：「当前自动备份频率为「关闭」→ 自动推送不会触发（至少选一个备份频率）」；**`backupStale` 提示行**（恒在状态行下）：`local.backupStale` 为真时显示一行 `caption-text`——「本机有改动未进最新备份（最新备份：<备份文件名>）——云端只会上传旧份，先『立即备份』（或点左栏『同步云端』时选择处理方式）」（**不弹窗、不阻塞**；自动推送在该状态暂停，直到用户备份一次或选择上传旧份）。
自动路径最近一次失败以一行 `caption-text text-destructive` 显示（来自 `status.local.lastAutoPushError`，**任何一次推送成功**即消失，**不弹窗**；`CLOUD_CONFLICT` 时同一行补一句行动指引「用上方『推送到云端』手动裁决（冲突时可在裁决框选择用本机覆盖云端）」））：

1. **账号配置**：`url` / 用户名 / 应用密码 / 设备名四个 `input`（密码**从不回传** → 输入框恒为空，**占位符随状态变化**：未保存过「应用密码」、已保存「应用密码已保存（留空则不修改）」，并在其下给一行 `caption-text`「应用密码已保存（接口从不回传密码，所以这里不回显；要改就直接输入新密码，留空 = 保持不变）」——否则用户输完密码保存后看到空框会以为没存上；**设备名只在「配置里有值」时预填**（没设过 → 输入框留空，说明行给出当前派生值「留空 = 用本机名 <生效值>」）填了并保存 = 固定为它，清空保存 = 删掉配置值、重新跟随 hostname）+ `button-default`「测试连接」+ 主操作「保存」（`button-primary`，`loading` 防连点；未改动时禁用）。下方 `caption-text` 两句：凭据以明文保存在本机 `.ai-editor/cloud.json`（权限 600）；免费账户上传流量有限（如 1GB/月），自动推送会消耗配额。
2. **自动推送**：antd `Switch` + 一行说明（**随自动备份频率触发**、创作数据（正文、参考资料、大纲、项目设置 + 项目规则）有变更且最新备份已涵盖时才推、两次自动推送至少间隔 `AUTO_PUSH_THROTTLE_MS`（节流窗口，不是排程）；关闭项目与手动备份会额外触发一次；聊天记录不进包、不会上云；**频率关闭时不会自动推送**（说明行原文；实际仅定时排程停止，手动备份成功与关闭项目仍各触发一次））；`autoPush === true` 且 `config.backupFrequencyMinutes === null` 时，开关下另给一行 `caption-text` 条件提示（文案见上一段，不弹窗、不禁用开关）。
3. **同步状态**（按反馈统一）：**三行同字段同顺序**——`云端最新份` / `本机最新份` 均为`时间 · 类型[ · 标签] · 设备[ · 人物N · 设定N · 章N] · 大小`（统计段仅小说工作区；同一工作区内缺项**不省略**，标签可选；用户要能逐项对齐着看）；`上次同步` = 时间 + 该次同步的备份文件名（不再单列「本机已推份」那套另一格式，也不声明方向——服务端只记那份名）；**云端最新份行尾给相对判定徽标** `云端更新` / `本机更新` / `相同`（`compareBackupTime`，任一侧缺失则不显示）——解决「看不出哪份更新」；`本机份列表读取失败` 时本机那份显示「（读取失败——见下方提示）」而不是「无可用备份」；**状态行**（三态文案）；云端检查失败的 `errorCode`）+ **云端份列表（时间倒序 ≤ 5 行，行语言同 `data-row`，行尾标「云端最新」、行内 `button-default`「拉取」任一份）** + 动作 `button-default`「推送到云端」/「拉取云端最新」 + `cloud-pull-confirm` 确认框（**与左栏「同步云端」共用同一个实例**，宿主挂 `AppShell`——两处入口文案必须一致；复用 `ConfirmDialog`：云端那份元信息 + 两句后果声明；**确认按钮走 danger**——拉取会覆盖三文件与项目规则，红色警示比主色更诚实，与本地 restore 的 `[加载]` 同口径）。失败态：**一行错误文案**（`statusFailed` 时「云端配置读取失败，请刷新页面重试」；`local.lastAutoPushError` 时自动推送失败行；**测试连接失败的完整文案也落在这一行**——`break-all` 可换行，因为服务端错误里会带上游响应片段，长度可达数百字符）。**toast 只给摘要**（超过约 80 字符截断加「…」，后接「（详见下方状态行）」）：antd `message` 单行会截断长文案，完整信息必须在面板里可见；未配置：一行引导文案（「填写地址与用户名/应用密码并保存后即可测试连接」）。**刻意不做**独立「重试」按钮与 `empty-state`（面板本身随每次操作刷新，重试入口冗余）。

**`cloud-pull-confirm`（拉取确认框）** — 复用 `components/ui/dialog.tsx`（受控）：展示云端那份的元信息（时间 / 类型 / 标签 / 设备 / [统计（仅小说）] / 大小）+ 两句后果声明（「本机当前状态将先自动快照到本地备份」「正文/参考资料/项目规则会随覆盖被云端那份替换（包内没有规则时本机规则会被清除）；本机对话历史不受影响——会话不进云端」）；Footer = `[取消]` + `[拉取]`（**danger**：拉取会覆盖三文件与项目规则，与本地 restore 的 `[加载]` 同口径）。

**`cloud-stale-backup-dialog`（旧备份上传确认框）** — 同款对话框：一句说明（最新一份本地备份早于最新改动，云端若现在同步只会拿到旧内容）+ 两个等权 `button-default`：`[立即手动备份并推送]`（先 `POST /project/backup` 生成新格式备份、再推送）/ `[上传旧备份]`（照推当前最新那份；**本机没有任何备份时该按钮禁用**并提示先「立即备份」——服务端会 404）——**不用主色也不用 danger**：两者都是合法选择。
**`cloud-conflict-dialog`（冲突裁决框）** — 同款对话框（**单点宿主挂 `AppShell`**：左栏「同步云端」与面板共用同一实例，左栏收起时也弹得出来；推送撞冲突时由 store 直接打开它，面板不再走行内入口）；并排对比「云端那份」与「本机最新份」（时间 / 设备 / [统计（仅小说）] / 大小）+ 一句「两边都会各留一份备份」；Footer = `[保留云端（拉取覆盖本机）]` + `[用本机覆盖云端]` —— **两个选项等权，两个都用 `button-default`（不用主色、不用 danger）**：任何一方都不比另一方“正确”，主色按钮会诱导误点。**「保留云端（拉取覆盖本机）」必须带上对话框里展示的那一份（`fileName` 显式传入）**——不能只写「拉取云端 head」：对话框与点击之间云端可能又多了新份，界面承诺与实际动作必须一致。**本机没有任何备份时**「用本机覆盖云端」禁用并提示先「立即备份」（服务端会以 404 拒绝空推送）；**「本机最新份」读取失败与「真的没有备份」必须区分**——读取失败时该行显示读取失败并禁用依赖它的按钮，不得显示成「本机还没有备份」（那是把故障说成事实）；失败文案（含强推后仍冲突）就地显示在框内，**关闭框不清除状态**——角标会继续亮，可再次强推（force 不是一次性动作）。


> 本小节全部形态**不新增色值/字号/圆角**：沿用 `input` / `select` / `button-default` / `button-primary` / `data-row` / `type-badge` / `caption-text` / `empty-state` 与既有 token 档。新增 antd 组件仅 `Switch` 与 `Badge`（均走全局 seed token 派生，无组件级覆盖）。

### 根首页（`#/`）：工作区分区

**根首页 = 工作区聚合入口**，按 `kind` 分区渲染（同一页，不是两个页）：

| 分区 | 内容 |
| :--- | :--- |
| **小说** | 「书架主页」形态，标题行 + 行列表 |
| **文风练习** | **预置作家卡列表**（作家名 `section-title` + 一行作家介绍摘录 `caption-text` + 状态行：未开始 / `N 篇范文 · 最近更新 …`）。点已有数据卡 = 打开（落 `#/practice`）；点未开始卡 = **懒创建**（`practice/<作家名>/` 三文件 + `author_id`）再打开——**该目录已存在（用户曾手建）时直接打开它**，不报错（未识别 `author_id` 的目录不在本分区列出，报错等于死路）；**书库未到时卡片禁点**（不是点了没反应）。**无「新建练习区」入口**（作家为产品预置，不可新建、不可改名；工作区显示名可在当前工作区条重命名，`author_id` 不变，卡片标题仍是作家名）。**`author_id` 缺失 / 未知的存量练习工作区不列出**（目录留盘、备份包与云端份不受影响）。排序：已有数据的在前（`updatedAt` 倒序），未开始的按预置清单顺序垫后 |

两个分区各带一行 `section-title`；某分区为空时给一行 `caption-text` 引导文案（不渲染空卡片）。**当前打开的工作区高亮仍按项目 id 判定**（`GET /project/list` 回传 `id` 与 `kind`）。

**读不出的工作区（`project.json` 损坏）：不列但记账** — `GET /project/list` 用 `unreadable` 回传这些目录（**两个 `kind` 目录共用一张表**，所以提示渲染在**两分区之上**）；根首页给一条 `error-banner`（布局按条数选：单条 `row`、多条 `stack`，恒带「重试」），逐条列目录名与路径（原始错误消息进 `title`），文案说明「project.json 读不出来，在文件管理器里修好或删掉该目录后重试」。**不静默跳过**：跳过与丢书无法区分；单个坏目录也不再让整张书架 500。

### 书架主页（`#/` 小说分区）

**当前态按项目 id 判定**（不是书名）：当前打开那行仍走 `bg-primary/10 ring-1 ring-primary/30 ring-inset` 淡染面 + 「已打开」徽标（`GET /project/list` 已回传 `id`）；行尾徽标区依次是相对时间。

**行内行动作（不得嵌套在整行按钮里）**：行容器用 `<div>`——**内层「打开」区**（书名 + 徽标 + 时间，可点 = 打开 / 继续创作）+ **行尾 `icon-button` 垃圾桶**（`title` / `aria-label` = 删除书籍，恒贴行尾，同其余列表行）；当前书条（导出 / 重命名那行）并列第三个 `button-default`「删除」。**为什么必须拆**：HTML 不允许按钮嵌按钮，整行按钮 + 行尾图标按钮是无效结构（点击冒泡成「打开」）。

**`book-delete-dialog`（删书确认框）** — 复用受控 Dialog：书名 + 两行后果（本地目录与 `.backups/` 一并删除、不可恢复；已启用云备份时会先把当前状态推送到云端）+ **默认不勾选的复选项「同时删除云端备份」**；Footer = `[取消]` + `[删除]`（**danger**）。云前置推送失败 → 框内错误文案 + Footer 换成 `[取消]` + `[仍要删除]`（danger，`force` 路径；文案写明「最新改动不会上传云端」）。删除成功后回书架，并刷新书架 / 项目配置 / 云端状态。

**`cloud-remote-books-dialog`（从云端恢复，新机器路径）** — 书架「导入备份」旁并列 `button-default`「从云端恢复…」（打开即拉 `GET /cloud/remote-books`；未配置云盘由服务端 409 引导去设置页云端面板，复用跨页意图）：可滚动行列表（`data-row`）= 书名（解析不出回退目录名）+ `caption-text` 元信息（最近备份时间 · 份数 · 大小）+ 行尾状态——「本机已有」置灰（`type-badge`）/ 该目录无备份置灰 / 可导入行给 `button-default`「导入」；导入成功关框 + toast + 刷新书架（**不自动打开**，与导入备份一致）。

**`export-book-dialog`（导出类型）** — 当前工作区条「导出」先弹受控 Dialog（不直接下载）：标题 `导出《书名》` + **章区间**（非项目项且存在可选章时显示两个 antd `Select`「从这一章」「到这一章」，可留空 = 全文，编号仍按全书章号，每次打开重置为空；在途禁用）+ **竖排单选项**（antd `Radio.Group`，默认选中第一项）+ Footer `[取消]` + `[导出]`（primary；在途 disabled + loading，沿用导出防连点）。

| 选项 | caption（`caption-text`） | 产物 |
| :--- | :--- | :--- |
| `项目压缩文件`（默认） | `{书名}.zip · 三文件 + 项目规则/提示词（若有）· 可再导入（无损）` | `GET /project/export` |
| `小说文档` | `{书名}-小说文档.zip · 卷/章 markdown 目录树 · 有损` | `GET /project/export-novel` |
| `纯文本` | `{书名}.txt · 整本单文件 · UTF-8 · 有损` | `GET /project/export-novel-txt` |
| `电子书（EPUB）` | `{书名}.epub · EPUB 3 · 卷/章目录 · 有损` | `GET /project/export-novel-epub` |
| `Word 文档（.docx）` | `{书名}.docx · Word · 投稿稿式（A4 / 宋体小四 / 首行缩进）· 有损` | `GET /project/export-novel-docx` |

**「纯文本」的排版勾选**：选中第三项后，在单选组下方（`Radio.Group` 之外）显示 antd `Checkbox`「网文排版（段首缩进、段间不空行；文件名加 -网文）」，默认不勾选、不记忆、在途随导出禁用；勾选只影响该次导出。`exportBookOptions(workspaceKind)` 的可选集口径不变：练习工作区仍只有 `项目压缩文件`，小说工作区五项。

**落盘 = 默认下载目录**（五条都走同一 `<a download>` 管道，**框内无目录选择控件**）。有损提示写在第二、三、四、五项的 caption 里，**不另弹二次确认**（选项本身就是用户的选择；单章页头「导出 markdown」那次确认是另一条路径）。无可见章时服务端 400，框内 toast 报错（「本书还没有章节」）。

**可选导出项按工作区类型收窄**：`小说文档` / `纯文本` / `电子书（EPUB）` / `Word 文档（.docx）` 是小说语义（服务端 `export-novel` / `export-novel-txt` / `export-novel-epub` / `export-novel-docx` 对练习工作区 400 `KIND_MISMATCH`）⇒ **练习工作区只给 `项目压缩文件` 一项**（唯一实现 = `exportBookOptions(workspaceKind)`，调用点不另写过滤）；小说工作区五项。

> 本小节**不新增色值 / 字号 / 圆角**：沿用 `button-default` / `button-primary` / `card` / `data-row` / `icon-button` / `type-badge` / `caption-text` / `section-title` / 受控 Dialog（复选项与单选组都沿用 antd `Checkbox` / `Radio` 走全局 seed 派生；导出类型框不引 Tooltip、不写死样式）。

### 项目概览页（`#/overview`）

**单栅格 bento**（容器查询：内容区 `@container` + `@min-[OVERVIEW_THREE_COLUMN_MIN_WIDTH px]:grid-cols-3`，gap 单值；**不嵌套第二套栅格**）：故事卡 `col-span-2`（一屏**唯一 hero**）、右列 `col-span-1`（继续写作 + 最近会话）；底部状态与计数是**栅格之外的独立一行**（不占 `col-span`）。**断点按内容区宽度而不是视口**（`lg:`）：右栏聊天展开时中栏只剩 ~309px，视口断点仍判「宽屏」会把三列压成 201/92 并出现横向滚动；低于阈值整页退化为单列。阈值单源 = `lib/overview.ts` 的 `OVERVIEW_THREE_COLUMN_MIN_WIDTH`（由测试与 `@min-[...]` 字面量对齐）。**不设「项目信息」卡**（书名在左栏书名按钮、语言降级进底部一行）。**页头常驻**（`section` = `flex h-full min-h-0 flex-col`，内容进内层 `flex min-h-0 flex-1 flex-col overflow-y-auto`；见 DESIGN-layout-components.md §Layout「中栏页头结构」），页头 action = `button-default`「继续写作」（目标 = `resolveWritingTarget(outline, readLastOpenedChapter(config.id))`——单源 = `lib/writing.ts`，含「已软删 / 换书残留 → 回退最近更新」；**解析为 null 时按钮 disabled**，`title` 给「还没有可继续的章」）。**栅格内 span 只允许 {1×1, 2×1, 2×2}，跨列卡成对出现，不得制造空位**。

- **故事卡**（唯一 hero，`SectionCard`）：三字段自上而下 = 一句话主线（单行）/ 故事前提（只读 2–4 行摘要 + 「展开」）/ 故事构思（默认折叠，只显示首行）。**整卡「编辑 → 取消 / 保存」**：默认只读；点 `icon-button`「编辑」后三字段同时变输入控件，Footer `[取消] [保存]`，**只发变更的键（patch 语义；三键都未改则不发请求）**。字段留空 + 保存 = 清空（不另设清空按钮）。草稿 dirty 时：卡头 `save-status`、`Ctrl/Cmd + S` 走注册栈保存；**页内出口（继续写作 / 阅读进度链接 / 最近会话行）先过一次 `confirmLeave()`**，离开页面由 `useUnsavedGuard` 兜底；保存失败用 `save-error` 落在卡底（**不弹成功 toast**）。**上限只在写入侧校验（越界 400），卡内只显示字数计数、不夹逼输入**。`logline` / `premise` **值发生变化**且命中在途对话 → 409（错误文案落在卡底、草稿保留）；**仅改故事构思不会 409**（未提交那两个键）。
- **继续写作卡**：章标题（`section-title` 单行截断 + 「第 N 章」`type-badge`）+ 本章字数（`metadata.textLength` 经 `formatTextLength`）+ `[去写作]`；下方一行 `inline-link`「阅读进度：第 N 章」→ `#/outline/:id`（未设置给「未设置阅读进度 · 去大纲设进度」）。
- **最近会话卡**：3 条（`data-row`：最后一条消息单行截断 + 相对时间；点击 = `setCurrentSession(id)`）；底部「开始新对话」。加载 / 失败 / 空态分别用 `skeleton-block` / `error-banner`（带重试）/ `empty-state`，都落在卡内。
- **底部一行**（栅格外；`caption-text` + `tabular-nums`，项间 `·`）：语言 · 卷 N · 章 N · 场 N · 人物 N · 设定 N · 地点 N · 伏笔 N · 最近更新（`formatRelativeTime`）。计数沿用现有请求（outline + 四个实体 `total`），**不新增端点、不显示「全书字数」**（口径见 DESIGN-rules.md §Rejected）。

**为什么这样切**：写作工具的项目首页不是数据仪表盘（参考与反模式见 `../research/13-overview-page.md`）——一屏只留一张 hero 卡，其余按「我接下来做什么」排序，计数与状态压成一行；计数不占卡、跨列卡成对出现（右侧不留空格）。

### 回收站（`#/trash`）

页头 action = 刷新 + **「全部清空」**（`icon-button` + `color="danger" variant="text"`，`title` / `aria-label` = 全部清空回收站；两侧列表都为空时 disabled）。点击开 `ConfirmDialog`（danger）：描述带两侧**确切数量**（「将永久删除 N 个实体与 M 个大纲节点（含正文、历史、批注与关联），不可恢复」）；确认后在途不可关（`canCloseConfirm`），成功关闭并**就地刷新为空态**（不跳转），失败在框内用 `save-error`。逐条 purge 的图标按钮仍用 `color="danger" variant="text"`（不可恢复操作），软删 / 还原保持常规色。

### 作家文风练习区（练习工作区）

**设计契约见 `../design/60-practice.md`；本节只定视觉与几何，不新增色值 / 字号 / 圆角。**

| 面 | 形态 |
| :--- | :--- |
| **作家介绍（`#/author`）** | 页头常驻模板（`section: h-full min-h-0 flex flex-col` + 内容进内层 `flex min-h-0 flex-1 flex-col overflow-y-auto`）；`card` 面 markdown 渲染（`@ant-design/x-markdown`，**只读**） |
| **作品介绍（`#/works`）** | 同上骨架；每部作品一个 `card`（作品名 `section-title` + 介绍 markdown）；**无编辑入口、无「新建作品」** |
| **作家风格说明（`#/style`）** | 同上骨架；默认渲染态 = `card` 面 markdown（`x-markdown`）；页头右端组 = `[编辑]` `[导入 .md]` `[恢复预置]`；编辑态 = `Input.TextArea`（md 源码，上限取常量）+ `[保存]`（primary）+ `[取消]`；有用户覆盖时给一行 `caption-text`「当前为自定义版本」。**导入与恢复预置都会丢弃当前生效内容 ⇒ 先过受控确认框（`[取消]` + `[确认]`，按钮 danger）**；恢复预置后按钮组只留 `[编辑]` `[导入 .md]` |
| **文风练习列表（`#/practice`）** | 页头常驻模板；**按作品分组**——组标题 = 作品名（`section-title`）+ `caption-text`「N 篇范文」；分组顺序 = 预置作品清单顺序 + 末尾「其他」组（**无样本的组不渲染**），组内按 `updatedAt` 倒序；样本行（`data-row`）= 片段说明（`truncate`；**空着不占文本**）+ `type-badge` 状态（未写稿 / 待点评 / 已点评）+ 相对时间；组内 `[+ 新建样本]`（预选该组作品）；页头右端组 `[+ 新建样本]`（默认「其他」）——**两处在作家未解析（配置未到 / 不在预置清单）时都禁点**（服务端同样按 400 拒） |
| **新建样本弹窗** | 受控 Dialog（复用 `components/ui/dialog.tsx`）：`select` 关联作品（预置作品 + 「其他」；**必选，默认「其他」**；`popupMatchSelectWidth={false}`）+ `input` 片段说明（可空；**导入文件时用文件名预填——仅在该字段还为空的时候，不覆盖用户已输入的说明**）+ 范文 `Input.TextArea` + 「导入文本文件」按钮（`.txt` / `.md`；**编码先试 UTF-8 再回落 GB18030**；超上限 → 框内错误提示且保留原输入）+ 一行 `caption-text` 字数上限（数字由常量插值） |
| **练习详情（`#/practice/:sampleId`）** | 页头 title = 片段说明（空则回作品名，`truncateTitle`），description = 作品名 + 作家名；三段纵向：**范文（只读）** → **我的稿（可编辑）** → **点评卡**；页头右端动作组 = `[抄写]`（`button-default`「抄写」，详情加载后可点；普通左键（`lib/click.ts` 的 `isPlainLeftClick`）先过未保存草稿确认（`confirmDiscardDraft` / `confirmLeave`，同一动作只问一次）再跳 `#/copy/:sampleId`；修饰键 / 中键保留浏览器新标签页）+ 删除入口（`icon-button`，`color="danger" variant="text"`，`title` / `aria-label` = 删除这篇范文样本；详情未加载时不渲染）——物理删不可恢复 ⇒ 受控确认框（danger）先过，成功后回 `#/practice` 列表 |
| **抄写练习列表（`#/copy`）** | 页头常驻模板（title「抄写练习」）；内容顶部统计条 = 三格 `card` 指标（今日抄写字数 / 累计抄写字数 / 累计完成次数；数值 `text-xl tabular-nums` + 标签 `caption-text`，取自 `ai-editor:copy:{projectId}`）；列表按作品分组（同 `#/practice` 的分组顺序与组内 `updatedAt` 倒序），样本行（`data-row`）= 片段说明（`truncate`；空则回作品名）+ `type-badge` 抄写状态（未开始 / 抄写中 / 已完成）+ 进度（有记录时：细进度条 `{colors.surface-muted}` 轨道 + `{colors.primary}` 填充、宽约 64px + 文案 `已抄 X / Y 字`（Y = 本机记录的有效字符总数），`tabular-nums`；无记录不渲染进度条、显示 `—`）+ 样本完成次数（`抄完 N 次`，N > 0 才显示）+ 相对时间；点击整行跳 `#/copy/:sampleId`；无样本时给 `empty-state`（「还没有范文样本」+ 去 `#/practice` 新建样本的链接）；本页不新建样本 |
| **抄写页（`#/copy/:sampleId`）** | 页头 title = 片段说明（空则回作品名，`truncateTitle`），description = 作品名 + 作家名；页头右端 `action` = `[从头开始]` / `[重新抄写]`（`button-default`；未完成显示「从头开始」，完成显示「重新抄写」；受控确认框后重置该样本进度，不重置完成次数与按天字数；不提供删除——删除在样本详情）；页头下进度区 = 进度条（同列表页进度条，全宽）+ 文案 `已抄 X / Y 字 · N%` + 一行实时指标（本次用时 / 速度（字/分）/ 正确率 / 错误次数 / 今日字数 / 累计字数，`caption-text` + `tabular-nums`）；**双栏区** = 固定等分（左右各 `flex-1 min-w-0`、无拖拽手柄、不持久化宽度），`min-h` 取 `COPY_TWO_COLUMN_MIN_HEIGHT`（与字面量类同值）、填满剩余高度，两栏各自独立滚动；高度不足该最小高度时双栏区不被压缩，由页面滚动容器承担整体滚动；窄容器（容器查询阈值 `COPY_TWO_COLUMN_MIN_WIDTH`）改为上下堆叠：范文在上、打字区在下，各占剩余高度一半（`min-h-0`）、各自滚动；两栏均为纸面面板（`rounded-lg border border-border`，不叠 `card` 底色；底 = `var(--paper-bg, {colors.canvas})`，排版用 `toWritingCssVars`：`--writing-font` / `--writing-font-size` / `--writing-line-height` / `--paper-bg`，来源 `ai-editor:writing`；不沿用纸纹与段首缩进），每栏顶部 `caption-text` 标签「范文」/「打字区」；**左栏范文** = 只读、`select-none`、独立滚动，逐字 `<span>` 状态类名用字面量表：未抄 = 低对比度淡色（`text-muted-foreground` 约 35–40% 不透明，临摹纸）、已抄对 = `text-foreground` 实色、当前字 = `text-muted-foreground/40` + 主色下划线（`underline` + `decoration-primary`、2px、`underline-offset-4`；**不改字色、不加底色，不得用实字色**）、错字 = **保留范文原字** + `text-error-text`；空白 / 换行按原排版显示且不参与校验；当前字推进时仅滚入左栏自身视区，重置回到顶部；**右栏打字区** = 纸面容器（几何挂外层 `div`，不挂 `Input.TextArea` 根元素）内 `variant="borderless"`、背景透明的 `Input.TextArea`（固定高度内部滚动、不可 resize、无 `autoSize`、`aria-label="抄写输入"`）；显示文本由状态派生（只拼接已输入有效字符、不含段内空白；按范文 `blocks` 的段落边界自动插入 `\n`——当前字进入后续段落时先补出中间的全部换行，首部空行不显示、完成为止不带尾随换行；已抄对显示范文原字、错字显示当轮用户实际错字；本机记录不存错字 ⇒ 刷新后错字位在右栏回退显示范文原字，仅左栏标红）；每次输入事件（含被拒绝的空白 / 完成态多敲等）结束后都回写派生文本，不依赖状态变化；IME 组合期间不回写显示文本（允许组合文本留在框内），`compositionend` 提交后再对齐派生文本并把光标置于末尾、滚入可视区；只允许末尾顺序输入 + 无修饰 Backspace 回改，屏蔽方向键 / Home / End / 鼠标改光标 / 选区 / Delete / 撤销 / 剪切 / 粘贴 / 拖放与空白输入（空格 / Enter / 全角空格；Tab 保留原生焦点导航）；IME 组合期间不判定、`compositionend` 提交并处理 Chrome / Safari 顺序去重；**完成态** = 页内结果卡（`SectionCard`「本次抄写」：本次用时 / 速度 / 正确率 / 错误数 + 今日 / 累计字数 + 累计完成次数与样本完成次数 + `[重新抄写]` `button-primary`，置于双栏区上方通栏）；完成态可退格回改（不重复计完成次数与字数），完成后额外输入不进入状态与显示；加载 / 坏 id 复用练习详情的加载与缺失组件，错误走 `ErrorBanner`；没有未保存草稿 ⇒ 不注册离开守卫 |
| **自由练习列表（`#/free`）** | 页头常驻模板；平铺 `data-row`（题目 `truncate`；空题显示「（待出题）」）+ `type-badge` 四态（待出题 / 待写稿 / 待点评 / 已点评）+ 相对时间；页头右端组 `[+ 新建题目]` `[让 AI 出题]` |
| **新建题目弹窗** | 受控 Dialog：题目（必填 `input`）+ 写作要求（可空 `Input.TextArea`；上限取常量） |
| **自由练习详情（`#/free/:pieceId`）** | 页头 title = 题目（空则不挂标题，页头写「待出题」）；三段 = **题目卡**（题目 + 写作要求；空题态给 `[让 AI 出题]` 按钮 + 一行 `caption-text` 引导）→ **我的稿** → **点评卡**；页头右端 `action` = 删除入口（`icon-button`，`color="danger" variant="text"`，`title` / `aria-label` = 删除这篇自由练习；详情未加载时不渲染）——「不满意 AI 出的题」的唯一恢复路径 ⇒ 受控确认框（danger）先过，成功后回 `#/free` 列表 |
| **范文块 / 题目卡** | `card` 面 + 只读文本（`whitespace-pre-wrap`，不渲染 markdown）；不给编辑入口 |
| **我的稿** | 纯文本 `TextArea`（**不引块编辑器**）；字体 / 字号 / 行高**间接引用 `--writing-*` 变量**（与写作面一致，**不引 `--paper-bg`**）；页内「保存」按钮（`button-primary`）+ 全站 `Ctrl/Cmd+S`（接入既有保存注册栈，失败由页面错误 UI 承担）；字数 + 已保存时刻；**有未保存输入（`saveState ∈ {pending, saving}`）时注册全站离开守卫**（`useUnsavedGuard`）——**左栏导航 / 浏览器后退先确认；浏览器形态刷新 / 关标签由 `beforeunload` 原生确认；桌面版关窗走 flush 握手（`triggerSaveShortcut()` = 就地保存，保存失败才中止关闭，不弹确认）**；保存成功即解除；删除后跳列表走 `navigate()`（不查守卫），不会误弹 |
| **「让 AI 点评」** | 页内 `button-default`（**有已保存且非空的稿件才可点**）→ 发一条普通用户消息 + 聚焦右栏聊天（流式可见；留痕在会话历史） |
| **「让 AI 出题」** | 空题篇的 `button-default` → 发一条普通用户消息 + 聚焦右栏聊天；AI 经工具写题目与写作要求，客户端收到写库帧后重拉详情 |
| **点评卡** | `card` 面：`summary`（`caption-text`）+ 每个维度一组——维度名（`section-title` 级）+ 四行（**仿写 = 「范文特征」/ 自由练习 = 「风格特征」** / 你的写法 / 引用 / 建议）；引用以引号列成行内文本（`{colors.secondary}`），**不做原文高亮定位**；无卡片时给一行 `caption-text` 空态（「还没点评」） |
| **不做** | 引用高亮定位、卡片导出、评分、维度历史对比、多稿切换、作品增删改、作家介绍 / 作品介绍编辑、双栏 markdown 预览、抄写素材清洗 / 章节切分、独立抄写统计页 / 趋势图、错字历史 / 错误热力图、抄写暂停键 / 跳过字符 / 拼音提示 / 听写 / 单字笔顺、抄写专属连续天数与每日目标、多标签页并发同步、抄写与小说码字统计合并 |

**文案口径**：用户侧只用「范文 / 我的稿 / 点评 / 作品 / 风格说明 / 题目 / 写作要求」——**不出现「画像」「维度校验」「scope」这类设计侧词**。

### 码字统计页（小说工作区，`#/stats`）

**视觉契约**：页头沿用常驻模板（`section: h-full min-h-0 flex flex-col` + 内层 `flex min-h-0 flex-1 flex-col overflow-y-auto`）；**不新增色值 / 字号 / 圆角 / 阴影**，两态都只读 token；图表不引第三方库。

| 区 | 形态 |
| :--- | :--- |
| **导航** | 一级导航第十三项「码字统计」（`BAR_CHART` 图标，`#/stats`），放在「参考资料」之后；练习工作区不渲染（路由守卫同样挡回练习首页）。**「剧情推演」插在「大纲画布」之后、「小说分析」插在「码字统计」之后；「作品体检」在小说分析之后**：一级导航现为十五项：阅读第二项（写作之后），码字统计第十三项、小说分析第十四项、作品体检第十五项（末位） |
| **页头** | `PageHeader` title `码字统计`，description 一行 `caption-text`：`按天累计新增正文字数 · 删除不扣减`；右端不放置换/导入按钮 |
| **摘要** | 四张 `card` 面指标（无阴影）：`今日` / `本月` / `累计` / `码字天数`；值 `text-xl`（20px）+ `tabular-nums`，标签 `caption-text`；窄中栏 2×2，宽中栏 4 列。**「今日」读服务端 `today` 日键的当日值**；**「本月」固定指当前月**，与月历详情「当月」不是同一量（后者跟随翻月）。 |
| **今日目标** | 独立 `card` 面，**全宽放在摘要之后、码字日历之前**：标题行 = `section-title`「今日目标」+ 右端开关（`Switch`）；**关闭态整卡只留标题 + 一行 `caption-text`「每日目标已关闭」，开关必须仍在**（它是唯一重开入口）。主体 = **10×10 = 100 格自绘 CSS Grid**（**不引 antd `Progress` / 图表库**）：每格 = 今日目标的 1%，已填格数 = `goalGridFilled`（向下取整、封顶 100）；已填格恒 `bg-heat-3`，空格 `bg-accent` + `rounded-sm` + `ring-1 ring-inset ring-border`（hairline）；**达标不换格色**，靠文字行主色 + `✓`。网格容器带 `role="img"` + 可读摘要（今日字数 / 目标 / 百分比），100 个格子 `aria-hidden`、不进 Tab 序。宽中栏两栏（网格左约 280px，右侧文案 / 控件），**卡主体自身挂 `@container`，两栏网格类挂在其子元素上（容器不能查询自己；同元素会回落到页面级 `@container`），容器 < `GOAL_CARD_TWO_COLUMN_MIN_WIDTH` 堆叠**（量卡宽，不量页面）；窄端随卡片宽度压缩，不做横向滚动。右侧 = 一行 `tabular-nums`：`{今日字数} / {目标} 字 · {百分比}%`（百分比 = `goalPercent`，floor，可 > 100）+ `连续 {N} 天`；**达标态 = 该行数字改主色 + 尾部 `✓`**；超额时追加 `+N 字`（网格仍满格）。控件 = 目标 `InputNumber`（正整数；非整数按 `precision` 取整后再判范围；范围 / 步进 / 缺省见 `WRITING_GOAL_*` / `DEFAULT_WRITING_GOAL`；合法即写，空值 / 越界不写，失焦回填）+ 写作日 `Checkbox.Group`（周一…周日，`caption-text` 说明「未勾的日子不计入连续天数；全部不勾按每天都要写处理」）。今日 0 字照常渲染空网格，不打 `EmptyState`；**达成不弹任何浮层**（不 toast、不系统通知） |
| **悬浮面板** | 独立 `card` 面（`SectionCard`），放在页面内容顶部（摘要之前；加载 / 错误态也渲染，不被数据失败锁死）：标题「悬浮面板」+ 右端 `Switch`（`aria-label`「码字统计悬浮面板」）；说明一行 `caption-text`：关闭后写作页右下角的统计入口与面板一起隐藏，可在本页重新打开。开关是**全局本机偏好**（`ai-editor:stats-hud`，缺省开），不随书、不进备份 / 云端；与「每日目标」开关互相独立 |
| **码字日历（月历）** | `card` 面；**标题行 = `section-title`「码字日历」+「今天」`button-default`（只放这两项，避免 320px 卡内被月份控件挤压成竖排）**；**下一行 = 翻月导航（`icon-button` 左右贴边 + 当前月份文本居中）**；7 列星期头（`caption-text`）；每格 = 日号 + **仅正字数时显示**当日字数（`tabular-nums`）；格高固定，月历总宽约 320px。**固定按 6 周（42 格）渲染，不足补空位**：月历卡高度恒为 443px（含 1px 边框），避免翻月时下方年度热力上下跳。点击格子选中日期（选中面 `bg-accent` + 1px 主色描边），下方详情行显示：选中日字数 / 当月累计 / 当月活跃天数。**没有独立日期输入框、不引 antd Calendar / DatePicker / dayjs 直接依赖** |
| **码字趋势** | `card` 面；标题 + `Segmented`（`近7天` / `近15天` / `近30天` / `按月`）；自绘柱状图（CSS 高度百分比或 SVG 矩形，柱色 `bg-primary`，轴/hairline 用 token）；每柱原生 `title` 给「日期 · N 字」；图下三行汇总 = 合计 / 日均 / 最高（`caption-text` + 数字）。`按月` = 近 12 个月合计柱 |
| **年度热力** | `card` 面，**全宽放在最后**；标题「码字热力 · 近 365 天」；53 周 × 7 行，周一起始；格子色阶 = `WRITING_HEAT_LEVELS`（0 + 4 正档，单一定义在客户端纯函数，**不得在组件里手写阈值**）：0 用 `surface-muted`，正档用 **GitHub 绿阶 `heat-1..4`**（浅 → 深，深色态用 GitHub 深色阶；见 DESIGN.md §Colors「码字热力色」）；点击格子 = 选中该日并跳到对应月；底部图例 `少 → 多` + 活跃天数（窄中栏活跃天数不右对齐，避免被右下角悬浮球遮挡；宽中栏 `ml-auto`）。**宽中栏周列随可用宽度放大、格子保持正方形**；**窄中栏格子保底 10px（`min-w-2.5`）后横向滚动**，不压缩到不可读 |
| **布局** | 宽中栏（内容宽度 ≥ 常量 `STATS_TWO_COLUMN_MIN_WIDTH`）：摘要 4 列 → 第二行「月历 320px + 趋势 flex」→ 年度热力全宽；窄中栏：全部单列堆叠。**「今日目标」卡内部也是容器查询两栏**（网格左约 280px，文案 / 控件右；< `GOAL_CARD_TWO_COLUMN_MIN_WIDTH` 堆叠；卡主体自身挂 `@container`，两栏类挂其子元素）。**用容器查询，不按 viewport 断点** |
| **状态** | 加载 = `Skeleton`（摘要 + 两块卡骨架）；错误 = `ErrorBanner`（`layout="stack"`，带重试）+ 页内重试（不整页白屏）；无数据 = 摘要显示 0 + 两个 `EmptyState`（「还没有码字记录」/「保存章正文后开始统计」），**不渲染空轴图**。**「悬浮面板」开关卡在加载 / 错误态也渲染**（唯一重开入口不能被统计失败锁死） |
| **不做** | 本次会话卡（悬浮面板负责）、周报 / 月报、最长连续、徽章 / 成就、达成弹窗与系统通知、跨书聚合、设备合并、稿费/云存储、`DatePicker`、图表库、antd `Statistic`/`Tooltip`/`Progress`、统计人工编辑 |

**数据口径**：页面只消费 `GET /api/v1/writing-stats` 的 `days` / `today` / `totalChars` / `totalDays`；月/年聚合与热力档位全部客户端派生（纯函数可测）；目标进度与连续天数同属客户端派生（口径见 `../api/130-api-writing-stats.md`）；**不另建月表、本页不重复请求**。文案用「字数 / 天 / 本月 / 累计」——不出现「正增量」「UTF-16」这类设计侧词；「删除不扣减」只放在页头 description 作为口径说明。

### 当日码字悬浮面板（`stats-hud`）

**形态**：应用级 HUD，宿主 = `components/main-panel/MainPanel.tsx` 的 `<main>`（**必须是绝对定位直接子元素，不能放进 `overflow-y-auto` 内容区**）。只在「小说工作区 + 已打开项目 + 非专注模式 + 面板开关开启」渲染；练习工作区、无项目（未打开 / 已关闭）、专注模式、开关关闭全部不渲染（专注期间追踪器继续，退出专注回来数字仍连续）；书架 / 概览等**仍在已打开项目内**的页面照常显示（应用级，不随页面切换隐藏）。

| 项 | 契约 |
| :--- | :--- |
| **入口** | 「码字统计」`FloatButton`（统计图标）固定在中栏右下、**「问 AI」正上方**：`insetInlineEnd:16`、`bottom:64`（AI 按钮高 40 + 16 底距 + 8 间距）；`zIndex:20`（低于 AI 的 30，不挡入口）；面板打开时入口隐藏，点 X 关闭后入口回来。**面板开关关闭时入口与面板都不渲染**（唯一重开入口 = 统计页「悬浮面板」卡） |
| **面板** | 宽 240；初始占同一槽位（`right:16` / `bottom:64`）；`card` 面 + **浮层阴影（全套设计文档唯一登记值）**；标题行 = `码字统计`（`section-title`）+ 一行 `caption-text`「拖动面板移动」+ X（`icon-button`）。主体两节：**「今日目标」在上**（`caption-text` 小节标题 + 10×10 进度网格 + 一行 `今日 {已写} / {目标} 字 · {百分比}%`；口径同统计页，已填格 `heat-3`、空格 `bg-accent`；**目标关闭 / 统计未加载 / 拉取失败时整节不渲染**）；分隔线；**「本次」在下**（`caption-text` 小节标题 + 2×2 指标：本次码字 / 码字速率（字/时） / 码字时间 / 空闲时间；值 20px `tabular-nums`，标签 `caption-text`）。无按钮、无历史 |
| **拖动 / 持久化** | 整个面板可拖（pointer capture，`isDragging` 时全局 `select-none`）；位置 clamp 在中栏矩形内（左/上/右 8px 边距；**底部预留「问 AI」槽位**，拖到右下极限也不被 AI 覆盖），窗口/中栏尺寸变化后重新 clamp；位置写 `localStorage` `ai-editor:stats-panel`（**只存位置，不存数字**），坏值/越界回落默认槽位。**「今日目标」节延迟出现会改变面板高度 ⇒ 位置收敛必须把它是否渲染纳入依赖**（只观察宿主 resize 不够） |
| **出现 / 关闭** | **面板开关（`ai-editor:stats-hud`，缺省开）关闭时：面板立即关闭、入口隐藏、不自动弹出**；重新打开时入口恢复，并重置自动弹许可（下一次保存可再自动弹一次），不强制立刻弹出。开关开启时：首次章正文**正向变化**自动打开一次；用户点 X 后**本次运行不再自动弹**，但追踪继续，可按入口重开；换书 = 新会话，重新允许自动弹。X 仍不写持久化（刷新后按开关的缺省自动行为恢复） |
| **会话范围** | 同一本书内**跨页 / 跨章保留到应用退出**；**切换小说项目归零**；**不做 30 分钟无输入切会话**（与 WonderPen 的差异是有意的）；刷新 / 退出即清零。「本次码字」只加正向文本增量（删除不扣）；文件导入走覆盖保存、不经编辑器变更 ⇒ 面板不计（当日统计照常计）；粘贴经编辑器变更 ⇒ 计入 |
| **指标计算** | 「本次」：码字时间 = 相邻变更间隔 ≤ `TYPING_ACTIVE_GAP_MS` 的累计（阈值常量单源，客户端纯函数）；空闲时间 = 当前时刻 − 最后变更时刻（秒级刷新，显示 `HH:MM:SS`）；码字速率 = 本次码字 ÷（码字时间/1 小时），窗口过短（< `MIN_RATE_WINDOW_MS`）显示 `—`；三者都只依赖客户端内存态。「今日目标」：读 `GET /writing-stats` 的 `days` / `today`，按 `goalGridFilled` 派生；**不与「本次」增量相加**（不做双口径混算） |
| **不落库** | 会话数字**不进 `data.db`**、不进备份 / 云端 / 导出；**不新增服务端端点**（「今日目标」只读既有 `GET /writing-stats`，是该端点的第三个消费点：仅面板开关开启、可见且目标开启时拉取，触发 = 打开面板 + 章节保存后按 `WRITING_PROGRESS_REFRESH_MS` 节流，**无定时器**）；页面 / 面板「今日」与「本次」是两个口径，必须分节标注 |

**文案**：两个口径必须分节标注——「今日目标」读服务端按天统计（含本次启动前当天字数），「本次」只读进程内会话数字；指标名与用户给出的「本次码字 / 码字速率 / 码字时间 / 空闲时间」一致；不出现「会话」「typing window」等设计侧词。

### 小说分析页（小说工作区，`#/analysis`）

**`text-analysis-page`（小说分析页）** — 一级导航「小说分析」页面（`#/analysis`）。视觉与交互契约见下。

**视觉契约**：页头沿用常驻模板（`section: h-full min-h-0 flex flex-col` + 内层 `flex min-h-0 flex-1 flex-col overflow-y-auto`）；**不新增色值 / 字号 / 圆角 / 阴影**，词云与列表都只读既有 token。

**定位**：把已写出的正文当语料的**纯本地统计**页（不调 LLM、不落库、每次进页现算）；口径见 `../design/80-text-analysis.md`，端点见 `../api/150-api-analysis.md`。

| 区 | 形态 |
| :--- | :--- |
| **导航** | 一级导航第十四项「小说分析」（`AreaChartOutlined`，`#/analysis`），排在「码字统计」之后；练习工作区不渲染（路由守卫挡回练习首页） |
| **页头** | `PageHeader` title `小说分析`，description 一行 `caption-text`：`全书 N 章 · M 字 · 纯本地统计`；`divider={false}`，分割线由紧随的 `Tabs` 承担。**不加摘要卡**（不重复码字统计页的四卡布局） |
| **二级 tab** | antd `Tabs` line 型四项：`词云` / `词频` / `关键词` / `配置`（顺序 = 渲染顺序，**配置恒末位**；**默认 `词云`**——首屏先给整体印象，精确清单在下一个 tab）。**选中态是页面 state、不进 URL、不参与左栏高亮**（同 `tabs` 契约，刷新回落默认 tab）；数据在页面壳**只拉一次**，切 tab 不重新请求（**例外**：在配置 tab 改了口径参数后重新请求一次，见下）；加载 / 错误 / 空态在壳内统一处理 |
| **词云** | 自绘 SVG（`d3-cloud` 只给坐标）：框宽 = 容器宽、框高 = `clamp(WORD_CLOUD_MIN_BOX_PX, 容器宽, 画布高度上限)`（CSS `clamp(min, preferred, max)` 序）、`overflow(false)`、固定随机种子；字号 = `sqrt(次数)` 归一映射到 `[字号下限, 字号上限]`（三个尺寸参数来自配置页，缺省见 [`../design/80-text-analysis.md`](../design/80-text-analysis.md) §5.2，页面不写像素字面量）；**专有词 = `{colors.primary}` + 字重 600、普通词 = `{colors.secondary}`**（不新增色值；`{colors.primary}` 本身就是墨色，仅靠颜色区分不了两类）；hover 给「词 · 出现 N 次」，**点击 = 切到「词频」tab 并把搜索框填成该词**；放不下的词直接舍弃，块底一行 `caption-text`：`已展示 K / 共 N 个候选词 · 完整清单见「词频」`；a11y = 每个词 `<title>` + 同卡内 `sr-only` 有序列表；**词本身不做 Tab 停靠点**（候选数上限 `ANALYSIS_LIMITS.words.max` ⇒ 最坏上百次 Tab，会把键盘用户困住——等价操作在「词频」tab，可搜索且全键盘可达） |
| **词频** | 一张 `card` 内的自绘表（**真 `<table>` 元素**，先例 = `EntityList` 的 `thead`（`bg-muted/50` + `text-xs text-muted-foreground/70` + `font-normal`）+ `tbody` 行；**不用 antd `Table`**）：`#`（`tabular-nums`）/ 词（专有词行尾挂 `TypeChip`）/ 次数（右对齐 `tabular-nums`）/ 覆盖率（右对齐，`62%`，`title` 给「出现在 620 章」）。排序**固定次数降序**（覆盖率排序归关键词 tab，两个视图各占一根轴）。**控件行在 tab 内容顶部**（不进页头：页头控件对三个**数据** tab 不通用）= 搜索框（`w-48`）+ `Segmented`（`全部 / 专有词 / 普通词`），均在客户端过滤；**搜索只覆盖返回的前 `ANALYSIS_TABLE_WORDS` 条**，无命中文案要说明这一点 |
| **关键词** | 两组独立 `card`：「专有词」/「普通词」，组内行 = 词 + 覆盖率 + 次数（`data-row` 行语言），排序按覆盖率降序（口径见 [`../design/80-text-analysis.md`](../design/80-text-analysis.md) §4.3）；每张卡标题下一行 `caption-text` 说明口径（「按覆盖章节比例排序」）；某组为空时该组给一行空态文案 |
| **配置** | 两区各一张 `SectionCard`：**「词云」**（本机 · 全局）：候选词数、字号下限 / 上限、画布高度上限（`Segmented` 三档）；**「统计口径」**（按书）：最小覆盖章数、最小覆盖率（表单按 `%` 输入，存小数）、最小出现次数、`Switch`「专有词豁免」、两张标签输入（停用词 / 保留词，antd `Select mode="tags"`，`tokenSeparators` 收逗号 / 空格 / 换行）。**取值范围与档位一律引 `ANALYSIS_LIMITS`，本行不复述数字**（见 [`../design/80-text-analysis.md`](../design/80-text-analysis.md) §5.2）。**标签 + 说明在上、控件整行在下**（窄屏不压字：320 视口下 label 左 / 控件右会把标签挤成单字竖排）；每区标题行右端「恢复默认」用 **`button-default` + `size="small"`**（同设置页 pi 目录卡的「恢复默认」——文字型操作按钮必须带边框），页尾一个「全部恢复默认」。**无保存按钮**：显示类改动立刻重排词云、不发请求；口径类改动防抖后重算一次（**页尾一行 `caption-text`**：重算中「正在重算…」/ 平时「改完立即生效，不需要保存」；其它 tab 保持上一份数据、不闪骨架）。字段级说明用一行 `caption-text`，**不写技术词**（配置项语义见 [`../design/80-text-analysis.md`](../design/80-text-analysis.md) §5.2） |
| **状态** | **`Tabs` 恒渲染**：加载 = 骨架在「词云 / 词频 / 关键词」三个数据 tab 内；无正文 = 同样只在这三个 tab 内给 `EmptyState`（「还没有可分析的正文」）——**配置 tab 在任何状态下都可进**（空书也要能先调参数，否则用户无处可去）；错误 = `ErrorBanner` + 重试（不整页白屏）；重算失败 = 保留上一份数据 + `ErrorBanner`（配置保持用户刚改的值，不回滚）。**本页加载态自带，不进 `lib/inflight.ts` 的在途读计数**（那套只数 `GET`；分析端点是只读 POST） |
| **图表例外登记** | 词云布局使用 `d3-cloud@2.0.1`（**精确 pin**，仅 `packages/client` 依赖）——这是本设计系统「图表不引第三方库」的**唯一例外**。理由：它只产出坐标，不渲染像素、不带主题 / 坐标轴 / 图例，属**布局算法**而不是图表库；渲染 / 配色 / 交互 100% 自写。版本风险：v2 发布于，升级 = 显式 commit + 全量测试 + **浏览器像素核对**（320px 窄栏下的放词数与压字） |
| **不做** | 章级特征词（BM25 TF-IDF）、范围筛选（卷 / 章 / 时间窗）、导出、情感曲线、句法 / 可读性、词性标注、词云横向滚动、antd `Table` / `Progress` / `Statistic`、**配置随书同步 / 多设备一致**、**内置词表可视化编辑**（只提供增补层）、配置导入导出 |

**文案口径**：用户侧只说「词云 / 词频 / 关键词 / 专有词 / 覆盖率」，配置页只说「词云候选数 / 字号 / 画布高度 / 覆盖章数 / 覆盖率 / 出现次数 / 停用词 / 保留词」；不出现「分词」「token」「IDF」「阈值」「归一化」「归一映射」这类设计侧词。配置项的「按书 / 本机」差异必须写在区标题下的一句话里（换书后口径各自独立、显示参数所有书共用），不能让用户自己猜。

### 作品体检页（小说工作区，`#/health`）

**`diagnostics-page`（作品体检页）** — 一级导航「作品体检」页面（`#/health`）。视觉与交互契约见下。

**视觉契约**：页头沿用常驻模板（`section: h-full min-h-0 flex flex-col` + 内层 `flex min-h-0 flex-1 flex-col overflow-y-auto`）；单列卡片栈（`SectionCard`），**不新增色值 / 字号 / 圆角 / 阴影**。严重级只用既有语义色：`error` = `text-error-text`，`warning` = `text-warning-text`（本页是 `--warning-text` 的唯一消费者；**禁止**把 `{colors.warning}` 当 12px 字色——白底 3.77:1 不达标，见 DESIGN.md §Colors「Warning text」）。

**定位**：把实体 / 关系 / Delta / 伏笔上的确定性规则命中的问题，集中成一份可跳转的只读清单；不调 LLM、不落库、不缓存。口径见 [`../design/85-diagnostics.md`](../design/85-diagnostics.md)，端点见 [`../api/180-api-diagnostics.md`](../api/180-api-diagnostics.md)。

| 区 | 形态 |
| :--- | :--- |
| **导航** | 一级导航第十五项「作品体检」（`AuditOutlined`，`#/health`），排在「小说分析」之后；练习工作区不渲染（路由守卫挡回练习首页） |
| **页头** | `PageHeader` title `作品体检`；description 一行 `caption-text`：`确定性规则检查 · 不调用 AI · 不会修改数据`；右端 `[重新检查]`（`button-default` + `size="small"`，在途 `loading` 防连点）。检查时刻 `generatedAt` 只在摘要行显示，不单独做「上次检查」块 |
| **摘要** | 一张 `SectionCard`：两枚计数（确定矛盾 / 待确认）+ 一行扫描计数（实体 · 关系 · 章 · 伏笔）；`truncated` 时补一行 `caption-text`（「达到扫描上限，结果可能不完整」）；**空书也渲染**（计数为 0），不整块隐藏 |
| **四个区块** | `SectionCard` 顺序固定 = 关系矛盾 / 档案矛盾 / 孤立与幽灵 / 伏笔健康；每块标题右侧计数（`caption-text`）；块内 `data-row` 行（无底色 + `hairline-soft` 分隔；**无 hover 底色**——行本身不可点，避免与可点 chip 的手势混淆）；**不加折叠**——v1 问题量可控，折叠会藏起唯一的内容 |
| **问题行** | 左端严重级图标（`CloseCircleFilled` / `ExclamationCircleFilled`，Filled 变体、语义色，带 `aria-label`）+ 描述（`text-sm`，可换行）+ 行尾引用 chip（`RefChip`：实体 / 章 / 伏笔，`title` 给全名）；**行本身不可点**（避免与引用 chip 的手势冲突），只有引用可点 |
| **引用路由** | 实体 = `lib/entity-paths.ts` 的 `entityDetailPath`；章 = `#/outline/:chapterId`；伏笔 = `#/hooks/:hookId`。不手拼路径、不新造详情页 |
| **状态** | 初载 = `SkeletonBlock`（与四个卡片同几何，圆角 8px）；失败 = `ErrorBanner` + 重试（保留旧结果时只显示错误条）；全页空态 = `EmptyState`（「当前规则集未发现问题」+「体检只跑确定性规则，不等于全文审校」）；**每块自己的空态** = 一行 `caption-text`「未命中」——不隐藏空块（块的存在本身是「这类检查跑过了」的信号） |
| **不做** | 一键修复 / 忽略 / 已读 / 历史趋势 / 导出 / 按问题筛选 / AI 深挖按钮 / 关系图 / 人物 × 章矩阵 / 按章状态快照 / 正文校对 |

**文案口径**：用户侧只说「关系矛盾 / 档案矛盾 / 孤立与幽灵 / 伏笔健康 / 确定矛盾 / 待确认」；不出现「规则 ID」「severity」「analyzer」「快照」这类设计侧词。严重级图标必须有可访问名（`确定矛盾` / `待确认`），不能只靠颜色。

