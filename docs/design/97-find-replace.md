# 章内查找 / 替换（写作面）

> 状态：设计定稿。
> 视觉与交互契约 = [`docs/ui/DESIGN-layout-components.md`](../ui/DESIGN-layout-components.md) §Components `writing-toolbar`「查找条」与 `writing-page`；接口唯一新增字段 = [`docs/api/110-api-manuscript.md`](../api/110-api-manuscript.md) §`PUT` 的 `force_snapshot`。

## 1. 定位与边界

- **目标**：在**不离开正文**的前提下定位与局部改写（改名、统一译名、修错别字、查重复用词）。
- **作用面 = 块编辑器组件本身**（`components/blocknote/document-editor.tsx`）：章正文与参考资料正文共用同一实现 ⇒ 两处自动获得。只读预览（章历史抽屉 / 阅读页）不渲染工具条 ⇒ 没有查找条，也不另造入口。
- **匹配粒度 = 单个文本块内**。跨块的句子（中间隔着换行）查不到：替换是块内区间操作，跨块要重建块结构（合并 / 拆分段落），属独立能力（见 §8）。
- **不做**：全书替换、正则、全字匹配、跨块匹配、大小写之外的匹配选项。
- **无副作用**：查找只读；替换经编辑器事务 → 现有自动保存（`AUTOSAVE_DELAY_MS`）→ 现有 `PUT`；不存在第二条写路径。
- **留档能力不对称（已知并接受）**：章正文有 `document_snapshots`（全部替换那次带 `force_snapshot`）；**参考资料正文没有快照体系**（它走实体泛型 `PUT`、无版本戳，属已登记口径）——那里的「全部替换」仍可用，但退路只有编辑器撤销栈（离开页面即失效）。不为此给参考资料新造快照路径。

## 2. 入口、键位与焦点

| 项 | 口径 |
| :--- | :--- |
| 展开 | 工具条右侧「查找」图标（`SearchOutlined`）或 `Ctrl/Cmd+F` |
| 收起 | 条内关闭钮 / `Esc`（焦点还给正文）；换章 / 换路由随编辑器重挂一起消失 |
| 键位接管面 | **仅**焦点位于 `.bn-container` 内时接管 `Mod+F`；其余位置放行浏览器原生查找（调试页 `text-block` 依赖它）。**不得**复用 `isEditableShortcutTarget`（那是全站输入框：写作 rail 搜索框 / 列表筛选框也会命中，会把浏览器查找抢掉）——单源 = `lib/find-replace.ts` 的 `isEditorTarget`（`target.closest(".bn-container") != null`） |
| 条已开时再按 `Mod+F` | 聚焦并全选查找输入（不同步关闭） |
| 带入选区 | 打开时若编辑器有选区、单块内、长度 ≤ `FIND_MAX_QUERY_CHARS` ⇒ 填入 |
| 上 / 下一个 | `Enter` / `Shift+Enter`，或条内 24px 图标钮 |
| `Esc` 优先级 | 条开着 → 只关条、焦点回正文，**不退专注**（与行内补全「有灰字时 `Esc` 只忽略灰字」共用同一条判据链） |
| IME | `isComposing` 期间的按键不拦（不抢组合输入） |

键位常量 = `client/src/lib/find-replace.ts` 的 `FIND_SHORTCUT_KEY`；登记在工具条「命令帮助」弹窗（编辑器内快捷键的去处），**不进**设置页「快捷键」清单（理由同行内补全：只在编辑器里生效）。

## 3. 匹配口径

- 纯文本、块内、按文档顺序枚举；计数显示 `当前 / 总数`，无命中显示「无结果」。
- **大小写**：开关默认关（关 = 不区分）。不区分时用 `escapeRegExp(query)` 后的 `gi` 正则匹配（不调用 `toLowerCase`，也不使用 `u` flag）；中文不受影响。**不用 `localeCompare` / `toLocaleLowerCase`**（平台 ICU 不同，见 AGENTS「排序键必须平台无关」）。
- 空查询 = 不匹配、不显示计数。
- 命中上限 `FIND_MAX_MATCHES`：超过只保留前 N 处并显示「仅前 N 处」——防止超长章 + 单字查询把事务与装饰撑爆。
- **位置不缓存**：命中永远由「当前 doc + 查询」现算（`decorations` 求值即重扫）⇒ 撤销、外部改动、后续编辑之后自动正确。

## 4. 替换与留档

- **单次替换**：一个事务（`replaceWith`）→ 光标落替换文本末尾 → 重扫；一次 `Ctrl+Z` 退一步。
- **全部替换**：**一个事务**（按位置降序应用全部命中）→ 一次 `Ctrl+Z` 整体回退；结果行显示「已替换 N 处」，**不弹 toast**（反馈就在眼前的条里）。
- 空替换串 = 删除（合法）；替换后命中数按新文档重算。
- **留档**：章正文的全部替换 ⇒ 那次保存携带 `force_snapshot: true`（一次性：随该次保存发出，成功或失败后即清除；失败 / 409 不生效），服务端把**被覆盖的正文**强制压一份章快照（绕过节流、去重照旧）⇒ 关窗后仍可在历史抽屉里找回。参考资料正文无此机制（见 §1）。
- **`saving` 期间禁用「全部替换」**（与工具条保存同一门禁），防同章双发。

