---
version: alpha
name: ai-editor 设计语言（Notion 工作区 × antd v6）
description: 本地优先的写作助手工作台。视觉取自 Notion 工作区（非其营销站）：暖灰纸感中性色、hairline 描边分栏、无阴影、彩色只用于状态与标签；实现基座是 antd v6 的 token 派发（AntdProvider 只覆盖少量 seed 与组件 token），故视觉规则与 antd 语义一一对应、不并存第二套组件系统。
colors:
  primary: "#37352f"
  on-primary: "#ffffff"
  secondary: "#5d5b54"
  tertiary: "#787671"
  quaternary: "#a4a097"
  canvas: "#ffffff"
  surface: "#f6f5f4"
  surface-soft: "#fafaf9"
  surface-muted: "#f0eeec"
  hairline: "#e5e3df"
  hairline-soft: "#ede9e4"
  hairline-strong: "#c8c4be"
  link: "#0075de"
  success: "#1aae39"
  warning: "#dd5b00"
  error: "#e03131"
  tint-sky: "#cce9fc"
  tint-sage: "#d1e2c4"
  tint-yellow: "#ffd800"
  paper-cream: "#fbf7ee"
  paper-warm: "#f2f0eb"
  type-badge-border: "#d94a4a"
  type-badge-border-soft: "#787671"
  character-role: "#b4551f"
typography:
  page-title:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 1.4
  section-title:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.5
  body:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.57
  body-medium:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.57
  caption:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.67
rounded:
  xs: 4px
  sm: 6px
  md: 8px
  full: 9999px
spacing:
  xxs: 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 24px
  xl: 32px
# ⚠ 组件子 token 白名单（规范硬约束，lint 会校验）：
# backgroundColor / textColor / typography / rounded / padding / size / height / width。
# 描边与阴影（border / shadow）不在白名单内——它们只能写在 DESIGN-layout-components.md §Components 的 prose 里，
# 因此 {colors.hairline*} 与 tint 色会稳定产生 orphaned-tokens 警告：属预期，见 DESIGN-rules.md §Iteration Guide。
components:
  page-title:
    textColor: "{colors.primary}"
    typography: "{typography.page-title}"
  section-title:
    textColor: "{colors.primary}"
    typography: "{typography.section-title}"
  body-text:
    textColor: "{colors.primary}"
    typography: "{typography.body}"
  caption-text:
    textColor: "{colors.tertiary}"
    typography: "{typography.caption}"
  placeholder-text:
    textColor: "{colors.quaternary}"
    typography: "{typography.body}"
  link-text:
    textColor: "{colors.link}"
    typography: "{typography.body}"
  success-text:
    textColor: "{colors.success}"
    typography: "{typography.body}"
  warning-text:
    textColor: "{colors.warning}"
    typography: "{typography.body}"
  error-text:
    textColor: "{colors.error}"
    typography: "{typography.body}"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.body-medium}"
    rounded: "{rounded.sm}"
    padding: "{spacing.xs} {spacing.sm}"
    height: 32px
  button-default:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.primary}"
    typography: "{typography.body-medium}"
    rounded: "{rounded.sm}"
    padding: "{spacing.xs} {spacing.sm}"
    height: 32px
  button-text:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.primary}"
    typography: "{typography.body-medium}"
    rounded: "{rounded.sm}"
    padding: "{spacing.xs} {spacing.sm}"
  icon-button:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.tertiary}"
    rounded: "{rounded.sm}"
    size: 28px
  provider-icon:
    textColor: "{colors.tertiary}"
    size: 16px
  input:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.primary}"
    rounded: "{rounded.sm}"
    height: 32px
  select:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.primary}"
    rounded: "{rounded.sm}"
    height: 32px
  select-option-selected:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.primary}"
  menu-item:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.primary}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    height: 32px
  menu-item-selected:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.primary}"
  tabs:
    textColor: "{colors.secondary}"
    typography: "{typography.body-medium}"
  tabs-selected:
    textColor: "{colors.primary}"
    typography: "{typography.body-medium}"
  sidebar:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.primary}"
    width: 160px
  main-toolbar:
    backgroundColor: "{colors.canvas}"
    height: 48px
  card:
    backgroundColor: "{colors.canvas}"
    rounded: "{rounded.md}"
    padding: "{spacing.md}"
  empty-state:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.tertiary}"
    rounded: "{rounded.md}"
    typography: "{typography.body}"
  # 受控弹窗（换芯 antd Modal，见 DESIGN-layout-components.md §Components `dialog`）：内边距/圆角钉回换芯前的值——
  # antd 默认 contentPadding 是 20/24，不钉会让 DialogFooter 的 -mx-4 -mb-4 错位。
  # **宽度不进 token**：按调用点分档（sm 384 / md 448 / lg 512 / xl 576 / 2xl 672），走 DialogContent 的 width prop。
  dialog:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.primary}"
    rounded: "{rounded.md}"
    padding: "{spacing.md}"
  # 错误条（唯一实现 components/ui/error-banner.tsx，见 DESIGN-layout-components.md §Components `error-banner`）：
  # 底色 = error 10% 染色（透明度不在白名单）⇒ 只登记文字/圆角/内边距；字号跟 body（14px）不外推 caption。
  error-banner:
    textColor: "{colors.error}"
    rounded: "{rounded.sm}"
    padding: "{spacing.xs} {spacing.sm}"
    typography: "{typography.body}"
  data-row:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.primary}"
    typography: "{typography.body}"
    padding: "{spacing.xs} {spacing.sm}"
  data-row-hover:
    backgroundColor: "{colors.surface-soft}"
  table-header:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.secondary}"
    typography: "{typography.caption}"
  # 类型/分类徽标（描边式 chip；枚举值的唯一形态，见 DESIGN-layout-components.md §Components `type-badge`）：浅底 + 1px 红褐边框
  # 默认档边框 #d94a4a 两态同值（vs 浅底 3.61:1 / vs 深底 3.34:1）；底与字随主题翻转（浅 10.59:1 / 深 8.96:1）
  type-badge:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.primary}"
    typography: "{typography.caption}"
    rounded: "{rounded.xs}"
    padding: "0 {spacing.xxs}"
  # 标签 tint 三色（按名称 hash 稳定分配，见 DESIGN-layout-components.md §Components `tag`）：**只给用户标签 chip**（`data.tags` 元素），
  # 类型徽标不用 tint（走上面的描边式 `type-badge`）；三色均为浅色底 + 墨字（最低 8.80:1，sky 9.71）
  tag-sky:
    backgroundColor: "{colors.tint-sky}"
    textColor: "{colors.primary}"
    typography: "{typography.caption}"
    rounded: "{rounded.xs}"
    padding: "0 {spacing.xxs}"
  tag-sage:
    backgroundColor: "{colors.tint-sage}"
    textColor: "{colors.primary}"
    typography: "{typography.caption}"
    rounded: "{rounded.xs}"
    padding: "0 {spacing.xxs}"
  tag-yellow:
    backgroundColor: "{colors.tint-yellow}"
    textColor: "{colors.primary}"
    typography: "{typography.caption}"
    rounded: "{rounded.xs}"
    padding: "0 {spacing.xxs}"
  drag-indicator:
    backgroundColor: "{colors.primary}"
    size: 3px
  search-input:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.primary}"
    rounded: "{rounded.sm}"
    height: 32px
    width: 192px
  status-badge:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.secondary}"
    typography: "{typography.caption}"
    rounded: "{rounded.full}"
    padding: "{spacing.xxs} {spacing.xs}"
  chat-bubble-user:
    backgroundColor: "{colors.surface-muted}"
    textColor: "{colors.primary}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
  chat-bubble-assistant:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.primary}"
    typography: "{typography.body}"
  focus-strip:
    backgroundColor: "{colors.surface-soft}"
    textColor: "{colors.secondary}"
    rounded: "{rounded.sm}"
    typography: "{typography.caption}"
  # 实际视觉 = primary 5% 淡底 + 1px primary 25% 描边（alpha 不属 token 白名单，见 DESIGN-layout-components.md §Components `proposal-card`）
  proposal-card:
    rounded: "{rounded.md}"
    padding: "{spacing.xs}"
  dropdown-panel:
    backgroundColor: "{colors.canvas}"
    rounded: "{rounded.md}"
  writing-toolbar:
    backgroundColor: "{colors.canvas}"
    padding: "{spacing.xxs}"
  command-help:
    backgroundColor: "{colors.canvas}"
    rounded: "{rounded.md}"
    padding: "{spacing.md}"
    typography: "{typography.body}"
  toast:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.primary}"
    rounded: "{rounded.md}"
    typography: "{typography.body}"
