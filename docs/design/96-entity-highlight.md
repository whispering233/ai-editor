# 内联实体高亮（正文里的档案引用）

写作页正文里把**人物 / 设定 / 地点**的 `name`（人物另含 `alias`）画成只读装饰，悬停显示档案摘要与「查看档案」入口。纯客户端显示层：不调 LLM、不写正文、不新增数据表、不新增依赖。

契约分工：本文（行为与边界）+ `docs/ui/DESIGN.md` `writing-page`（视觉与交互）+ `docs/api/30-api-entity.md`（名录端点）+ `docs/design/95-annotations.md`（与批注装饰层共存）。

## 1. 定位与边界

| 项 | 口径 |
| :--- | :--- |
| 落点 | **仅写作页章正文**（`ChapterEditor` 的编辑器实例）；阅读页、参考资料编辑器、练习页不显示 |
| 实体范围 | `character` / `setting` / `location` 三类、未软删；`hook` / `event` / `timepoint` / `reference` 不参与 |
| 名字来源 | 实体 `name` + `data.alias`（人物常用；词典口径同分析层，三类都读） |
| 显示 | `Decoration.inline` 点状下划线（不落文档、不计字数、不进快照 / 导出） |
| 交互 | **只读 + 悬停卡**；点正文高亮不抢光标（点击仍归批注层 / 正文编辑），只有卡片里的「查看档案」链接导航 |
| 数据 | 新增一个**只读**名录端点；不新增表、不新增列、不改 `SCHEMA_VERSION` |
| 开关 | 写作页页头第三个文字开关「实体」，本机偏好，缺省开 |
| 明确不做 | 阅读页 / 其他书写面、点高亮直接跳转、按类型配色、分类型开关、自定义高亮词表、进 AI 上下文、跨标签页同步、全文搜索 |

## 2. 数据源（名录）

- 端点：`GET /api/v1/entity/directory`（契约见 `docs/api/30-api-entity.md`）。一次返回当前书**全量**未软删的 `character` / `setting` / `location` 条目，**不分页 / 无 `MAX_ENTITY_LIST_LIMIT` 上限**（`listEntities` 是分页列表，不能拿来拼名录）。
- 条目形状 = `EntitySummary + alias?`：`{ id, type, name, alias?, summary, createdAt, updatedAt }`。`summary` 复用列表的 `toSummary`（人物 / 设定 description 100 字截断；**地点补 `description`**，同口径 100 字截断）。
- **schema 组合（契约，不留实现者猜）**：把现有列表摘要 schema 的对象字面量抽成不带注解的 `entitySummaryObject`，现有 `entitySummarySchema`（`z.ZodType<EntitySummary>`）的注解与语义保持不变；名录条目 schema 用它 `.extend({ type: z.enum(DICTIONARY_ENTITY_TYPES), alias: z.string().optional() })` 派生（`type` 收窄为三值联合）。`EntityDirectoryItem` 在 `types/entity.ts` 扩展 `EntitySummary`，`type` 收窄为三值联合 + `alias?`。三类清单单源 = shared `DICTIONARY_ENTITY_TYPES`（顺手消掉 server `routes/analysis.ts` / `inline-completion.ts` 的两处手抄）。
- `location` 的 `description` 是**纯增量**：列表端点与名录端点同时得到该字段，既有字段不删不改。
- 端点只读、无副作用；路由注册在 `GET /entity/:type` **之前**，否则 `directory` 会被当成非法实体类型（路由测试锁定）。
- 客户端只在**开关开启**时拉取：写作页挂载一次 + `notifyDataChanged()`（AI 提案确认 / 工具栏刷新）后重拉；不逐键请求、不轮询。
- 拉取失败 = 本轮不画高亮、不弹错误条（辅助显示层，不阻塞写作）；目录端点自身的错误照常走 API 错误契约。下一次刷新 / 重进页面重试。

## 3. 匹配（单源）

