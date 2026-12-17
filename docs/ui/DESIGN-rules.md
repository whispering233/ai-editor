# 设计系统：规则与登记

> 由 [DESIGN.md](./DESIGN.md) 拆分；颜色 / 字体 token 见 DESIGN.md，布局 / 组件见 [DESIGN-layout-components.md](./DESIGN-layout-components.md)，页面契约见 [DESIGN-pages.md](./DESIGN-pages.md)。

## Do's and Don'ts

### Do

- 颜色只经 antd token / DESIGN.md 登记的值；改色只改 `AntdProvider` 一处
- 用 1px 描边和底色档表达层级；浮层才允许唯一那一条阴影
- 选中态用 `{colors.surface-muted}` 灰面，不用彩色底
- tint 底色只给**用户标签** chip（`data.tags`）；枚举类型/分类徽标一律描边式 `type-badge`（不给类型上 tint；大纲层级按卷/章·场取两档描边，见 DESIGN.md §Colors）
- 字号只用四档（20 / 16 / 14 / 12）；标题一律 `Typography.Title level={4|5}`
- 图标一律 `@ant-design/icons`；尺寸随字号类（14 `text-sm` / 16 `text-base` / 20 `text-xl` / 空态 24 `text-2xl`）；状态用 Filled、操作与导航用 Outlined；**整栏收起/展开 = 视口顶带两角的静态 `PanelToggleIcon`（`ShellPanelToggles`，不随栏宽位移）**；**面板内子栏 = `PanelToggleButton`**（同一面板图标，按**外端锚定**放在 `PanelHeader` `leading` / `actions` 最外端；不随态换向；动态 `aria-label` / `aria-expanded`）；树行折叠仍用单箭头；不用 `DoubleLeft/RightOutlined` 表示整栏；禁 `Border*` / `MenuFold*` / `Vertical*`（见 DESIGN-layout-components.md §Components `icon-button`）。**自持图形三处 = `provider-icon` / `app-mark` / `panel-toggle-icon`**（供应商品牌 logo 走自持 svg 精灵 + 品牌自带色；品牌标记与三栏开关走自持内联 SVG + `currentColor`，无形色语汇、不新增色值——均见 DESIGN-layout-components.md §Components）
- 文字型**操作**按钮带边框（H4 红线）；操作按钮一律直接展示，不收进 `⋯` 菜单。导航入口（左栏 Navigation/Menu 项）不属此列。**唯一例外（2026-12）= 写作页页头的容器宽折叠**：正文列窄于 `WRITING_HEADER_FOLD_MIN_WIDTH` 时低频动作收进「更多」，宽列仍直接展示——判据是容器宽度而非页面身份，且窄列下不折叠就只能裁切
- 思维链默认折叠（流式期间临时展开），不占正文视线
- 中文排版靠系统字体栈；不引入 web 字体
- 尊重 `prefers-reduced-motion`：系统开启「减少动态效果」时关掉骨架脉冲与过渡（唯一实现 = `index.css` 的 `@media (prefers-reduced-motion: reduce)` 块；不逐组件加 `motion-reduce:` 类）
- 写作面偏好只落 `localStorage` 的 `ai-editor:writing`（全局一份，三处共用：写作面 / 练习「我的稿」/ 阅读页）；下传只经 `--writing-*` / `--paper-*` 变量，调用点不得写 `--bn-*`（阅读页的消费者 = `blocknote.css` 的 `.reading-surface`）

### Don't

