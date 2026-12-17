# 作品体检（确定性规则诊断）

> **本文档职责**：回答「作品体检是什么、查哪些规则、边界在哪」——检查项与严重级、数据源与扫描口径、页面行为、常量与验证锚点。
> 端点契约见 [`../api/180-api-diagnostics.md`](../api/180-api-diagnostics.md)；页面契约见 [`../ui/DESIGN-pages.md`](../ui/DESIGN-pages.md) `diagnostics-page`；同名分析器的 AI 工具面见 [`../api/tool-calling-auto.md`](../api/tool-calling-auto.md)。

## 1. 定位与边界

作品体检是**作者的自检页**：把散落在实体、关系、Delta、伏笔里的结构性问题，按确定性规则跑一遍，给出一份可跳转的问题清单。

| 项 | 口径 |
| :--- | :--- |
| **纯本地** | 规则判定全在服务端进程内完成；**不调 LLM、不联网、不落库、不建表、不缓存** |
| **只读** | 端点无写入口；体检失败不影响正文、备份、云端任何链路；**不提供一键修复** |
| **确定性** | 同一份数据 + 同一版规则 ⇒ 同一份结果（排序也确定，除 `generatedAt` 外）；不依赖模型随机性 |
| **工作区** | 仅小说工作区（`kind = "novel"`）；练习工作区 400 `KIND_MISMATCH` |
| **快照语义** | 每次请求现算；页面进入时拉一次，手动「重新检查」再拉一次；**不做轮询、不做历史趋势** |
| **与 AI 的分工** | 体检只报「哪条规则命中了什么」；解释、取舍、改写建议仍由聊天里的 AI 承担（AI 可再调同名工具） |

**为什么做**：`analyze_consistency` / `detect_conflicts` / `find_orphan_elements` / `analyze_hook_health` 这组分析器已经存在、有测试、AI 也能调，但产品里**没有确定性入口**——「发现设定矛盾」这个核心承诺只藏在聊天里，作者不主动问就永远看不到。体检把同一批规则变成可重放、可跳转的列表。

## 2. 检查项与严重级

严重级只有两档，与工具侧一致：`error` = 确定矛盾 / 数据完整性问题；`warning` = 可疑或建议。

### 2.1 关系矛盾（`detect_conflicts`）

| 规则 | 判据 | 严重级 |
| :--- | :--- | :--- |
| `symmetric_missing` | 对称关系（注册表 `symmetric` = ally / rival / family）单向存在 | `error` |
| `mutually_exclusive` | 同一对实体同时存在 `ally` 与 `rival` | `warning` |
| `mutual_kill` | A `kills` B 且 B `kills` A | `error` |

- 只检查**两端都是实体**的关系；`outline_node` 端点不参与本组（章级关系由伏笔健康 / 孤立检查覆盖）。
- 对称关系类型从 shared `RELATION_TYPE_META[*].symmetric` 派生，禁止手抄；互斥对仍是工具包内的字面量（一对，暂不扩注册表）。

### 2.2 档案矛盾（`analyze_consistency`）

| 实体类型 | 规则 | 严重级 |
| :--- | :--- | :--- |
| `character` | `data.age` 为负数 | `error` |
| `character` | `data.personality` 同时含反义词对（勇敢/怯懦、善良/残忍、慷慨/吝啬、诚实/狡诈、冷静/冲动） | `warning` |
| `hook` | 状态为已兑现但未标 `expected_resolve_node_id` | `warning` |
| `hook` | `expected_resolve_node_id` 指向不存在 / 已软删节点 | `error` |
| `location` | `data.parent_id` 悬空引用 | `warning` |

- `setting` / `event` / `timepoint` / `reference` **没有规则**（返回空集）；体检页面不得把「这些类型未命中」写成「档案没有问题」——空态文案必须限定在「当前规则集」内。
- 规则表按实体类型分发；新增规则只改 `packages/tools/src/analysis/consistency.ts`，体检页自动跟随，不另写一份判定。

### 2.3 孤立与幽灵（`find_orphan_elements`）

| 子项 | 判据 | 严重级 |
| :--- | :--- | :--- |
| `unusedCharacters` | 从未出场（无 `appears_in` 且无 Delta 触发），或最后活跃章早于当前最新章 | `warning` |
| `unresolvedDeltas` | Delta 自身未软删，但触发节点缺失 / 目标端点软删或缺失 | `warning` |
| `danglingRelations` | 关系自身未软删，但端点已物理删除 | `error` |
| `inconsistentSoftDeletes` | 大纲节点已软删，但关联 relation / delta 未级联软删 | `error` |