---

# ai-editor 设计语言

> 事实源：**视觉与布局唯一契约**由本文件与同目录三篇组成：本文件（颜色 / 字体 / 圆角 / 间距 token 与 antd 映射表）、[DESIGN-layout-components.md](./DESIGN-layout-components.md)（布局 / 组件 / antd 覆盖表）、[DESIGN-pages.md](./DESIGN-pages.md)（页面与区域契约）、[DESIGN-rules.md](./DESIGN-rules.md)（Do's and Don'ts / Rejected / Known Gaps / Iteration Guide）。改样式先改对应文档，再改代码；改完跑 `pnpm dlx --package @google/design.md designmd lint docs/ui/DESIGN.md`。
> 拆分文档：[DESIGN-layout-components.md](./DESIGN-layout-components.md) · [DESIGN-pages.md](./DESIGN-pages.md) · [DESIGN-rules.md](./DESIGN-rules.md)

## Overview

**定位**：本地优先的写作助手工作台——三栏密集布局，长时间盯屏，结构化数据（大纲/人物/设定/地点/伏笔/时间轴/关联/参考资料）+ 章级正文 + 常驻 AI 会话栏。**正文在系统内书写（2026-09）**，但视觉主体仍是「创作资料台」：正文页 = **一行常显写作工具条** + 安静的单栏块编辑器（无侧边格式栏、无状态栏），可切「专注模式」把三栏外壳与页头一并收起；资料页维持高密度工作台形态。

**风格来源**：Notion **工作区**（不是 notion.com 营销站）。工作区与营销站是两套语言——营销站的紫色 CTA、深蓝 hero 带、马卡龙功能卡、80px 标题一律不采用；采用其工作区那一半：