- 不用营销站那套：紫 CTA、深蓝 hero 带、马卡龙大面积功能卡、胶囊按钮、80px 展示字
- 不用衬线做界面 chrome 与标题（书封同）；**唯一例外 = 写作面的用户字体偏好**（宋/楷/仿宋/等宽，见 DESIGN.md §Colors 写作面偏好）
- 不硬编码色值/色类（`text-blue-500`、`#1677ff`、`rgba(...)` 手写值）——**例外两处**：`html.dark body` 的首帧 FOUC 兜底色（`index.html` 内联脚本，防深色模式闪白）；品牌资产静态文件（`public/brand-icon.svg`——字面色值即 `{colors.primary}` 的浅色值，不经运行时取色，也不被源码扫描替身）
- 不用 `!` 前缀类压 antd 组件样式
- **不要用 Tailwind 类去覆盖 antd 组件根元素上 antd 自己声明的属性**（`width` / `height` / `padding` / `margin` / `font-size` / `color` / `background` / `border` / `border-radius` / `display`）：antd 样式是运行时注入的**无层 CSS**，而 Tailwind 工具类在 `@layer utilities`——按 CSS 级联规范**无层胜出**，此类覆盖会静默失效（历史上满仓 `!` 就是这么来的）。正确做法：宽度/伸缩用**外层容器**承载；具体尺寸用组件 `size`；状态面用组件 `variant`（如 `variant="filled"` = `colorFillTertiary` = `{colors.surface-muted}`）或组件 token（**例外**：`InputNumber` 的外层容器拉不动它——`inline-flex` + 无层定宽，只能 `style`，见 §Known Gaps）
- **不要让 `:root` 的语义变量失去 `--ant-*` 来源**：`cssVar.key` 与 `index.html` 的 `<html class>` 必须同值（见 DESIGN.md §Colors 踩坑段），否则全站语义色集体失效
- 长任务的「进行中」只用真信号（在途禁用 + 已用时），不编阶段进度、不做假进度条
- 不用阴影、渐变、彩色 focus 环、卡片 hover 抬升
- 不引入第二套组件系统（图标只有 `@ant-design/icons`、提示只有 antd `message`、按钮/输入只有 antd）；自绘只限 antd 无对应语义的浮层（文本锚点悬停卡）、业务组件与 `app-mark` / `panel-toggle-icon`（品牌标记与面板开关图标；后者只服务面板开关，不扩散到树行 / accordion / 章节导航）。**弹窗不再是自绘例外**：受控弹窗已换芯 antd `Modal`（见 DESIGN-layout-components.md §Components `dialog`）；**行右键菜单不再是自绘例外**：已换芯 antd `Dropdown`（见 DESIGN-layout-components.md §Components `row-context-menu`）；**Popover / 可搜索下拉不再是自绘例外**：已换芯 antd `Popover` / `Select`（见 DESIGN-layout-components.md §Components 分层原则与 `dialog` 的 Esc 口径）
- 不用胶囊形按钮；不把彩色用于大面背景或正文（**唯一例外 = 用户自选的写作面纸张**：2 档低饱和纸色，默认仍为 `{colors.canvas}`）
- 不在页面里另起一套「刷新中」布尔（单源 = DESIGN-layout-components.md §Components `active-loads`）；也不把写操作的 `saving` / `busy` 混进它

## Rejected（能力否决登记，2026-11）

**为什么单列一节**：否决理由原先散落在组件描述里，结果每换一轮审计者就把同一批能力重提一遍（antd `Tooltip`、`Tree`、`Splitter`、`Tour` 都被重提过）。**新能力 / 新依赖提案必须先在本节落一行**（能力 | 否决理由 | 触发重评条件），没落行的提案不予评审；重评 = 触发条件成立后改这一行，不另起评估文档。**分域**：UI 能力与前端依赖进本节；**非 UI** 的能力 / 依赖 / 工程口径否决进 `../design/00-master-design.md`「不做的能力（跳域否决）」表——两处都是「先落一行再评审」，不在 PR 描述里口头否决。