- 词典构建与匹配下沉到 **shared 纯函数**：`buildEntityDictionary`（词条：name + alias，trim、长度 ≥ `MIN_ENTITY_WORD_LENGTH`、去重；长度降序 + 同长码元序）与 `findEntityMatches`（最长优先、不重叠、应用 ASCII 边界）。server 的 `mentions` / `tokenize` / `inline-completion` 与 client 装饰层共用**同一份词典构建**；`mentions` 与 client 装饰层共用 `findEntityMatches`，**禁止客户端另写一份正则**。
- **实现约束**：`findEntityMatches(text, dictionary)` 只吃**整本词典**（目标词过滤留在 `collectCharacterMentions` 的 `wordSet`）；内部**只用 `text.matchAll(dictionary.matcher)`**，调用前把 `matcher.lastIndex` 归零，**禁止 `exec` 循环**——`matcher` 是词典对象上复用的同一个 `RegExp`，泄漏的 `lastIndex` 会让下一次提及 / 分词 / 补全从中间开始，静默少命中。`tokenize` 继续直接用 `dictionary.matcher`（不做 ASCII 边界），`findEntityMatches` 只服务 `mentions` 与客户端。
- 匹配语义与「人物正文提及」一致：纯 ASCII 字母数字词做首尾边界（`Ann` 不命中 `Anna`），中文 / 含符号词按整词；不做空白归一（那是批注引文的口径，不用于实体名）；空词典 → 无命中。
- 按 ProseMirror **文本块**扫描：实体名跨块不画（与批注引文「必须落在同一块」同一边界）。
- 词 → 实体：客户端用名录建 `Map<词, 实体>`；同名 / 同 alias 冲突时取名录顺序（id 升序）第一条，属已知歧义（悬停卡只显示一条，不合并多实体）。

## 4. 装饰层

- `entity-marks.ts`：每个编辑器实例一个扩展（与批注 / 行内补全同构），`set(entries)` 重建词典并刷新装饰；开关关闭或名录为空 → `DecorationSet.empty`。
- 样式只进 `components/blocknote/blocknote.css`（`--bn-*` 映射唯一入口）；通过 `DocumentEditor` 的**可选 prop** 注入，参考资料编辑器与章历史抽屉的只读预览不传 ⇒ 不高亮。
- 每个文本块用 `findEntityMatches` 取全部命中，生成 `Decoration.inline(base + from, base + to, { class: "entity-mark", "data-entity-id": id })`；**一条不写 `state.tr`**，刷新只发空事务（与批注层同一技术路线）。
- 悬停事件走 `handleDOMEvents.mouseover` / `mouseout`：`closest("[data-entity-id]")` 命中即向页面回调 `{ id, rect }`，离开回调 `null`；扩展**不挂 click**（点击留给批注 / 正文）。
- 装饰层不改变文档、不参与保存 / 快照 / 冲突判定 / 导出 / 码字统计。

## 5. 悬停卡

| 项 | 口径 |
| :--- | :--- |
| 打开 | 悬停约 200ms（短延迟，避免扫读时到处弹）；同一时刻最多一张 |
| 关闭 | 移开给短宽限（便于把指针移进卡片）；滚动 / 缩放 / 换章 / 关开关 / 路由离开立即关闭 |
| 位置 | 命中段下方；下方空间不足翻到上方；左右按视口 clamp；`position: fixed` + portal（不被写作面滚动容器裁切） |
| 内容 | 类型（`ENTITY_TYPE_LABELS`）+ 名字 + 别名（有则「别名：…」）+ 摘要（人物 role / description / motivation；设定 tags / description；地点 type / description）+ **「查看档案」**链接 |
| 链接 | 普通 `<a href="#…">`，目标 = `entityDetailPath(type, id)` 补 `#`（人物 / 设定 / 地点各自的详情页）；保住中键 / 新标签页；不新增导航函数 |
| 导航后 | 写作页卸载走既有自动保存 / 离开处理，**不新增守卫**；卡片随页面卸载 |
| 无障碍 | v1 悬停对键盘不可达（装饰节点不可聚焦）；卡片打开后链接可点。作为已知限制登记，不扩第二套键盘交互 |