- `unusedCharacters` 的「当前最新章」= `current_position` 所属章（未设置时退化树末章）；活跃点全在无章号节点（如卷）时不做结论。
- 跨存储软删的**兜底修复**仍由打开项目时的一致性校验承担；体检只诊断、不写。

### 2.4 伏笔健康（`analyze_hook_health`）

| 子项 | 口径 | 严重级 |
| :--- | :--- | :--- |
| `stale` | 活跃伏笔休眠章数 > 半衰期 | `warning` |
| `overdue` | 埋设龄期 > 半衰期 × 2（时间衰减，与写作进度无关） | `warning` |
| `blockedChains` | 被尚未回收的依赖伏笔阻塞 | `warning` |
| `writtenUnresolved` | 预计回收章**已写正文**却仍未回收（写作进度口径） | `warning` |

- 只统计活跃伏笔（`status ∈ {planted, progressing}`）；`stale` / `overdue` / `blocked` / `writtenUnresolved` 四个口径各自独立，不合并、不改名。
- `writtenUnresolved` 是全页唯一读 `document_records.content_text` 的检查项（仍不调 LLM）。

## 3. 数据源与扫描口径

| 项 | 口径 |
| :--- | :--- |
| 实体 | `entities` 中**未软删**的全部行（`EntityRow`，含 `data`）；**不复用列表端点的 200 条上限** |
| 关系 | `listRelations` 全量可见关系（端点软删的边已被查询层过滤） |
| Delta | 诊断查询（悬空 / 未解决 / 未级联）直接走 db 诊断层，不加载全表 |
| 大纲 | `outline.json` 的未软删树（章序、伏笔锚点、当前章推导） |
| 当前章 | `project.json` 的 `current_position`；未设置时由树末章推导 |
| 正文 | 只有 `writtenUnresolved` 读 `content_text` 的非空判定；**不做全文扫描、不做词法分析** |
| 扫描上限 | 实体硬上限 = server 常量 `DIAGNOSTICS_MAX_ENTITIES`；命中上限 → `truncated: true`，页面必须显示「结果可能不完整」 |
| 扫描顺序 | 实体按 `id` 码元升序读取（截断时结果可复现，不随 updated_at 漂移）；其余集合按各自查询的稳定序 |
| 分页 | 无。一次请求返回全部命中的问题；单条问题的描述是短句，不做翻页 |
| 排序 | 严重级（error 前）→ 实体 id / 章 id / 记录 id 的**码元比较**（`a < b ? -1 : a > b ? 1 : 0`）；**禁用 `localeCompare`**（Windows 与 CI 的 ICU 不同） |
| 去重 | **不跨组去重**：同一条数据可能在不同规则下各命中一次（如悬空关系同时影响关系图与孤立检查），按组展示，保留规则归属 |

**为什么全量扫描**：列表端点的 `MAX_ENTITY_LIST_LIMIT`（200）是**分页契约**，不是分析边界。大书（人物 200+）用列表上限跑诊断会静默漏检，正好破坏体检的可信度。分析器改为走 `listEntityRows`（**新增 db 查询**：全量非软删行、含解析后 `data`；先例 = `listEntityNames` 的「不复用 listEntities」），硬上限只防失控，命中时披露。

**取数与计数归属（单源）**：上限与 `scanned` / `truncated` 只在体检路由的取数层执行——一次读取实体行 / 关系 / 树，先按上限截断，再把**同一份集合**交给规则函数；分析器不各自再读库、不各自计数。`conflict` / `orphan` / `hook` 的 tools 实现改为「取数 → 调同一纯函数」，体检端点与 AI 工具共用规则，不各写一套。

**性能目标**：1000 章 / 500 实体 / 2000 关系的书，单次体检 < 200ms（本机 SQLite，同步查询）；实测值写进验证记录，不靠外推。

## 4. 响应与严重级

- 响应按 `groups` 分组（`entityIssues` / `relationConflicts` / `orphans` / `hookHealth`），另给 `scanned` 计数、`truncated`、`counts`（error / warning / total）。
- 所有**可解析的**引用都带 id + 展示名 + 类型，客户端不需要二次请求补名；物理删除的端点（`danglingRelations`）只给 id + 原因，不伪造名字、不渲染引用 chip。
- **每个数组的条目都带 `severity`**：`entityIssues` / `relationConflicts` 由分析器给出，`orphans` / `hookHealth` 由端点适配层按 §2.3 / §2.4 赋值——客户端不按数组身份再映射一次。
- 具体字段名与请求 / 响应类型见 [`../api/180-api-diagnostics.md`](../api/180-api-diagnostics.md)。