| 能力 | 否决理由 | 触发重评 |
|---|---|---|
| antd `Tooltip` | 全站 hover 提示 = 原生 `title`（`ref-chip.test.tsx` 有断言守着）；`Tooltip` 会引入第二套浮层与延迟语义 | 需要展示多行 / 富内容提示 |
| antd `Progress` | 长任务只有起止两点，进度只能造假（见 DESIGN-layout-components.md §Components `long-task`） | 服务端提供任务化进度 |
| antd `Statistic` / `Timeline` / `Calendar` | 统计与故事时间线是自绘语义（热力档位单源 `lib/writing-stats.ts`；`Timeline` 页是**故事**时间线，与 antd 展示型同名不同义） | 出现 antd 能力面内、且不自建的新展示需求 |
| antd `Tree` / `TreeSelect` | 大纲 / 设定树要就地编辑、自定义拖拽落点与行尾控件，rc-tree 承载不了：它的拖拽用鼠标**水平位置**（`dropLevelOffset`）决定层级，与现有「行上下半 = 同级前后 / 行中段 = 成为子级 / 空白区 = 排根末尾」三套语义不对应，且空片区落点无对应；`dropIndicatorRender` 写在 props 展开之后（**不可注入**）。收益只有键盘导航与虚拟滚动两项 | 单书节点数百且展开卡顿，或明确要键盘树导航 |
| antd `Splitter` | 三栏与 rail 宽度已有 `resize-handle.tsx` + 持久化 key；换受控 `size` 等于重写高度链与存储时序 | 需要「双击复位 / 折叠动画」之外的能力 |
| CodeMirror 6 / Monaco / shiki（只读代码查看器，2026-12） | 三件能力（行号 / 搜索 / 折叠）已由 `text-block` + 浏览器查找 + 调用点折叠覆盖：`@uiw/react-codemirror` 入口 +53 KB gzip、`lang-markdown` 链 **+176 KB gzip**（拉进 html/js/css 与 lezer），Monaco 主体 1.03 MB gzip 且默认 CDN loader 与桌面离线冲突；且它们是**编辑器语义**（keymap / `contenteditable`），不是只读查看（体积数据：bundlephobia + npm registry，2026-12-04） | 需要**可编辑**的代码 / JSON 高亮（配置文件编辑器升级），或出现千行级大文本的虚拟化需求 |
| 概览页「全书字数」 | 无廉价来源：`writing-stats.totalChars` 是**累计码字正增量**，不是当前正文总长；真书长需遍历全部章正文（新增端点） | 统计页出现权威的「当前全书字数」口径，或概览需要它做进度判断 |
| `@ant-design/charts`（treemap / sunburst 占比图，2026-12） | 单入口 546 KB gzip（整条 AntV 图表栈：图表引擎 + 图分析引擎）换一张图；占比问题已由三段堆叠条 + 组内字数降序 + 「占本层 N%」回答；中栏 ≈692px，一屏只容得下一种主视图（体积数据同上） | 上下文层数从 3 层增到需要层级化面积图，或出现多书 / 多会话对比需求 |
| antd `Form` | 表单状态已有单一模式（每页 `form` + `diffData` 判 dirty），`Form.Item` 会引入第二套校验 / dirty 真相 | 出现跨字段联动校验、手写成本明显更高 |
| antd `Tour` / `Result` / `Watermark` / `Transfer` / `Descriptions` / `Collapse` / `Popconfirm` | 分别撞「不做新手引导」「错误面已由 `error-banner` 收口」「无防泄漏需求」「无穿梭场景」「详情页是单列手排」「折叠头必须 `<button aria-expanded>`」「确认面单源 = `ui.confirm()`」 | 各自场景首次出现时单独提案 |
| `@ant-design/x` `Prompts` / `Welcome` / `Suggestion` / `Think` / `Sources` | 空会话 / 折叠头 / 来源卡都已自研且带本项目语义（异步全文拉取、http(s) 白名单解析、恒显不折叠）；库内折叠头是 `div onClick`，无键盘语义 | 自研件出现维护负担 |
| 第三方 design system（shadcn / Radix 整套）、`@lobehub/icons` | 与「antd token 单源」「`@ant-design/icons` 单源」冲突 | 不重评 |
| `PurgeCSS` / `stylelint-config-standard` / `eslint-plugin-tailwindcss` / `cva` / `tailwind-variants` | Tailwind v4 已按用量生成（产物探针：未用类 0 命中）；`standard` 撞 v4 的 `@theme`/`@utility` at-rule；类序已由 `prettier-plugin-tailwindcss` 负责；变体复杂度集中在 antd token 而非类串分支 | 手写 CSS 超过 ~2000 行，或出现三轴以上变体组件 |
| 画布一键「重新布局」 | 缺失坐标的章自动落网格末尾、已有坐标永不覆盖；一键重排会抹掉全部手工摆位，需二次确认且价值低于摩擦 | 用户反馈摆位乱且无法逐个收拾 |
| 画布框选 / 多选 / 对齐吸附 / 边重连 | 现在只有单卡选中、拖摆、拖连、删边与 MiniMap/Controls；库自带 `selectionOnDrag` / `snapToGrid` / `reconnectable`，按需评估即可，不换库 | 出现「批量移动 / 删除 / 改连」的真实场景 |
| 画布远档恒定屏幕字号 | far 档 26px / 14px 在 0.25 倍率下屏幕约 6.5 / 3.5px，是等比缩放的物理下限；按 `1/zoom` 反缩放要写到 CSS 变量或节点级订阅 | 用户在 0.25 附近仍需要读章名 / 章号 |
| `knip` | 唯一有增量（未用文件 / 导出 / 依赖），但查不到 CSS 自定义属性，且 Tailwind v4 CSS-first 有已知假阳性 | 需要一次性清未用导出 / 依赖 |