- **定位单源** = `client/src/lib/entity-card.ts` 的 `entityCardPosition({ anchorRect, cardSize, viewport })` 纯函数（返回 `{ top, left, placement }`）；组件只投射样式，不在 JSX 里算；间距 / 估算宽度常量只在该文件。单测覆盖下翻 / 上翻 / 左贴边 clamp / 右贴边 clamp。

## 6. 开关与偏好

- 本机偏好 key = `ai-editor:entity-highlight`，形状 `{ enabled: boolean }`，**缺省开**；不进项目文件 / 备份 / 云端 / 导出。读取宽容（缺键 / 坏值 / 非对象 → 缺省），写入通知同 tab 的其他读取面（与行内补全开关同一模块级 store 模式）。
- 位置 = 写作页页头动作组最左，紧接「补全 / 自动」之后：`Switch size="small"` + 文字「实体」；`aria-label` = 「实体高亮」。这是页头第三个文字型控件（DESIGN.md 的登记例外同步扩为三个）。
- 关闭 = **不请求名录、不画装饰、不显示悬停卡**；专注模式下页头不渲染，偏好保留，退出专注恢复。
- 名录重拉与开关解耦：关闭期间不拉；重新打开时按当前缓存 / 数据版本再拉一次。
- `AGENTS.md` 的「写作页页头两个行内补全开关」登记同步改为三个本机开关（补全 / 自动 / 实体）。
- **窄列兜底（可执行）**：像素核对记录正文列实测宽与 actions 实测宽；若 1024 视口下溢出，T04 内把三个开关收进既有排版弹层、页头只留图标（偏好 key / 行为不变），同步 `DESIGN.md`；不得静默裁切。

## 7. 与批注共存

| 层 | 样式 | 点击 |
| :--- | :--- | :--- |
| 批注 | 淡底（主色 12%）+ 主色虚线底边 + `cursor: pointer` | 打开抽屉并选中该行 |
| 实体 | **点状下划线**（`--ant-color-text-tertiary`、offset 2px）+ `cursor: help`，无背景 | 不挂 click；悬停显示卡片 |

- 两层叠加（同一段文字既被批注又被实体命中）时两者都可见：批注看底、实体看字下点线；点击仍归批注（批注的点击判定优先，实体层没有 click handler）。
- 光标样式不承诺固定内外层：ProseMirror 决定嵌套顺序，叠加时 `pointer` / `help` 都可能出现，属可接受；**点击归批注**的判定不依赖顺序（`closest` 从最内层向上找）。
- 不新增颜色 token、不按类型着色；实体全站一种样式。
- 批注的行为、数据、契约一律不变；本特性只新增一层装饰。

## 8. 性能、刷新与失败

- 词典 / 正则只在 `set(entries)` 时重建；每个文本块单次扫描（最长优先）；不逐键请求、不缓存到磁盘。
- 千级实体 × 数千字正文按正则单遍扫描；若真实书出现卡顿，先量再优化，不在 v1 预做分片 / Worker。
- 名录载荷：按 2000 实体 × 约 150B 估 ≈300KB，每次进写作页一次、悬停零请求；**不截断**（截断会让一部分名字不画，比大一点更糟），以后要加 limit 必须先改本设计。
- 名录 hook 挂 `Writing.tsx` 页面层（唯一一处 `ChapterEditor` 渲染，不受 `key={chapterId}` 重挂）：**挂载 effect 首拉** + `useDataRefresh` 只负责数据变更后的刷新（`useDataRefresh` 首帧守卫不触发首拉）。
- 名录是书级数据：写作页挂载拉一次，数据变更信号后重拉；换书 / 换工作区随项目单例自然隔离。
- 跨标签页不同步（全站既有边界）；名录失败静默降级（见 §2），不回退成第二套本地缓存。

## 9. 验收与实现切片