四时序（服务端两道闸的单源 = `saveChapterContent` 的「内容未变不压」+ `insertSnapshotIfDue` 的「去重 → 节流」）：

| 时序 | 结果 |
| :--- | :--- |
| 替换后 1.5s 防抖内撤销 | 内容与库内相同 ⇒ 一份快照都不压 |
| 替换已保存、随后撤销 | 第一次压了「替换前」；撤销那次不带 force ⇒ 节流窗口内不再压（真过了窗口也只是一份被放弃的版本） |
| 替换时撞 409 | 快照在版本戳比对之后 ⇒ 不压；走现有冲突框 |
| 章从未保存过 | 没有「被覆盖的内容」⇒ 不压 |

## 5. 视觉

- 搜索高亮 = **第四层临时装饰**（前三层 = 补全灰字 / 批注 / 实体）。层级：搜索 > 批注淡底 > 实体点线；三层互不清空。**搜索层永不吃点击 / 悬停**：点命中仍归批注（有批注时）、悬停仍归实体（有实体时），搜索只做视觉标记。
- 其余命中 = 警示色淡底（`color-mix(in srgb, var(--ant-color-warning) 16%, transparent)`）；当前命中 = 同色相 32% 淡底 + `inset` 1px 60% 描边（`box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ant-color-warning) 60%, transparent)`），**不新增色值**（§Colors 硬约束 ①）。
- 条内控件沿用 `search-input` 几何与 `icon-button`；计数 `tabular-nums` + muted。
- 关条即清除装饰（不残留、不影响保存的块 JSON）。

## 6. 实现单点

| 关注点 | 唯一实现 |
| :--- | :--- |
| 匹配 / 计数 / 大小写归一 / 上下一处 | `client/src/lib/find-replace.ts`（纯函数，单测） |
| 装饰层 + 替换命令 + 句柄 | `components/blocknote/find-replace.ts`（同三处既有装饰扩展：`createExtension({ prosemirrorPlugins })` + 句柄） |
| 查找条 UI | `components/blocknote/find-bar.tsx` |
| 第二行挂载 | `components/blocknote/editor-toolbar.tsx` |
| 开关态上报 | `document-editor.tsx` 的 `onFindOpenChange`（页面只用它做 `Esc` 三态链判据；**不扩** `DocumentEditorApi`——没有第二个消费者） |
| 全部替换留档 | `chapter-editor.tsx` 的 `forceSnapshotRef`（**读到即清除**，随下一次自动保存发出）+ `lib/api.ts` 的 `saveManuscript` → `force_snapshot`；参考资料页不注入（无快照体系） |
| 强制压快照 | `server/src/routes/manuscript.ts` 的 `saveChapterContent`（已有 `forceSnapshot`，只把 PUT 字段透出来） |

**命名注意**：客户端 `saveContent(text, { force })` 的 `force` = **略过 `base_updated_at` 冲突检查**（覆盖保存）；本特性的 `force_snapshot` = **为被覆盖内容强压快照**。两者同名不同义，接线时不得互相兼用。

## 7. 验收

1. 匹配纯函数：大小写两态、空查询、块内不跨块、上限截断、无残留状态。
2. 编辑器内：`Mod+F` 只在编辑器焦点内接管（页头 / 工具条输入不接管）；条已开时再按 = 聚焦全选；`Enter` / `Shift+Enter` 循环；`Esc` 关条且不退专注；有灰字时灰字优先。
3. 替换：单次 → 一步撤销；全部（20 处用例）→ 一步撤销；替换后光标位置与计数正确。
4. 留档：章正文替换全部 + 自动保存 → 历史抽屉出现覆盖前正文；1.5s 内撤销 → 历史份数不增；409 时历史份数不增；**参考资料页全部替换不报错、不产生任何快照请求**。
5. 浏览器像素核对（1280 与 360 宽）：条不折出工具条、不与库 tooltip 互相裁切、三层装饰共存可读。
6. `pnpm -r build` / `pnpm typecheck` / `pnpm lint` / 改动包测试全绿。

## 8. 后续（未排期）

- **全书替换**：触发 = 同一名字要改十几章。属多章写入面（逐章 409 报告 + 逐章 `force_snapshot`），必须单独一张卡 + 独立 oracle；先做「全书只读查找 + 命中章计数 + 逐章跳转」，替换仍逐章执行。
- **跨块匹配**：触发 = 句子被换行 / 分段切断搜不到；代价 = 替换要重建块结构（合并 / 拆分段落）。
- **正则 / 全字匹配**：全字需先把 ASCII 边界口径下沉 shared。