> `knip` 一行已于 2026-12-02 条件命中并**执行完毕**：一次性扫描（根目录保留 `knip.jsonc` 与 `pnpm knip`，**不进 CI**）。口径：只报「无人使用」的导出 / 依赖 / 文件；「只在本文件内用、却挂了 export」的 83 处按「不过早优化」不 churn（配置项 `ignoreExportsUsedInFile`）。其余各行否决口径不变。

## Known Gaps

- **深色 token 未公开**：源分析文档明示未提取 Notion 深色值，上表深色列是推断值，只保证 antd 派生一致，未与实机逐项比对。
- **标签 tint 分配规则**：已实现（DESIGN.md §Colors 标签色 —— 名称 hash 取模 3，同名恒同色）；**准入已收口（2026-09）：tint 只给 `data.tags` 元素，枚举类型走描边式 `type-badge`**。新增标签体系时先看现有档位为什么不够，不要另起色表。
- **tint 深色值未与实机比对**：深色态用「同色相 20% 叠色」推断（Notion 未公开深色 token），若日后观感不对，只改 `index.css` 的 `--tag-*` 深色段。（2026-09 换色板时已验算：叠色合成底 + 81% 白字 5.96–6.18 全部达标。）
- **antd 派生色未登记**：hover/active/禁用底、`colorFill*`、浅色色阶由算法派生，DESIGN.md 不复制（避免漂移）。
- **`InputNumber` 的宽度只能走 `style`（2026-12 实测）**：antd 给 `.ant-input-number` 注入 `width: controlWidth`（缺省 90px）且**无层**，`className="w-full"` 会被静默压掉；外层容器铺满也拉不动它（`inline-flex` + 定宽）⇒ 满宽只能 `style={{ width: "100%" }}`（静态值留内联的少数例外之一，同类先例 = `ChatPanel` 的思考块字重）。宽度类这一族**不能按类前缀一刀切**：`Input` 注入的是 `width:100%` + `min-width:0`（`w-full` 冗余无害）、`Select` 不注入宽度（类可用），只有 `InputNumber` 该禁；`max-w-*` 在 `Input` 上同样有效（antd 不注入 max-width）。
- **块编辑器是受控的第二套表皮（2026-09，取代旧「MD 编辑器是独立表皮」）**：块编辑器自带一套排版与配色，不纳入 antd 组件体系；但**改色入口是唯一的**（`blocknote.css` 映射表，见上节），且深浅两态必须各看一遍像素。（早先的 markdown 源码编辑器已整体移除，无第二套编辑器表皮。）
- **插件/第三方浮层未覆盖**：x-markdown 渲染出的表格/引用块样式由库自带，未做 token 映射。
- **x 组件的内部面不可 token 化（已知边界）**：`Conversations` 的会话项选中/悬浮面取 antd 全局 `colorBgTextHover`（浅色 `rgba(0,0,0,0.06)`），该组件只开放 `creation*` 四个 token，无选中面 token——要把它换成精确的 `{colors.surface-muted}` 只能改全局 `colorBgTextHover`（连带 Menu 悬浮面、text 按钮悬浮面），代价大于收益（两值在白底上目测无差）。其他 x 组件（`Sender`/`Bubble`/`ThoughtChain`）同理：内部色由 x 自己派发。
- **写作面的已知代价（`.bn-container` 改 flex）**：工具条是 `BlockNoteView` 的 children（DOM 序在 contentEditable **之后**），靠 `order:-1` 提到视觉最前 ⇒ **视觉序 ≠ DOM/焦点序**（Tab 仍先入正文）；且 `.bn-container{display:flex}` 是**无层 CSS**——将来不要给 `BlockNoteView` 的 `className` 挂 Tailwind `display` 工具类（无层胜出会静默失效）。
- **响应式未细化**：只定义 `<1024px` 的抽屉回退，触屏尺寸与最小点击区未定义。
- **写作面纸张纹理不与文本对齐（有意）**：纹理是装饰级纸张感（间距固定、线色 1.13–1.23:1、默认关闭）。真对齐需锁死行高与段距并放弃标题类块，未做。
- **写作面字体在缺字族的系统上会退化**：Linux 常见发行版无宋/楷/仿宋族，回落 `serif` 通用族（观感不保证）；「不下载 web 字体」优先于字体一致性。
- **纸张深色值未与实机比对**：`#221f19` / `#262522` 按「暖色深色纸」推得（与字色对比 11.10 / 10.54:1 已验算），同 tint 口径——观感不对只改 `index.css` 一处。
- **界面缩放会让 1024px 断点翻档（桌面版，有意）**：`Ctrl/Cmd + =` 走 Chromium layout zoom，125% 起 1280 窗口的 CSS 宽度已到 1024 边缘，150% 起三栏翻成窄屏抽屉形态——与浏览器里按 `Ctrl+=` 同语义。不接受为「布局不变」把上限压到 125%（低视力需要 200%）。口径见 `../design/50-desktop.md` §4.1。