## 5. 页面行为

- **入口**：一级导航「作品体检」（`#/health`，仅小说工作区）；`document.title` 的页名与导航 label 同值。
- **加载**：进入页面拉一次；`重新检查` 重新拉；在途禁用按钮，失败保留旧结果并显示 `error-banner` + 重试。
- **摘要**：问题总数（error / warning）+ 扫描计数（实体 / 关系 / 章 / 伏笔）；`truncated` 时补一行「达到扫描上限，结果可能不完整」。
- **四个区块**：关系矛盾 / 档案矛盾 / 孤立与幽灵 / 伏笔健康；每块独立计数与空态，不因一块为空隐藏整页。
- **问题行**：严重级图标（带可访问名）+ 描述 + 可点引用（实体 / 章 / 伏笔）。点击引用走现有详情路由；**不做就地修复**、不做忽略 / 已读状态。
- **空态**：全页无命中时给「当前规则集未发现问题」+ 一句「体检只跑确定性规则，不等于全文审校」；不使用「全书没有问题」这类绝对表述。
- **错误**：未打开项目 → 回书架引导；`KIND_MISMATCH` 由路由守卫挡住，页面不单独处理；500 → 标准错误条。
- **不做的交互**：一键修复、忽略 / 已读、历史趋势、导出报告、按问题筛选、AI 深挖按钮（后续单独立项）。

## 6. 数值与单源

| 值 | 单源 | 说明 |
| :--- | :--- | :--- |
| 实体扫描硬上限 | server `DIAGNOSTICS_MAX_ENTITIES` | 只防失控；命中即 `truncated`，不是产品配额 |
| 半衰期 / 伏笔口径 | 现有 `analysis/hook.ts` 常量 | 体检不复制数字 |
| 严重级映射 | 分析器（`detect_conflicts` 输出 `severity`）与体检适配层（孤立项）各一处 | 不按描述文本猜级别 |
| 排序 | 码元比较 | 与 AGENTS 的「排序键平台无关」一致 |
| 引用路由 | `client/src/lib/entity-paths.ts` 的 `entityDetailPath` | 体检页不手拼 `#/characters/...` |

- **不新增表 / 列 / 迁移**；结果不落库、不进备份 / 云端（零管道改动）。
- **不缓存**：同一份数据每次现算；大书性能按 §3 目标验收。

## 7. 已知边界（有意接受）

- **规则集是稀疏的**：很多类型没有规则，很多语义矛盾（性格前后不一致、时间线冲突）不是确定性规则能抓的——体检不承诺「发现所有问题」。
- **只报不改**：修复入口在各详情页；体检不写数据。
- **不做历史**：没有「上次体检 vs 本次」的差异，也没有趋势图。
- **不做正文校对 / 敏感词**：纯文本规则（标点、重复词、平台禁忌词）是另一个能力面，词表维护责任独立，未纳入本页。
- **不做关系图 / 人物 × 章矩阵 / 按章状态快照**：三者各有独立的数据与交互口径，不在 v1 铺开——关系图（触发 = 需要一屏看关系网；布局方案独立，不与画布混用）、人物 × 章矩阵（触发 = 要看戏份分布，需章级明细）、按章状态快照（触发 = 想按任意章看 `computeState`，现在只有全局 `current_position` 的「阅读进度」tab）。

## 8. 验证口径（测试锚点）

1. **规则层**：四个分析器的既有单测继续通过；`detect_conflicts` 新增 `rule` / `severity` 的逐规则断言。
2. **全量扫描**：构造 > 200 个实体，断言体检仍覆盖第 201 个之后的实体（回归列表上限被误用）。
3. **适配层**：纯函数单测（分组、严重级映射、计数、排序、truncated、空数据）。
4. **端点**：`GET /api/v1/diagnostics/health` 的 200 形状、空书、练习工作区 400、未打开项目 409；新增 `/diagnostics` 组必须在 `kind-guard.test.ts` 的 `NOVEL_GROUP_PROBES` 加一条探针（与 `KIND_GUARDED_MOUNTS` 集合相等的断言会受益）。
5. **页面**：presenter SSR（四区块 / 空态 / 错误态 / truncated / 引用 href）；浏览器像素核对一次。
6. **平台无关**：排序用例在 Windows 与 CI 同结果（码元比较，不依赖 ICU）。