- **暖灰纸感**：底色/描边/文字都带一丝暖（`#f6f5f4` / `#e5e3df` / `#37352f`），不是冷灰也不纯黑，长时间阅读更静
- **hairline 分栏**：结构靠 1px 描边，不靠阴影与色块
- **扁平**：零阴影（浮层除外），无渐变
- **安静**：彩色只服务状态与标签；界面本体是灰阶
- **密集**：正文 14px、行高 1.57、控件高 32px——信息密度优先于展示性留白
- **全站无衬线**：中文靠系统字体栈（`PingFang SC` / `Microsoft YaHei`），不下载 web 字体（离线可用）；**无例外（含书封）**——`font-serif` 与书封取色模块已删除（见 §Typography）

**情绪目标**：像一张干净的纸和一支安静的笔——不是仪表盘，也不是玩具。

## Colors

### 文字阶梯（primary → quaternary）

- **Primary (#37352f)**：Notion 的招牌暖炭墨。主文本、主按钮底色、选中态文字——**同时是品牌色与文本色**（antd `colorPrimary` 与 `colorText` 同值）。它不是纯黑，暖度来自 #37 的红分量。
- **Secondary (#5d5b54)**：次要说明、表头、徽标文字、次级按钮文字。
- **Tertiary (#787671)**：metadata、占位说明、图标默认色。
- **Quaternary (#a4a097)**：placeholder、禁用态、最弱的装饰文字。

### 表面（canvas → surface-muted）

- **Canvas (#ffffff)**：内容面板底色（中栏内容、卡片、浮层、下拉面板）。
- **Surface (#f6f5f4)**：外壳底色（左栏、窗口留白区）——比 canvas 暗一档，让面板「浮」出来，但不用阴影。
- **Surface Soft (#fafaf9)**：行 hover、focus 小条等最弱反馈面。
- **Surface Muted (#f0eeec)**：选中态/次级面（菜单选中项、user 气泡、中性徽标 `type-badge` 底色）——**选中靠灰面而不是彩色**。

### 描边（hairline → hairline-strong）

- **Hairline Strong (#c8c4be)**：**交互描边**——输入框静止态、次级按钮边框（antd `colorBorder`：`input/style/variants.js` 与 `button/style/token.js` 的 `defaultBorderColor` 均取此值）——可点性信号比结构描边明确。
- **Hairline (#e5e3df)**：**结构描边**——卡片、表格外框（antd `colorBorderSecondary`）。
- **Hairline Soft (#ede9e4)**：**行分隔**——表格内线、列表行底线（antd `colorSplit`）。**Tailwind 侧唯一写法 = `divide-hairline-soft`**（`index.css` 的 `@theme inline` 里 `--color-hairline-soft: var(--ant-color-split)`）；**不要用 `divide-border/70` 这类手工透明度近似**（`/70` 只是浅色态的巧合，深色态与 `colorSplit` 不等价）。**区块级结构分割仍用 `divide-border`**——两者不是同一档（`border` = hairline，深一阶），不要互相代替。

### 交互与语义

- **Link (#0075de)**：**正文 / 富文本内**链接专用（由块编辑器渲染；`colorLink` token 仍登记给 antd 组件）——与 primary 分工明确：**正文链接是蓝的，界面操作的按钮是墨的**。**UI 文案里的行内可点文本不走本条**（见 DESIGN-layout-components.md §Components `inline-link`）。**2026-12 收口（本批交付）**：`index.css` 的 `@theme inline` 增 `--color-link: var(--ant-color-link)`（类名 `text-link`）——此前 10 处「正文链接」与契约相反：**7 处**写成 `text-primary hover:underline`（`Dashboard` / `character-detail` ×3 / `about-dialog` / `ReferenceDetail` / `ReferenceList`），**3 处**是「常态墨字 + `hover:text-primary`」（`relations-view` / `node-hook-badge` / `character-relations`）；统一为 `text-link`（常态即蓝）。**「点标题就地编辑」不是链接**：它的形态是 `cursor-text` + `hover:underline`（不改字色，先例 = 大纲树 / 设定树），因此 `ReferenceList` 的行标题按钮也按这条改——`hover:text-primary` 在该语义下是错的。`dead-token` 守卫验证新变量有消费者；`link-shell` 守卫只禁**旧的墨色链接写法**（`text-primary hover:underline` 组合串），**不得**按「禁 `text-primary`」写——全仓 30 处主色非链接用法。
- **Character Role (#b4551f 浅色 / #ef8354 深色)**：人物页左栏「角色定位」字色（`{typography.caption}` 小字）。**两态不同值**：原橙 `#ef8354` 当作文字压在白底上只有 2.61:1（12px 小字远低于 4.5:1），所以浅色态用同色相加深的 `#b4551f`（on 白 4.93:1 / on 选中灰面 4.60:1），深色态用原橙（on 深面板 6.24:1）。色相一致（H22 / H18），肉眼是同一个橙的深浅。
- **Success (#1aae39) / Warning (#dd5b00) / Error (#e03131)**：语义三色，只用于状态（成功提示、校验失败、危险操作确认）。
- **Error text（#c02828 浅色 / #f06a63 深色，2026-11）**：错误**文案**专用色（`--error-text`，由 `field-error` / `save-error` 两个 primitive **与裸底文案直接**经 `text-error-text` 消费；红淡底 / 危险操作 / 图标 / 状态标记不用它，见本节末句与 `design-discipline.test.ts` 的 `error-text-shell` 守卫）。**与 Error 分工**：`colorError` 管危险按钮 / 警告图标等**面与图标**；把 12px 小字直接写成 `text-destructive` 时实测不达标（浅色灰底 4.14:1、深色容器底 3.61:1，均低于 WCAG AA 小字号 4.5:1）⇒ 文案单开一对值：浅 `#c02828`（白底 5.87 / 灰底 5.39）、深 `#f06a63`（容器 5.39 / 布局 5.82 / 首帧兜底底 6.09）。**不新增语义**（仍是错误，只是给它一个可读的深/浅档）；值只定义在 `index.css`，`components/antd-tokens.test.ts` 直读该文件断言两态 × 各底色的对比度。**适用面 = 裸底（白 / 灰面 / 容器）上的错误文字**；三类保持 `text-destructive`：① 图标（`ErrorBoundary` 的感叹号）、② **红淡底块里的字**（`error-banner` 的 `bg-destructive/10` 壳、`FeedbackHost` 全局横幅、`compute-preview` 状态冲突块）、③ **状态标记**（提案 `stale`、变更「跳过」——它们标的是数据状态，换成错误色等于把状态说成故障）。守卫 `error-text-shell` 对 ①② 用文件级白名单、对 ③ 用**行级**豁免（`proposal.status === "stale"` / `isSkipped ?`）。另：**红淡底是合成面**，`--error-text` 的实测值不覆盖它，换色前必须先按 alpha 合成重算对比度）。

- **Warning text（#a34700 浅色 / #f0a252 深色，2026-12）**：`warning` 级**说明文字**专用色（`--warning-text`，只在体检页的 `warning` 行使用；**不是** `{colors.warning}` `#dd5b00`——后者白底仅 3.77:1，12px 字不达标）。两态对比度由 `components/antd-tokens.test.ts` 直读 `index.css` 按体检页各底色断言：浅色白底 6.07 / `{colors.surface}` 5.58 / `{colors.surface-muted}` 5.25，深色容器 7.75 / 布局 8.37 / 选中面 7.20。**与 `colorWarning` 分工**：后者管警告图标 / 状态徽标等**面与图标**；状态徽标仍按 `status-badge` 用 `{colors.warning}`，不换成这个文字色。**frontmatter 的 `warning-text` 是通用语义槽（取 `{colors.warning}`），与 `--error-text` 同理：本页用实测的 `--warning-text`，不消费前者。**

### 标签色（tint 系，Notion database property 的回声）

- **tint-sky / tint-sage / tint-yellow**（`#cce9fc` / `#d1e2c4` / `#ffd800`）：3 个浅色底，**只给用户标签 chip**（`data.tags` 元素：设定标签、事件标签、参考资料标签）。**枚举值（类型/分类/状态）一律不用 tint**——卷/章/场、实体类型、端点类型、关系类型、伏笔 `category`、回收站类型全部走**描边式** `type-badge`（DESIGN-layout-components.md §Components；大纲层级按卷/章·场取两档描边，见下）。理由：类型是**枚举**不是用户数据，逐个发彩色只是给每列都上了装饰，读者反而失去「彩色 = 这是标签」的信号；且 hash 取模本来就会撞色，着色并不承载语义。**只做小面积底色，不做大面积背景**。
- **色相分布（要注意的观感事实）**：`sky`(H203) 淡蓝 / `sage`(H94) 浅黄绿 / `yellow`(H51) 亮黄——三档**靠色相拉开**而不是靠深浅：sky 底对白 1.26 与 sage 1.36 / yellow 1.39 本就同一明度档（这版色板走「浅色底」路线），三色彼此色相不接近，所以同屏仍可辨。**为什么不是 5 档**：原 5 档里 `ice`(`#dbeafe`) 与 `sky` 只差明度、`mint`(`#6fb98f`) 是唯一的中间绿（观感偏"墨绿"、与 sage 同色系），三色里真正能一眼分开的只有 3 组 ⇒ 收到 3 档，标签色与「类型描边」的区分度反而更高。
- **`type-badge`（`{colors.surface-muted}` 底 + 1px `type-badge-border` `#d94a4a` 边框 + `{colors.primary}` 字）**：类型/分类徽标的**描边式**强调。底与字**随主题翻转**（浅：`#f0eeec` 底 + 墨字 10.59:1；深：叠色底 `#2c2c2c` + 81% 白字 8.96:1）——不像上一版那样两态恒定，是因为**底色不再自己带色相**（带色相的不透明块才需要锁死字色）。默认档（卷 / 其它枚举）边框色**两态同一值** `#d94a4a`（vs 浅底 3.61:1 / vs 深底 3.34:1，均不低于 3:1 非文本对比阈值）。
  - **大纲层级双档（2026-11）**：卷 = 现有红褐 `type-badge-border`；章 / 场 = 新增 `type-badge-border-soft`（浅 `#787671` / 深 `rgba(255,255,255,.51)`，vs 浅底 3.92:1 / vs 深底 4.84:1）。**软灰表达「下一级」，不是禁用**——「阅读进度」「推演边界」等状态徽标仍用红褐，其它枚举类型也不变。卷行少、承担分区标记，保留红褐；章行多，退到软灰后红褐只留在卷与状态上。
  - **为什么橙/浅红不能做边框**：实测彩色边框压在**灰底**上看不见——橙 `#ef8354` 对 `#f0eeec` 仅 1.43:1、浅红 `#ffb3b3` 仅 1.07:1（1px 线宽下等于没有）。浅色系只能做**面积**（tint 底），做**线**必须中深档。
  - **已知代价**：边框色与语义 `error`（`#e03131`）同色相。描边比实底轻，且徽标位置固定在行首/类型列；若日后混淆，改 `type-badge-border`。
- 营销站那套 bold 黄（`#f9e79f`）与深蓝 hero 带**不纳入**。
- **分配规则（唯一，不维护语义色表）**：按 chip 文案（标签名）做 FNV-1a 哈希后取模 3，选中 tint；**同名恒同色**（跨页一致，无随机、无按状态变色）。字色固定 `{colors.primary}`（3 个浅底上墨字对比 8.80–9.71:1，不需为每个 tint 配前景色）。
- **深色态**：3 色同色相以 20% 不透明度叠在深色面板上（保留色相、不刺眼），字色随 `{colors.primary}` 变 81% 白——**实测这套 3 色在深色态均达标**（叠 `#202020` 后的合成底与 81% 白字对比 5.96–6.18）。**浅/深两套色调只定义在 `index.css` 的 `--tag-*` 段**（与 `AntdProvider` 的 antd 色阶并列——tint 不是 antd token，无法从 seed 派生，也不写成硬编码色值散落各处）。

### 码字热力色（chart，GitHub 绿阶，2026-11）

- **浅色 `heat-1..4`**（`#9be9a8` / `#40c463` / `#30a14e` / `#216e39`）：GitHub 贡献图的浅 → 深绿阶；**深色 `heat-1..4`**（`#0e4429` / `#006d32` / `#26a641` / `#39d353`）：GitHub 深色贡献图（低档暗、高档亮，保证深底可辨）。0 档 = `{colors.surface-muted}`。
- **用于码字热力图块与「今日目标」10×10 进度网格的已填格**（网格已填格恒用 `heat-3`），不参与状态语义、文字与其他图表；值唯一定义在 `index.css` 的 `--heat-*` 段（同 tint 口径，不散落调用点）。

### antd 实现映射（seed token，唯一改色入口）

改色只改 `packages/client/src/components/AntdProvider.tsx` 的 theme 对象；其余色阶由 light/dark 算法派生。

**⚠ cssVar 作用域（踩坑记录，改主题必读）**：antd v6 的 `cssVar` **从不把 `--ant-*` 注入 `:root`**——变量挂在**组件级 class 作用域**上（key 默认由 `useId` 生成，形如 `.css-var-_r_0_`，每个 antd 组件元素带该类；见 `antd/es/config-provider/hooks/useTheme.js` 的 cssVarKey 与 `useToken.js` 的 key 归属）。所以 `index.css` 里 `:root { --primary: var(--ant-color-primary) }` 这类映射会**整体解析为空**——全站 Tailwind 语义色（`bg-card` / `border-border` / `text-muted-foreground` / `bg-primary` / hover 面 / chip 底色 / 拖拽指示线）静默失效：不报错、只有看像素才发现。

**约定（不许改回去）**：`AntdProvider` 的 `cssVar: { key: CSS_VAR_KEY }`（`CSS_VAR_KEY = "ai-editor-theme"`）**必须**与 `packages/client/index.html` 的 `<html class="ai-editor-theme">` 一致——该 class 的定义体只含自定义属性（无视觉声明），把它同时加在 `<html>` 上即等价于 `:root` 作用域，映射才成立。`design-discipline.test.ts` 有守卫断言两处字面量一致。

| antd seed | 浅色值 | 深色值（推断） | 本文件 token |
|---|---|---|---|
| `colorPrimary` / `colorText` | `#37352f` | `rgba(255,255,255,.81)` | `{colors.primary}` |
| `colorTextSecondary` | `#5d5b54` | `rgba(255,255,255,.65)` | `{colors.secondary}` |
| `colorTextTertiary` | `#787671` | `rgba(255,255,255,.51)` | `{colors.tertiary}` |
| `colorTextQuaternary` | `#a4a097` | `rgba(255,255,255,.34)` | `{colors.quaternary}` |
| `colorBgContainer` / `colorBgElevated` | `#ffffff` | `#202020` / `#252525` | `{colors.canvas}` |
| `colorBgLayout` | `#f6f5f4` | `#191919` | `{colors.surface}` |
| `colorBorder` | `#c8c4be` | `#4a4a4a` | `{colors.hairline-strong}`（交互描边：Input 静止态 / Button default） |
| `colorBorderSecondary` | `#e5e3df` | `#2f2f2f` | `{colors.hairline}`（结构描边：Card / Table 外框；Tailwind `--border` 转发的就是它） |
| `colorFillTertiary` | `#f0eeec` | `rgba(255,255,255,.055)` | `{colors.surface-muted}`（选中面/次级面；Menu 选中底、Tailwind `--accent` 均取它） |
| `colorSplit` | `#ede9e4` | `#373737` | `{colors.hairline-soft}`（行分隔：Table 内线 / data-row 底线） |
| `colorLink` | `#0075de` | `#529cca` | `{colors.link}` |
| `colorSuccess` / `colorWarning` / `colorError` | `#1aae39` / `#dd5b00` / `#e03131` | 同 | 语义三色 |
| `colorInfo` | `#37352f` | `rgba(255,255,255,.81)` | `{colors.primary}`（**与主色同值**：antd `Progress` 的默认描边取 `colorInfo` 而不是 `colorPrimary`（`antd/es/progress/style/index.js` 的 `defaultColor`）——不设该 seed 时进度条会渲染成 antd 蓝 `#1677ff`，与深墨设计语言冲突（2026-09 像素实测）） |
| `borderRadius` / `borderRadiusSM` / `borderRadiusLG` | `6px` / `4px` / `8px` | — | `{rounded.sm}` / `{rounded.xs}` / `{rounded.md}` |
| `controlOutlineWidth` | `0` | `0` | 聚焦环宽度 = 0（焦点只靠 1px 描边色变化，见 DESIGN-layout-components.md §Elevation；selector 型组件的环唯一开关） |

**显式覆盖的派生 alias（不是 seed，但同属「人为设定的值」，故登记）**：

| antd alias token | 浅色值 | 深色值 | 为什么必须覆盖 |
|---|---|---|---|
| `controlItemBgActive` | `#f0eeec` = `{colors.surface-muted}` | `#373737` | **选中面**。它由 `colorPrimary` 派生（`theme/util/alias.js`：`= colorPrimaryBg`）——主色 seed 是深墨 `#37352f`，派生的不是浅主色底而是中深灰 `#787771`，压 `colorText`（同为深墨）**对比度 2.26:1 不可读**。同一 token 被 `select` / `dropdown` / `menu` / `pagination` 的选中态与 `tree` / `table` / `cascader` 的行选中共用，故在全局一处对齐到已登记的选中面 |
| `controlItemBgActiveHover` | `#f0eeec` | `#373737` | **选中 + hover 面**。`= colorPrimaryBgHover`（实测 `#6b6a65`）——弹层打开时 antd 会把已选中项自动置为 active，命中 `select/style/dropdown.js` 的 `&-selected&-active { backgroundColor: controlItemBgActiveHover }`，于是 `Select.optionSelectedBg` 这类**组件级覆盖在真实交互路径上完全无效**（2026-09 用户实测「所有下拉选中条目看不清」）。取与选中面同一值：已选中项的面不随 hover 变化，选中信息优先；选中与悬浮仍可区分——antd `optionSelectedFontWeight` 默认 = `fontWeightStrong`（600），**选中项加粗** |
| `colorInfoBg` | `#f0eeec` = `{colors.surface-muted}` | 不覆盖（走算法派生） | **Alert `type="info"` 的面**（`alert/style/index.js` 的 `&-info`）。与选中面同源的坑：`colorInfo` 被设成主色（为 `Progress` 描边）后，antd 由它派生的 info 面是**中深灰**（浅色实测 `#787771`），压 12px 深墨说明文字 **2.7:1 不可读**（设置页「AI 模型」底部常驻说明，2026-09 用户实测）。面取次级面档——与 Tag 默认面同值。深色态不覆盖：那里派生值本就是深面板上的浅一档面 |
| `colorInfoBorder` | `#e5e3df` = `{colors.hairline}` | 不覆盖（走算法派生） | 同上（Alert info 的描边）。与 info 面同一条派生链（`genColorMapToken.js` 的 `infoColors[3]`），覆盖面不覆盖描边则边框仍为中灰 |

**不登记派生色**：hover/active/禁用底、`colorFill*` 系列、深浅算法派生的色阶一律不写进本文件——登记了就必然与 antd 实际派发值漂移。本文件只登记「人为设定的值」。（守卫：`src/components/antd-tokens.test.ts` 用 antd 自己的 `theme.getDesignToken` 算出**派生后**的 token，断言选中面家族（`controlItemBgActive` / `controlItemBgActiveHover` / `controlItemBgHover`——组件级选中面全由其派生：`select/style/token.js` 的 `optionSelectedBg: controlItemBgActive`、`menu` 的 `itemSelectedBg`、`tree` 的 `nodeSelectedBg`、`table` 的 `rowSelectedBg` / `rowSelectedHoverBg` 等）与 `colorText` 的对比度 ≥ 4.5:1，浅/深各一条（半透明面按该模式面板底色合成后再算，否则深色态会得到假值）；另含「裸深墨 seed 时确实 < 4.5」的自检；Alert info 面（`colorInfoBg`）同一条对比度断言。实测：去掉覆盖后浅色报 `controlItemBgActive=#787771 → 2.73:1`、深色同样变红，还原即绿。）

**深色值来源**：Notion 未公开深色 token（源分析文档 `Known Gaps` 明示）——上表深色列是**推断值**：中性面按 Notion 深色工作区观感（`#191919` / `#202020`），文字按 81%/65%/51%/34% 白的阶梯，其余交给 antd `darkAlgorithm`。若日后与实机对不上，只按观感调 `AntdProvider` 一处。

### 块编辑器（`--bn-*`），2026-09

> 实现：写作工具条本身不写色值、不写 `--bn-*` 覆盖、不拼接类名——`blocknote.css` 是块编辑器改色的唯一入口。

章正文与参考资料正文用 `@blocknote/*`（ariakit 变体），它**不套 antd token**，而是由**唯一入口** `packages/client/src/components/blocknote/blocknote.css` 把 `--bn-*` 变量映射到本设计系统的色值/字体（等同 `AntdProvider.tsx` 之于 antd）：

| `--bn-*` 变量 | 本文件 token | 说明 |
| :--- | :--- | :--- |
| `--bn-colors-editor-text` | `{colors.primary}` | 正文文字 |
| `--bn-colors-editor-background` | `{colors.canvas}` | 正文底（**写作面纸张偏好**经 `--paper-bg` 间接覆盖，见下节） |
| `--bn-colors-menu-text` | `{colors.primary}` | 菜单文字 |
| `--bn-colors-menu-background` | `{colors.canvas}` | 菜单底（深色态用 `{colors.canvas}` 深色值） |
| `--bn-colors-selected-text` | `{colors.primary}` | 选中文字 |
| `--bn-colors-hovered-background` | `{colors.surface-muted}` | 悬浮面（与 antd 选中面同一 token，不另起色） |
| `--bn-colors-border` | `{colors.hairline}` | 结构描边 |
| `--bn-colors-side-menu` | `{colors.quaternary}` | 块手柄/加号 |
| `--bn-colors-highlights-*` | 不映射（编辑器自有） | 高亮/颜色选项保留库默认（md 导出本丢弃） |
| `--bn-font-family` | 本文件 `typography.body.fontFamily` | **界面 chrome 的字体**（工具条 / 浮层 / 菜单）：与全站同栈。**写作面字体不走这里**——库把基准字体写在挂在 `.bn-editor` 上的 `.bn-default-styles` 上，登记在 `.bn-root` 的它既到不了正文、又会把 chrome 一起改成衬线（见下节） |
| 字号/行高 | **吃库默认，不个性定制** | 跟排观感冲突再单独收（先吃默认，收敛策略同 antd 侧「先用默认档」） |

**硬约束**：① 块编辑器的改色**只能在 `blocknote.css`**（调用点不得写 `--bn-*` 覆盖、不得内联色值）；② 深浅两态**同源**——映射值全是随 antd 算法切换的变量（`--ant-*`），因此实现为「一段声明 + `.bn-root` 与 `.bn-root[data-color-scheme="dark"]` 两个选择器」（而不是浅/深两段硬值；库自带的深色默认段在构建产物中排在我们之后，必须用同特异性选择器并列才压得住，实测）；两态仍必须各看一遍像素；③ 新增/修订映射必须同步本表（顺序同 antd：先改本文件 → 再改 `blocknote.css`）；④ **用户偏好只能改「值的来源」，不能改映射目标**——写作面偏好（字体/字号/行高/纸张/纹理/段首缩进）由调用侧在容器上设 `--writing-*` / `--paper-*` 变量（`blocknote.css` 里写成 `var(--writing-font, var(--font-sans))` 形式的**间接引用**），**调用点仍不得写 `--bn-*`**，守卫 `design-discipline.test.ts` 不变；
  ⑤ **间接引用要落在「库自己也显式声明过」的那个元素上**，不能落在只是被继承的上游：字号/字体/行高都属此列（库把基准写死在 `.bn-default-styles`（挂在 `.bn-editor`）与 `.bn-block-outer` 上），所以本仓一律写成 `.bn-container .bn-editor { … }` / `.bn-container .bn-block-outer { … }`（0,2,0 压过库的单类 0,1,0）。**2026-09 实测教训**：字体当初按 `--bn-font-family`（登记在 `.bn-root`）做，结果正文 font-family 仍是库的 `Inter…`（被 `.bn-default-styles` 隔断）、而**工具条反而变成了宋体**——两头都错。

### 写作面偏好（字体 / 字号 / 行高 / 纸张 / 纹理 / 段首缩进），2026-09

章正文与参考资料共用的**用户自选书写偏好**（不是新组件表皮：一律经 `blocknote.css` 的间接引用生效）。**唯一存储** = `localStorage` key `ai-editor:writing`（与主题 / 三栏宽度同哲学：纯展示偏好，不进项目文件 / 备份 / 云同步；全站 key 清单见 `config.md`——**不要在文档里写序号**，「第 N 个 key」加一个就腐一个）；全局一份，两处书写面共用。**档位数值的单一定义 = `packages/client/src/hooks/use-writing-prefs.ts` 的常量**（本表是契约；测试锁定档位字面值 ⇒ 改值而不改本表会报红——避免「改值漏改档位」的老毛病）。

| 维度 | 档位（默认加粗） | 变量 | 说明 |
| :--- | :--- | :--- | :--- |
| 字体 | **无衬线** / 宋体 / 楷体 / 仿宋 / 等宽 | `--writing-font` | 全**系统字体栈**（不下载 web 字体）；宋/楷/仿宋按 `Songti SC`/`SimSun`、`Kaiti SC`/`KaiTi`、`FangSong` 顺序回落，最终落 `serif`；等宽落 `ui-monospace`/`Consolas`/`monospace`。**落点 = 正文元素**（`.bn-container .bn-editor`，不走 `--bn-font-family`——那是 chrome 的字体，见上节硬约束⑤）；代码块钉住等宽（库未给 `codeBlock` 设等宽，不钉会被写作面字体带着变衬线） |
| 字号 | 14 / **16** / 18 / 20 | `--writing-font-size` | 库默认正文基准是 16px；标题级别在库内是 em 基准（`3em`…`.8em`）⇒ 改基准字号标题同比缩放，安全 |
| 行高 | **1.5** / 1.8 / 2.0 | `--writing-line-height` | 覆盖库的 `.bn-block-outer{line-height}`（库默认 1.5） |
| 纸张 | **默认（`{colors.canvas}`）** / 米黄 `{colors.paper-cream}` / 暖灰 `{colors.paper-warm}` | `--paper-bg` | 深色态对应值（`#221f19` / `#262522`）同 `--tag-*` 口径写在 `index.css`；实测浅色态字色对比 11.47:1 / 10.77:1，深色态 11.10:1 / 10.54:1（默认底 12.26:1 / 11.10:1）。**默认档不给值**（`var(--paper-bg, …)` 兜回 `{colors.canvas}`）。**落点要写两处**：`.bn-container` **与** `.bn-container .bn-editor`——库给 `.bn-editor` 自己声明了不透明的 `background-color: var(--bn-colors-editor-background)`，只写容器会被它盖住（硬约束⑤ 的又一实例）；工具条底用**同一表达式**（DESIGN 的「纸上一色」） |
| 纹理 | **无** / 横线 / 网格 | `data-writing-paper` | 画在正文底元素上（`.bn-container .bn-editor`，理由同上）；间距 = 常量 `--writing-paper-step`（**唯一定义处 = `blocknote.css`**）；线色 = `{colors.hairline}`（经 `--ant-color-border-secondary`，不另造灰）；实测线 vs 纸底 1.13–1.23:1，**纯装饰**、间距固定、**不与文本行对齐**（有意：标题/列表/图片高度各异，相位必然错开；真对齐须锁死行高与段距、禁用标题类块，得不偿失） |
| 段首缩进 | **关** / 开 | `data-writing-indent` | 开 = 段落首行 `text-indent: 2em`（中文小说惯例）；只作用于段落块，标题/列表/引用不受影响 |

**为什么纸张不算「大面彩色」**：三档中两档是低饱和「纸感」中性色（明度差 ≤1.5:1），默认仍是 `{colors.canvas}`；且它作用面只有书写区，不参与列表/表单/徽标。（DESIGN-rules.md §Don't「不把彩色用于大面背景」的登记例外。）

**为什么字体是中国写作场景的例外**：界面 chrome 一律无衬线（§Typography），但正文书写面上「宋/楷/仿宋」是写作习惯而非装饰；实现不引入 web 字体、不新增字号档（四个字号档位仍受 §Typography 约束——写作面字号是**正文基准字号**，不是新的界面字号档）。

**纹理不再当「纸」卖**：横线/网格只做纸张质感，间距与线色都按装饰级调（默认关闭）——这是与「正文可读性优先」的取舍。

### 首访主题（2026-12）

无 `ai-editor:theme` 持久化值时，缺省跟随系统 `prefers-color-scheme`（首次使用、深色系统的用户不再先闪一帧白）；一旦手动切换，就只认 localStorage。`index.html` 的内联 FOUC 脚本与 `hooks/use-theme.ts` 必须同口径（读同一 key、同一判定）；守卫 = `lib/theme.test.ts` 的真值表 + 一条「FOUC 脚本含 `prefers-color-scheme`」的源码断言。首次跟随只在**无持久化值**时发生——不做「跟随系统」开关，也不在用户切换后继续跟随。

## Typography

**族**：全站单一无衬线系统栈（`system-ui` → `PingFang SC` → `Microsoft YaHei`）。**不下载 web 字体**（本地优先、离线可用、首帧零 FOIT）。

**四档制（唯一字号集合）**：

| 档 | 字号 / 字重 | 用途 | antd 实现 |
|---|---|---|---|
| `{typography.page-title}` | 20px / 600 | 页面标题（每页一个） | `Typography.Title level={4}` |
| `{typography.section-title}` | 16px / 600 | 区块/卡片标题 | `Typography.Title level={5}` |
| `{typography.body}` | 14px / 400 | 正文、表单、列表行 | `--ant-font-size`（14） |
| `{typography.body-medium}` | 14px / 500 | 按钮文字、强调 | 按钮/`strong` |
| `{typography.caption}` | 12px / 400 | metadata、徽标、表头、提示 | `--ant-font-size-sm`（12） |

**删掉的档**：10px、11px、13px、`0.8rem`、18px 不作为独立档存在（旧手写 `text-[10px]`/`text-[11px]`/`text-[0.8rem]` 全部并入 12px）。需要「更小」时是信息层级没设计好，不是字号不够用。

**行高**：正文 1.57（antd 22px/14px），标题 1.4，caption 1.67（antd 20px/12px）。

**无衬线 = 界面 chrome 的规则（唯一例外 = 正文书写面）**：标题、导航、按钮、表格、书封一律禁衬线——旧 `--font-serif` / `--font-heading` 与书封取色模块 `lib/book-cover.ts` 均已删除。**唯一例外 = 用户在写作面自选的字体**（宋/楷/仿宋/等宽，见 §Colors 写作面偏好）：那是「稿纸」而不是界面，且**默认仍是无衬线栈**；「不下载 web 字体」这条对例外同样成立。

**斜体 = 合成倾斜，不是独立字面（2026-09）**：系统栈里的中文没有真斜体，浏览器对 CJK 做合成倾斜（shear）——墨迹会**越出字宽**（16px 两字实测右 2px / 左 1px）。所以斜体标签**不得**挂 `truncate` / `overflow: hidden`（会把最后一字的右缘切掉，实例：DESIGN-layout-components.md §导航与外壳 的「书架」标签）；要防溢出用 `whitespace-nowrap`，确实需要截断的（动态长文本）则补 `pr-0.5` 把 padding 让出来。斜体只用于「占位/非正式」语义（左栏顶部标识、时间轴「未挂载」组标题），正文与按钮不用。