## Iteration Guide

1. 改视觉 → 先改对应设计文档（DESIGN.md / DESIGN-layout-components.md / DESIGN-pages.md / DESIGN-rules.md），再改 `AntdProvider.tsx`，最后改调用点；顺序反了必然产生「文档与实现两套事实」
2. 每次改完跑 `pnpm dlx --package @google/design.md designmd lint docs/ui/DESIGN.md`（error 必须清零；直接 `pnpm dlx @google/design.md lint` 在 Windows 会因 bin 名含点而 spawn 失败——必须用 `designmd` 别名）。**稳定存在的 warning 只有一类**：`orphaned-tokens` 8 条（`hairline` / `hairline-soft` / `hairline-strong` / `paper-cream` / `paper-warm` / `type-badge-border` / `type-badge-border-soft` / `character-role`）——它们只出现在 prose 或由调用点派生，规范没有 border 子 token；实测 2026-12。深浅算法的派生值不登记（避免与实现漂移）是设计取舍，不是 lint 输出
3. 新组件先在 DESIGN.md 的 `components:` 加条目 + DESIGN-layout-components.md §Components 写一行说明，再写代码
4. 需要新色/新字号 = 先问「现有档位为什么不够」，能复用就复用（四档字号、四档圆角是刻意收紧的）
5. 覆盖 antd 组件 token 必须登记进覆盖表；调用点 `!` 前缀类是禁止项
6. 深色模式任何改动都要在浅/深两态下各看一遍（算法派生值随 seed 变化）
7. **改完主题必看像素**：本次 P0 事故（`:root` 映射失效）就是「文档/类型/测试全绿但像素全错」——改 `AntdProvider` / `index.css` / `index.html` 后，至少跑一次浏览器实测（`pnpm start:test-project` 或 `packages/client` 的 headless 探针），确认 `--ant-color-primary` 在 `:root` 有值