**验证**
1. shared 匹配单测：最长优先（`顾明` / `顾明远`）、ASCII 边界（`Ann` / `Anna`）、alias、空词典、重复词；`mentions` / `tokenize` 既有测试全绿。
2. 名录端点：路由顺序（`/directory` 不被 `/:type` 吃掉）、全量（> `MAX_ENTITY_LIST_LIMIT` 也不截断）、过滤软删、alias、地点 description；`toSummary` 的列表口径同步。
3. 客户端：词 → 实体映射、悬停摘要派生、偏好读写、开关关闭不拉名录不画；装饰扩展的源码断言（`Decoration.inline` / `data-entity-id` / 不写 `tr`）。
4. 浏览器像素核对（`ui-verifier`，限 1 本书 / 1 章）：正文里三类实体各一处点状下划线；悬停卡显示类型 / 名字 / 摘要 / 链接；「查看档案」到达对应详情页；关闭开关后下划线消失且悬停无卡；console 0 error；窄列页头不溢出。
5. `pnpm -r build` / `pnpm typecheck` / `pnpm lint`；改动包测试全绿；变异探针（边界判定、开关接线）改坏即红。
6. 路由正反两向：`/entity/directory` 返回名录、`/entity/location` 仍返回列表形状；`findEntityMatches` 连续两次结果相等且 `matcher.lastIndex === 0`；三层装饰（补全 / 批注 / 实体）共存时批注仍渲染且点击归批注；`entityCardPosition` 四条真值表。

**实现切片（复核后进 `tasks.md`）**
1. 匹配单源下沉 shared（词典 + 码元比较 + ASCII 边界 + `findEntityMatches`），server 既有调用点改 import，行为不变。
2. 名录端点（db 全量查询 + `toSummary` 地点 description + shared schema + 路由 + 客户端 API / 类型）。
3. 装饰层（`entity-marks` + 编辑器接线 + 写作页名录 hook + 开关偏好 + `.entity-mark` 样式）。
4. 悬停卡（卡片组件 + 摘要纯函数 + 链接 + 关闭时机）+ 浏览器核对。

依赖顺序：1 → 2 → 3 → 4（2 依赖 1 的 shared 常量 / barrel；3 依赖 1 + 2；4 依赖 3）。T01 / T02 都会碰 shared barrel，按此串行，不并行。

**返工风险**
- 词典移动会碰分析 / 提及 / 行内补全三处；先跑既有测试锁定行为，再改 import。
- 页头第三个文字开关在窄列可能溢出；像素核对必须覆盖窄列，若溢出回到本设计先改布局口径（不静默裁切）。
- 悬停卡与批注层叠加的 DOM 顺序由 ProseMirror 决定；只保证「点击归批注、悬停归实体」，不依赖具体嵌套顺序。
- 同名实体 / alias 冲突是已知歧义，不在 v1 做多实体合并。

## 10. 明确不做

1. 阅读页 / 参考资料编辑器 / 练习页的内联高亮。
2. 点正文实体名直接跳转、或把实体名做成按钮 / 链接（会抢编辑光标）。
3. 按人物 / 设定 / 地点分别配色或分别开关（v1 一个总开关、一种样式）。
4. 自定义高亮词表 / 别名扩展 / 未建档专名扫描（后者是独立候选）。
5. 把实体名录或高亮结果注入 AI 上下文；不新增工具、不改 `search_entities`。
6. 新表 / 新列 / 迁移 / 索引；名录端点只读，不改任何数据。
7. 全文搜索、跨章收件箱、跨标签页同步。

## 11. 设计决策记录

| # | 决策 | 结论 |
| :--- | :--- | :--- |
| Q1 | 下一批候选 | 内联实体高亮（唯一 S 级候选） |
| Q2 | 高亮范围 | 人物 + 设定 + 地点（与行内补全 / 文本分析同一词典口径） |
| Q3 | 名录与悬停数据 | 新 `GET /entity/directory`，全量 + 摘要（含地点 description）；悬停零请求 |
| Q4 | 匹配单源 | 词典与 ASCII 边界下沉 shared，server / client 共用 `findEntityMatches` |
| Q5 | 交互与开关 | 悬停卡 + 页头第三个文字开关「实体」（缺省开，本机偏好） |
| Q6 | 样式与共存 | 统一点状下划线；批注保留淡底 + 虚线；点击归批注 |
