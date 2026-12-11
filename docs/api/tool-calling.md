# Tool Calling 设计

> 工具 schema 的写法、执行契约、提案载荷的传递方式。循环/重试/压缩语义见 [`../design/30-agent-loop.md`](../design/30-agent-loop.md)。

## 工具定义（TypeBox）

工具参数 schema 用 **TypeBox** 定义（`packages/tools` 内），经 `@earendil-works/pi-ai` 重导出使用（`import { Type, type Static } from "@earendil-works/pi-ai"`，不单独装 typebox）：

- **一份定义三用**：运行时对象即 JSON Schema（直接作为模型 tool parameters）、`Static<typeof schema>` 给 TS 类型、pi 的 `validateToolArguments` 用它做执行前校验。不需要 zod→JSON Schema 转换。
- **schema 不放在 `shared`**：client 不打包工具 schema（与 Zod API 校验同理）。
- **严格性**：拒绝多余字段需显式 `Type.Object({...}, { additionalProperties: false })`（嵌套对象同理）。
- **校验前原始类型 coerce**（与 pi 循环同一实现）：`"3"` → `3`、`"true"` → `true`、`null` → `""`/`0`/`false`、标量 → 单项数组、小数按 integer 截断（`2.5` → `2`）。即「类型写错」很少直接报错，而是被 coerce 后进入工具——**因此工具实现必须自己校验业务不变量**（如重排提案仍校验「覆盖全量时间点」，见 `propose_reorder_timepoints`）。
- **工具结果**：`execute(toolCallId, params, signal)` 返回 `{ content, details }`；`details` 是结构化载荷（前端展示 / 提案卡数据），不进模型上下文。

## 工具分级

InkOS 按 sessionKind 切换工具集（chat/play/write 各有不同工具），而 AI Editor 是**单一交互场景**——始终是"创作者对话创作顾问"。所以不切换工具集，而是按操作风险分为两级权限：

| 级别 | 行为 | 用户感知 |
|------|------|---------|
| **自动** | 直接执行，结果返回 LLM | 无感 |
| **提案确认** | 展示提案卡片，用户审阅后确认/拒绝修改后再执行 | 弹窗卡片 |

（2026-08 修订：原「二次确认」级无任何工具挂靠，删除。删除操作由提案确认 + 回收站软删兜底覆盖——软删可还原、提案确认，用户始终是最终决策者。）

**按工作区类型收窄（2026-10）**：工具定义带 `scope`（`"novel"` / `"practice"` / `"common"`），装配 AgentSession 时**按当前工作区 `kind` 过滤**——小说工作区注册小说工具与提案工具，练习工作区只注册它的**四个只读工具 + 三个写 AI 自己产出的工具**（点评卡 / 题目；工具面无写稿工具）。这是**结构性边界**（靠注册过滤，不靠提示词）：非小说工作区里 `get_outline` / `propose_*` 一类**根本不存在**。

**按会话用途收窄（2026-11）**：`scope` 只分工作区**类型**（`kind`）。同一本小说里还有第二种会话——**剧情推演**，它的工具面另由 `toolContext.deduction` 是否存在决定（判据只有这一个）：推演会话**只注册自动权限工具**，标了 `deductionExclusive` 的提交工具**只在推演会话里存在**；普通聊天会话里它根本不存在。

**批注审稿的门控（2026-12）**：`submit_annotations` 只在**本轮带 `context.annotation_review`** 时注册（判据 = `toolContext.annotationReview !== undefined`，同推演的单字段范式）。同一会话的追问轮不带该 context ⇒ 工具不存在，追问是纯讨论。**不新增 `ToolScope` 值**（scope 仍三值），也不靠提示词要求「不要随便写批注」。**归组**：`TOOL_NAMES` 新增独立组 `ANNOTATION_TOOLS = ["submit_annotations"]`（插在 `DEDUCTION_TOOLS` 与 `PROPOSAL_TOOLS` 之间；**不并入** `DEDUCTION_TOOLS`——那组的语义是推演会话专属，两组门控字段不同）；总数 63 → 64，`TOOL_NAMES` 上方注释的「自动 23 + 通用 2 + 练习 7 + 推演 1 + 提案 17 + 执行 13」需同改，且 `shared/constants/tool.ts` 的分组断言测试必须同步。

## 工具目录

### 查询类（自动）

> 实现：四只读分页工具与 `get_chapter_text` 共用同一对分页常量（`DEFAULT_TEXT_PAGE_CHARS` / `MAX_TEXT_PAGE_CHARS`，实现层 clamp）；改任一上限前必须重走 `truncateToolResultText(stringifyToolResult(...))` 实测（真路径上限页 ≈7163 / ≈7053 tokens，均须留在单条上限内）。

目标是让 AI 有能力探索整个创作数据库，不需要用户干预。

> 所有查询类工具**默认过滤软删对象**：`get_entity` / `search_entities` / `query_relationships` 等不会返回或遍历回收站中的对象；`query_relationships` 额外校验关系端点均未软删（任一端点软删即不可见）。

```typescript
// === 实体查询 ===
get_entity(type, id)
  → 实体详情（含 data JSON 解析后的字段）

search_entities(type, query?, filters?, offset?)
  → 匹配的实体列表（名称 + 类型 + 关键字段摘要）
  query 省略或空串 = 不过滤名称（列出该类型全部实体，按最近更新降序）
  offset = 起始下标（缺省 0）；单页条数上限 = 常量 `MAX_ENTITY_LIST_LIMIT`
  返回的 total 为命中总数；items 未取完时附 `truncated: true` 与 `next_offset`（用 offset 续读，
    越过末页不附）——与文本分页工具的「已截断」约定同构
  filters: { tags?: string[], status?: string }
  status 口径（2026-09）：匹配 `data.status`——**实际只在伏笔（hook）上有意义**
    （生命周期 planted/progressing/resolved/abandoned）；character 的 status 字段已移除
  character 摘要字段：role / description / motivation（三者定长截断）/
    personality、**ability_panel 顶层分组名**（定条数；长度单一定义 = db `toSummary`）（完整面板走 get_entity 详情）

// === 关系查询 ===
query_relationships(opts: {
  source_type?: string, source_id?: string,
  target_type?: string, target_id?: string,
  relation_type?: string,   // 仅预定义 17 类（enum；自定义类型 AI 读到不拦，但不能作为过滤值）
  depth: 1 | 2 | 3  // 1=紧邻, 2=k跳, 3=全量
})
  → 关系图子图 [{ source, target, type, metadata }]

// === 大纲查询 ===
get_outline(depth?, volume_id?)
  → 分层大纲视图（严格三层：卷→章→场景），depth **从树根算层数**：
    depth=1（缺省）只回卷，每个卷带聚合 { chapterCount, charCount, draftCount, finalCount }
      （只计未软删节点；charCount = 正文字数，与 `with_metadata` 的 textLength 同义；
       draftCount / finalCount 按 `data.status` 计，**缺省 = draft**，与 UI 详情页面径一致）
    depth=2 = 卷 + 章；depth=3 = 卷 + 章 + 场景
  volume_id 只做**过滤**（只留该卷，depth 语义不变）；不存在或已软删 → 抛错（不静默回空树）
  用法（千章书）：整树远超单条工具结果上限 ⇒ 先 depth=1 看地图 → volume_id + depth=2 放大单卷 →
    跨卷定位具体内容同样不靠拉全树；**不返回 updatedAt**（模型不需要版本戳），软删节点不返回
  注：章节点 `data.result_summary` = 写完之后的事实摘要（与写作前的 `summary` 并存）
    ——跨章衔接 / 一致性 / 伏笔回收分析前先读它，不要凭标题推断

get_outline_path(node_id)
  → 从根到该节点的路径 ID 列表
  用途：AI 说"从卷1第3章到结局有哪几条路径"

search_outline(query?, status?, tags?, volume_id?, offset?)
  → { items: [{ id, title, chapterNumber, volumeId, volumeTitle, status, tags, snippet }],
      total, truncated?, next_offset? }
  **至少一个条件**（query / status / tags / volume_id 全空 → 报错）：本工具不承担「列全书」
     （那会把整棵树的标题灌进上下文），看整体结构走 get_outline
  命中面 = 节点 `title` / `summary`（计划摘要）/ `data.result_summary`（实际摘要）子串匹配
     （数据在 outline.json 一棵树里，全树扫描 ms 级 —— **不上 FTS5、不开迁移**）
  status = 章写作状态（draft/revision/final；`data.status` 缺省即草稿）
  tags = `data.tags` **全含**（与 `listEntities` 的 filters 同口径）；volume_id 限定某一卷
  排序 = 阅读序（卷序 → 卷内章序，复用服务端 `deriveChapterOrder`）；
     `chapterNumber` 与之同源（与 get_chapter_text 的 chapter_number 同口径），软删章不出现
  分页同 search_entities：total = 命中总数，单页上限 = 工具层 `MAX_OUTLINE_SEARCH_LIMIT`，
     未取完时附 truncated / next_offset；`snippet` = 命中字段前后各 `OUTLINE_SEARCH_SNIPPET_CHARS` 字
  千章书典型用法：get_outline 看整体结构 → 本工具（关键词 / status / tags / volume_id）跨卷定位

// === 推演边界（2026-09，讨论阶段）===
get_deduction_marks()
  → { marks: [...], spans: [...] }
  用途：剧情推演——作者在大纲树上标定的推演边界，服务**讨论阶段**。**单标记 = 开放式讨论**（唯一标记）；
       **多标记 = 相邻标记之间的剧情线探讨**（"从起点到终点这段是否成立"）
  口径：沙盘生成**不自动消费**本工具结果；作者要把边界变成生成约束，写进本轮 `params.goal` / `params.forbidden`
  marks[]：{ index, role: "single" | "start" | "node" | "end", node_id, chapter_number, path, title, summary }
      index = 树序位置（1-based）；role 与 UI 徽标文案同源（单标记 → single；首位 start、末位 end、中间 node）
      chapter_number = **可见章先序**编号（只计未软删章——UI 徽标同口径，**不是**服务端 deriveChapterOrder 的章序）
      path = 卷 → 章 的标题链（如 ["第一卷", "血夜"]）
  口径：无标记 → { marks: [], spans: [] }（不报错）；软删 / 已失效标记一律不出现在结果中
  spans[]：相邻标记之间的区间骨架
      { from_index, to_index, chapter_count, written_chapters, middle: [{ node_id, chapter_number, title }] }
      middle = 区间内的**中间章**（不含两端标记）；written_chapters = 区间内已写正文的章数
      （`middle` 与 `written_chapters` **均不含两端标记**）
      超大区间靠单条工具结果上限截断 + 显式告知（不另设分页）；细节再按需走 get_outline / get_chapter_text / compute_state
  注：AI **不能**增删推演边界（无对应提案工具）——边界是作者的判断

// === 正文只读查询（2026-09）===
get_chapter_text(node_id, offset?, max_chars?)
  → { chapter_id, chapter_number, title, char_count, offset, returned_chars, text, truncated }
  用途：AI 需要看"作者到底写了什么"时按需拉取（分析节奏、核对与设定的冲突、评价具体段落）
  口径：只读路由——**工具面不存在任何正文/文档写工具**（结构性保证，非提示词约束）；
       text = 服务端派生的轻量 md 投影（保块级结构：标题/列表/引用/代码/表格，弃行内样式）
       默认/上限 max_chars = `DEFAULT_TEXT_PAGE_CHARS` / `MAX_TEXT_PAGE_CHARS`（实现层 clamp：连 JSON 信封与续读
       提示一起压进单条工具结果的 `TOOL_RESULT_MAX_TOKENS` 预算，实测余量 ≈12%）；truncated = true 时提示用 offset 续读（长章分段读完，不炸上下文）
       node_id 必须为章（非章 → 报错，与 propose_add_delta 同口径）

search_manuscript(query, offset?)
  → { items: [{ chapterId, chapterNumber, title, snippet }], total, truncated?, next_offset? }
  用途：千章书里定位「某人 / 某物在哪几章出现过」——先检索定位，再按需 get_chapter_text 读上下文
  口径：检索面 = `document_records.content_text`（**只搜正文文本**，不含标题 / 设定；`owner_kind='chapter'`），
       匹配 = `LIKE %query%`（**不上 FTS5**：157 万字全表扫实测 5–9ms，不配一个索引结构 / 迁移）
       query 必填（空串 / 纯空白 → 报错，否则退化为「列出全部已写章」）
       排序 = 阅读序（复用 `deriveChapterOrder`，章号跨卷连续）；软删章（含软删卷下的章）不出现
       snippet = 命中位置前后各 `MANUSCRIPT_SNIPPET_WINDOW_CHARS` 字；多处命中只给**第一处**，被截的一侧带「…」
       一页条数上限 = `MAX_MANUSCRIPT_SEARCH_HITS`；未取完附 `truncated: true` 与 `next_offset`（同 search_entities）

// === 参考资料全文（只读）===
// get_entity('reference', id) 的 reference 分支返回 data.content 的**投影文本**（content_text），
// 不是块 JSON 原文——列表摘要定长截断与详情全文分离，防长文撑爆响应（见下 search_references）

// === 作家文风练习（2026-10；**仅 kind = "practice" 工作区注册**，设计见 ../design/60-practice.md）===
// 七件工具 = **四只读 + 三写自己产出**；工具面**没有任何能写 draft 的工具**（结构性：AI 改不了用户稿）
get_practice_sample(sample_id, offset?, max_chars?)
  → { sample_id, work_name, excerpt_label, char_count, offset, returned_chars, text, truncated }
  用途：读范文快照（仿写点评与追问时按需拉取）
  口径：默认/上限 max_chars = `DEFAULT_TEXT_PAGE_CHARS` / `MAX_TEXT_PAGE_CHARS`（**与 get_chapter_text 同一对常量**——文本分页预算单源）；
       truncated = true 时提示用 offset 续读；work_name = 关联作品名（空 = 「其他」兜底文案）

get_practice_draft(sample_id, offset?, max_chars?)
  → 同形状（text = 用户仿写稿；未写稿 → char_count=0、text=""）

get_free_draft(piece_id, offset?, max_chars?)
  → { piece_id, char_count, offset, returned_chars, text, truncated }
  注：字段名以 `piece_id` 开头（**没有** `sample_id` / `work_name` / `excerpt_label`——那三项属范文侧）；
      text = 用户自由练习稿（未写稿 → char_count=0、text=""）；分页口径同上（同一对常量、同一续读提示）
      刻意**不做「一个工具 + 多态 id」**——两张表的语义与引用校验源不同，多态会让工具描述含糊

get_style_notes(offset?, max_chars?)
  → { author_id, author_name, customized, char_count, offset, returned_chars, text, truncated }
  用途：读作家风格说明（自由练习点评的**唯一依据**；仿写点评可按需参考，不强制引用）
  口径：内容 = 用户覆盖 `??` 预置常量（同一对分页常量；truncated 时提示续读）

submit_style_feedback(sample_id, dimensions[], summary?)
  → { saved: true, dimension_count, dropped_quotes }
  用途：提交仿写点评卡（写 practice_samples.feedback）

submit_free_feedback(piece_id, dimensions[], summary?)
  → 同上形状（写 practice_free_pieces.feedback）

// 两个提交工具的口径（卡体形状同形，差别只在引用校验源）：
// - dimensions 上限 = 常量 `MAX_FEEDBACK_DIMENSIONS`（工具描述由该常量**插值生成**）
// - 每条引用**按字段分源**：`sample_quotes` ⊆ 该形态的依据（仿写 = 范文、自由练习 = 风格说明）、
//   `draft_quotes` ⊆ 用户稿件；服务端逐条校验，不匹配即丢弃（不阻断、不重试）并计入 dropped_quotes；
//   空串 / 纯空白引用走同一条丢弃路径（否则 `includes("")` 恒真，无意义的引用会进卡片）
// - 卡片**没有「示范」字段**——模型没有位置放成段文字（诊断，不代笔）
// - 两个工具的 `details`（写库结果）**随 `tool_execution_end` 帧下发**（清单 = shared `TOOL_DETAILS_TO_CLIENT`）
//   ——前端据此即时刷新点评卡（卡体仍从 `GET /practice/samples/:id` / `GET /practice/free/:id` 读）

submit_practice_topic(piece_id, topic, brief?)
  → { saved: true, piece_id }
  用途：AI 出题（写 practice_free_pieces.topic / brief）
  口径：topic 上限 = 常量 `MAX_PRACTICE_TOPIC_CHARS`、brief 上限 = `MAX_PRACTICE_BRIEF_CHARS`（描述插值）；
       **题目非空 → 抛错拒写**（`execute` 抛错即失败，防覆盖已出的题 / 用户已开始的练习））；
       它的 `details`（写库结果 `{ saved, piece_id }`）同走 `tool_execution_end` 帧（前端据此重拉详情）

// === 状态查询（Delta 相关）===
compute_state(target_type, target_id, at_node_id)
  → 实体到达指定节点时的累积状态
  用途：AI 说"张三在第30章时的战力是多少"
  语义（2026-09 修订：章序前缀累积）：状态 = 实体初始 data + 「章序 ≤ 目标进度章」的全部已确认 Delta
        （跨卷/跨章累积）——目标节点 → 进度章：章→自身、场景→所属章、
        卷→该卷最后一个未软删章（root 不可作 at_node，404）；
        排序：先按章序（全局先序，树序即阅读序）→ 同一章内按 order 递增；plot_edge 不参与；
        注意：appliedDeltas 随进度增长（含前面所有章的 Delta，依赖截断机制）；
        **at_node_id 不限层级**（章/场景均可——「第3章第2场时他什么状态」是合法查询）；
        op=update 校验当前值等于 from，不匹配**跳过该 change 并继续累积**，结果在
        conflicts 中标注 { deltaId, field, expected, actual }（不再返回 409——手动编辑 data 是
        正常用户行为，AI 应感知 conflicts 并向用户提示修复）；
        field 支持点分嵌套路径（2026-09，如 `ability_panel.火系.等级`）——逐层下钻定位

get_delta_history(target_type, target_id)
  → 该实体的所有属性变更记录（按时间/节点排序）

// === 聚合分析 ===
get_entity_summary(type)
  → 指定类型实体的统计数据（总数、角色分布、能力分布等）
  character 口径（2026-09）：`byRole` = data.role 分布；`byStatus` **已移除**（status 字段连带删除）；
    `topAbilities` 改读**能力面板顶层分组名**（如「火系」「水系」——叶子名多为「等级/熟练度」
    这类重复词，按叶子计数无意义）
  hook 口径不变：`byStatus`（生命周期）+ `byPayoffTiming`

// === 参考资料查询 ===
search_references(query, type?, tags?, body?)
  → 匹配的参考资料列表（标题 + 类型 + 标签 + 内容摘要定长截断；正文命中的条目还带 `snippet`）
  用途：AI 不知道书里有哪些参考资料时先搜索（标题+tags 关键词命中）再按需取全文
  （详情取全文走 get_entity('reference', id) 的 reference 分支——列表摘要/详情全文分离防长文撑爆响应）
  type 参数（2026-08 修订）：**自由文本分类**（原预置枚举已取消），建议沿用项目内已有分类；
    过滤为结果层原始值比对（summary.type === type）
  body 参数（2026-11）：`true` = 命中面再加**参考资料正文**（`document_records.content_text` 关键词匹配，
    全表扫、实测毫秒级，不上 FTS5）；正文命中的条目带 `snippet`（命中位置前后各取一段，窗宽见
    `query/reference.ts` 的 `REFERENCE_SNIPPET_WINDOW_CHARS`），只按名字/标签命中的条目不带。
    **不传 / false = 只搜名字与标签**（旧行为逐字保留：顺序与 total 都不变）
```

### 外部检索（自动）

出站工具两个：检索与抓取都发往 DeepSeek 的搜索 / 抓取 API，**都不落盘缓存**；检索参数刻意收窄——过滤语法直接写在 `query` 里（DeepSeek 支持 `site:` / `-site:` / `after:` / `lang:` / `"精确短语"`），不自造 `recency` / `domain` 一类结构化字段。

```typescript
web_search(query, count?)
  → [{ title, url, summary, truncated?, date, authority }]（保持 API 返回顺序，空字段省略）
  query: 检索语句，长度上限 = `MAX_SEARCH_QUERY_CHARS`（schema 与工具描述同源）
  count: 期望条数，缺省 `DEFAULT_SEARCH_RESULT_COUNT`，上限 `MAX_SEARCH_RESULT_COUNT`（上下文成本的首要旋钮；期望值，工具层不做本地硬切）
  口径：
    - `need_content` 恒 false——只回摘要（summary 为空时回落到 snippet / content，content 回落由 server 完成），正文是否打开由用户决定
    - 单条摘要只做**异常上限**：超过 `MAX_SEARCH_SUMMARY_CHARS` 才截断（结果含省略号、长度不超过上限）并带 `truncated: true`；正常摘要原样返回、不带该字段。需要更多正文走 `fetch_content`
    - 每次成功请求按 DeepSeek 计费；**这笔费用不进会话状态栏的 token 账目**（那里只有模型用量）
    - 查询词会发往 DeepSeek（隐私面，设置页不提供开关）
  凭据：**唯一来源** = `~/.ai-editor/search.json` 的 `apiKey`（**不复用**模型凭据、不读环境变量、无回退）；未配置时抛可读错误（指向「设置 → 高级」）
  失败：401（未配置 / key 无效）、402（余额不足）、429（限流）、5xx 直接抛错，不做重试链——是否重试由模型决定
  作用域：**common**（小说与练习工作区都注册）；无提案、无写入

fetch_content(url) —— **只在摘要不够时打开原文**（先 `web_search`，再决定抓哪一条）
  → { title, url, content }（`content` = 上游提取的 Markdown 正文）
  url: 1..`MAX_FETCH_URL_CHARS` 字符，仅 http/https，不得含账号密码
  口径：
    - **无缓存、无续读工具**：一次调用 = 一次上游请求（按次计费）；模型拿到的就是完整正文，
      或超单条工具结果上限时被运行时截断的前段（截断处显式告知，模型看到的数据不完整）
    - 正文不落盘、不进项目文件、不进备份 / 云端；与正文 / 参考资料没有任何写入关系（只读）
    - 与 web_search 同源：**同一份** `search.json` 凭据、费用不进会话 token 账目、url 会发往 DeepSeek
  失败：403（上游安全策略拒绝）、404（取不到可提取正文）、408 / 413 / 429 / 5xx → 可读文案，不重试
  流速：上游按账号限速（Search 与 Fetch 各自独立，百万级 QPS 远高于单用户需要）——不在本地另加限流
  作用域：**common**；无提案、无写入
```

两者都属**只读外部检索**：自身没有提案工具、不写库。**检索结果的落库入口是 `propose_create_reference`**（见下「提案类」）——读到值得留存的素材时提请作者保存，一条来源一条提案；用户也可在来源卡片上直接一键落库（不经模型，见 `../ui/DESIGN.md` `chat-source-cards`）。**UI 来源卡片直接读工具结果 `content` JSON**（`web_search` = 命中数组，`fetch_content` 取 `title` / `url` / 正文字数）——AUTO 工具的 `details` 不下发，卡片不依赖它；历史重载后卡片照旧可见（`content` 本来就在历史消息里）。

### 分析类（自动）

AI 的核心价值——**分析**而非操作。这些工具不是简单查数据，而是做一定程度的结构化分析。

```typescript
// === 一致性分析 ===
analyze_consistency(entity_id)
  → { issues: [{ severity, field, description }] }
  用途：检查人物档案内部是否有矛盾（"性格坚韧但曾因小事放弃"）

detect_conflicts(opts: {
  types?: string[],
  relation_filter?: string[]
})
  → { conflicts: [{ rule, severity, entity_a, entity_b, field, description }] }
  rule = symmetric_missing | mutually_exclusive | mutual_kill；severity = error | warning
  （与作品体检同一份判定；规则与严重级见 docs/design/85-diagnostics.md §2.1）
  用途：AI 自动发现设定矛盾

// === 路径分析 ===
trace_plot_paths(from_node_id, to_node_id)
  → { paths: [{ nodes: [], description, risk_factors: [] }] }
  用途：从节点A到节点B推演可能的剧情路径
  注：只覆盖**树路径**（祖先后裔）与 **plot_edge** k 跳——跨卷的两章之间既非祖先后裔、
      通常也无 plot_edge ⇒ 返回空。推演边界之间的**区间骨架**走 get_deduction_marks（2026-09）
  risk_factors 判据：路径 ≥ 4 节点（中段易拖沓）/ 途经 scene 缺 `data.goal` / 途经 chapter
      缺 `data.reversal` / 途经软删节点（手改 outline.json 的不一致形态）

find_orphan_elements()
  → { unused_characters: [], unresolved_deltas: [], dangling_relations: [], inconsistent_soft_deletes: [] }
  用途：发现"写到第30章，但角色C第10章后就没出现"
  **全量扫描**：detect_conflicts / find_orphan_elements / analyze_hook_health 对各自范围的未软删实体全量读取（不走列表端点 200 条分页上限）；analyze_consistency 仍按单个 entity_id 检查；作品体检聚合层用同一份全量行遍历（见 docs/design/85-diagnostics.md §3）。
  inconsistent_soft_deletes：诊断跨存储软删不一致（outline.json 节点已标 deleted 但关联
      relation/delta 未软删——「可见记录指向已软删节点」的幽灵形态）。兜底修复已由**启动
      一致性校验**承担（打开项目时自动比对，以大纲节点软删为准补标 DB 记录
      deleted_at，写日志），本工具保留诊断与引导修复用途

// === 关系发现 ===
suggest_connections(entity_id)
  → { suggestions: [{ target_id, relation_type, reason }] }
  用途：AI 主动发现"这个新角色和已有角色B有潜在关联"
  信号：S1 共享场景（两角色共同 appears_in 同一大纲节点，强信号）/ S2 共同邻居（共享直接
      关联实体，「朋友的朋友」）；已存在直接关系的候选跳过，按信号强度降序取上限条数，
      建议类型恒为 ally（同场戏相识 / 经中间人相识）
```

### 伏笔分析工具

伏笔工具（`analyze_hook_health` / `trace_hook_lifecycle` / `suggest_hook_payoff` / `find_hook_opportunities` / `detect_hook_conflicts`）的参数与返回结构以 `packages/tools/src/index.ts` 的工具描述为单一来源。

**章级锚点口径（2026-09）**：伏笔的埋设/推进/回收锚点一律为**章**节点——
> 实现：`half_life` 显式优先，缺省按 `payoff_timing` 取 shared `DEFAULT_HALF_LIFE` 映射（数值单源 = shared 常量，分析层不复述）；`payoff_timing` 缺失 / 非法 → `slow_burn`（长线保守默认）；`expected_resolve_node_id` 未设置或节点无章号 → `ready_to_resolve` 为 `null`（不猜测）。

- `plants` / `advances` / `resolves` 关系的源节点必须是 `chapter`（`POST /relation` + 提案层校验）；
- `suggest_hook_payoff` 的候选由「场景」改为**章**（按与理想回收章的距离升序取 top 3）；
- `find_hook_opportunities(outline_node_id)` 的输入只接受章节点（**非章 → 报错**，与 `propose_add_delta` 非章拒绝同口径；不存在/已软删仍返回 null）；
- **章级存在性提示口径（2026-09）**：章级聚合后，埋设机会规则 R3/R4 改为「本章（含其下场景）存在即提示」——**不追求场景级精度**（麦基口径下"没有不转折的场景"→ R4 在成熟大纲里近乎恒真）；reason 带命中计数与最典型场景以保留判别信息。**最典型 = 子树先序第一个命中场景**（确定性判据，不做启发式猜测）；**软删场景不参与计数与典型判定**（与 `suggest_hook_payoff` 同口径）。R2 按角色去重（修掉跨场景重复计数）；
- **`find_hook_opportunities` 的规则 → 建议类型**：R1 章或其场景无 `plants` → `mystery`；R2 在场角色 ≥ 2（按角色去重）→ `relationship`；R3 任一场景冲突含外部层面（`extra_personal`）→ `world_building`；R4 任一场景价值转向（`value_from ≠ value_to` 且均非空）→ `character_growth`。
- **`detect_hook_conflicts` 的规则**：R1 循环依赖（A `depends_on` B 且 B `depends_on` A）/ R2 依赖已废弃（B `status = abandoned`）/ R3 回收早于埋设 / R4 推进早于埋设（按章序比）；输出按 `(hook_a, hook_b)` 稳定排序。**已知限制（MVP）**：只检二元互依赖，≥3 节点长环零检出——不静默承诺，改 DFS 找环需先改本节。
- `data.expected_resolve_node_id` 为宽松 data 字段（服务端不硬校验），UI 选择器只列章；
- 「当前章节」= `project.json` 的 `current_position` 所属章（未设置/失效 → 退化树末章），伏笔健康指标与孤儿诊断同口径。

**`overdue` vs `written_unresolved`（2026-11）**：两个字段名近义但口径无关，不可互相替代或改名——

- `overdue`（`analyze_hook_health`）= **时间衰减**：埋设龄期 > 半衰期 × 2，与写作进度无关。
- `written_unresolved`（`analyze_hook_health` 返回字段，数据源 = `GET /api/v1/hook/written-unresolved`）= **写作进度**：预计回收的章**已写正文**却仍未回收（未软删 + `status ∈ {planted, progressing}` + 设了 `expected_resolve_node_id` + 该章 `content_text` 非空，四个条件一个 SQL 判定），每项带预计回收章号与章标题。

### 剧情推演（自动，2026-11）

只在**推演会话**里注册（装配门控见上节与 `AGENTS.md`「剧情推演（沙盘）」）：

```typescript
submit_deduction_round(candidates)
  → ToolAckResult { ack, details }
  入参只有 candidates：恰好 `DEDUCTION_CANDIDATES_PER_ROUND` 条候选，每条 = { label, chapters[] }，
  chapter = { title, summary, function?, tension?, tags? }；**不接受 id / ord**（`additionalProperties: false`，
  序号与 id 由服务端按数组序生成）；章数 ≤ 本轮 `params.chapter_count`
  会话 id / 父候选 / 重跑目标 / 本轮参数**不由模型传**——它们来自服务端每请求注入的推演上下文
  （`context.deduction` → `ToolContext.deduction`），缺失即抛错
  返回走 **`ToolAckResult` 信封**：`content` 只给一句 ack，全量候选只走 `details`
  （拆分责任在 agent 适配层；否则三条候选会被 `stringifyToolResult` 回灌进模型上下文）
  `details` 随 `tool_execution_end` 帧下发（清单 = shared `TOOL_DETAILS_TO_CLIENT`）
  重跑：请求侧带 `replace_round_id` 时同一事务删旧轮 + 写新轮；旧轮必须是叶子轮，否则抛错且库不变
```

### 段落批注（自动，2026-12）

只在**带 `context.annotation_review` 的那一轮**注册（门控见上节）；语义见 `../design/95-annotations.md`：

```typescript
submit_annotations(items)
  → ToolAckResult { ack, details }
  入参只有 items：{ quote, body, kind }[]，条数 ≤ shared ANNOTATION_MAX_PER_SUBMISSION
  kind = structure / character / dialogue / prose（4 选 1，必填；general 只给旧数据，工具枚举不含）
  quote = AI 确实读到的**原句**（模型看不到块 id，锚点只能靠原文）；body = 一句话意见
  逐条校验（整批任一失败即抛错，不写半批）：
    - quote 必须 **是该章 `content_text` 的子串**（挡住“编造一句没写过的话来锚定”）
    - quote 还必须**落在同一个块内**（不含空行）——客户端高亮按块渲染，跨段引文必落 orphan
    - 同章同 quote 且 status=open 的已存在 → **跳过并计入 skipped**（重审同一章是常态）
  章 id 不由模型传——它来自服务端本请求的 `context.annotation_review`（缺失即抛错）
  返回走 ToolAckResult 信封：content 只给一句（写入 N / 跳过 M），details = 落库结果
  details 随 tool_execution_end 帧下发（清单 = shared TOOL_DETAILS_TO_CLIENT）
```

### 提案类（需确认）

AI **不能直接修改数据**，而是通过 `propose_*` 工具向用户提案，用户在 GUI 中审阅后确认。

> **返回语义**：`propose_*` 的 tool result `content` 仅返回「提案已发出」提示（proposal_id + 一句话摘要），**不含预览细节**——避免 LLM 误以为提案已生效而重复提案；完整预览放在同一次调用的 `result.details`（`{ proposal_id, type, preview }`），随 SSE `tool_execution_end` 帧推给 GUI（见 [80-api-chat.md](./80-api-chat.md)）。
> 实现：`propose_add_delta` 拒绝 `character` 的已移除字段（`status` / `abilities`，白名单单源 = shared `constants/delta.ts` 的 `REMOVED_CHARACTER_FIELDS`）与不可变字段（`role` / `description`，见 `../db/10-db-novel.md`「人物 data 分层」）；`delta_records.description`（NOT NULL）在确认后由执行器取 `proposal.summary`。

```typescript
propose_create_entity(type, name, data)
  → { proposal_id, preview, conflicts_with? }

propose_update_entity(entity_id, patches)
  → { proposal_id, diff }

propose_delete_entity(entity_id)
  → { proposal_id, cascade_warning }

propose_add_relation(source, target, type, metadata?)
  注：type **仅预定义 17 类**（工具 schema = enum，2026-09）——自定义关系类型由作者在 UI 建立，AI 只能看到、不能创建（有意分层；语法与存储口径见 [40-api-relation.md](./40-api-relation.md)）。**端点对不在该类型的适用矩阵内 → 工具层直接失败**（不生成提案；矩阵单源 = shared `RELATION_TYPE_META[*].endpoints`，与服务端不校验的取舍见 40-api-relation.md）。`metadata` 只写 `{ label?, description? }`（归一函数与服务端同一实现，见 `../db/10-db-novel.md` 关系说明）
propose_remove_relation(relation_id)
  → 同上，展示 diff

propose_add_delta(node_id, target, changes)
  → { proposal_id, preview }
  node_id **仅章**（2026-09）：卷/场景 → 工具层拒绝（与 POST /delta 同口径）；
  changes 的 field 支持点分嵌套路径（`ability_panel.火系.等级`），嵌套路径仅标量 set/update

propose_outline_node(type, title, parent_id?)
propose_move_node(node_id, parent_id, order)
propose_delete_node(node_id)
  → 同上，展示在大纲树上的位置变化

propose_update_outline_node(node_id, patches)
  → 更新**既有**节点的文本：patches = { title?, summary?, result_summary? }（至少一项，
    浅合并——未传字段保留；未定义键直接拒绝）
  注：result_summary（实际摘要 = 本章实际写了什么）**仅章**——卷/场景带该键
    **直接报错**（不静默忽略）；字长上限单源 = shared `MAX_CHAPTER_RESULT_SUMMARY_CHARS`
    （与 `chapterDataSchema` 同一常量，工具 schema 的 maxLength 从它插值）
  注：空串 = 清空该字段（`""` 与「无摘要」等价）；result_summary 进 `data`
    （浅合并，`tags` / `status` 等其他 data 字段原样保留）
  快照 = **节点级** `updated_at`；`move` 只推进父节点版本戳 ⇒ 移动不会误杀文本提案
    （位置与文本正交，**有意口径**）；软删会推进自身 `updated_at` 且执行层重查存在性
    ⇒ 已删节点无法再写摘要
  确认后：Executor 直接调 db `updateOutlineNodeInfo`（不新增执行类工具名）
  用法：作者写完一章后回填 `result_summary`（写进「实际发生了什么」）；回填的摘要随后续
    `get_outline` 与聚焦注入供跨章分析使用

// 伏笔五件套（参数与返回结构以 packages/tools/src/index.ts 的工具描述为单一来源）
propose_create_hook(name, data?, plant_at_node_id?)
propose_update_hook(hook_id, patches)
propose_advance_hook(hook_id, node_id, description)
propose_resolve_hook(hook_id, node_id, description)
propose_abandon_hook(hook_id, description)
  注：推进 / 回收 / 废弃为**复合写**——确认后一次提交「Delta 记 status + 关系插入」
     （推进插 advances、回收插 resolves、废弃只记 Delta）；plant_at_node_id 与
     advance / resolve 的 node_id **仅章**（2026-09 章级锚点口径）
  注：`propose_create_hook` / `propose_update_hook` 的**执行侧**复用 `create_entity` /
     `update_entity`（hook 即 type=hook 的实体，适配器在 `executor/index.ts`）

propose_reorder_timepoints(timepoint_ids)
  → 按时间标签语义先后重排时间轴时间点；
    取代已下线的 propose_reorder_events——事件不再带 time_label，语义序的载体
    变为时间点实体）
  参数：{ timepoint_ids: string[] }——LLM 按时间点 name（时间标签文本）语义识别
        时间先后后产出的**有序时间点 id 全量序列**（须覆盖当前全部未软删时间点）
  预览：顺序变化说明（如「『玉佩来历揭开』从第 3 位移到第 1 位」）
  确认后：Executor 校验全部时间点 references（存在性 + updated_at 快照，任一过期
        → 409 PROPOSAL_STALE——用户拖拽改序后 AI 提案自动失效）→ 按新序
        事务内重排 timepoint.sort_order（拖拽权威语义不变）
  用途：AI 按时间标签语义（如「第二天黄昏」「少年时」）自动识别先后顺序，
        用户确认后采用——时间点是语义序的天然载体

propose_create_reference(name, type, tags?, content?, url?)
  → { proposal_id, preview, conflicts_with? }
  用途：AI 读到灵感/素材后建议保存为参考资料（外部素材/灵感笔记）；
    外部检索（web_search / fetch_content）读到值得留存的素材时同样走本工具
  参数说明：type 分类**自由文本**（建议沿用项目内已有分类，缺省 material 写入侧兜底）；
    content 为**纯文本摘录**（可含换行）；tags 标签数组；
    url 来源（**外源才填**：页面地址 / 书名 / 作者等来源文本）——落 `data.url`（列表「来源」列与详情只认它，来源判重也认它）
  预览：标题 + 分类 + 来源 + 标签 + 摘录首行（首行按 `REFERENCE_EXCERPT_PREVIEW_CHARS` 定长截断）；
    **正文不整篇下发**（preview 只是展示投影，执行仍用服务端提案的完整正文）；
    **来源命中已有参考资料时，一句话摘要里带「（该来源已存在《X》）」**——summary 恒显示（折叠态也看得到），
    且模型能从 tool_result 读到，不另开 preview 字段；只告知不拦截（同一来源可以有不同摘录，最终仍由用户确认）
  预览构建兼容两种 args 形状：**live 提案载荷 `{name, data:{type,url,tags,content}}`** 与
    **历史只读卡的 LLM 原始扁平参数 `{name, type, url, tags, content}`**——读取一律 `data.x ?? x`（半瞎的先例：
    只读顶层键时连分类都不显示）
  确认后：Executor 校验 references 存在性 + 快照 → create_entity(type='reference') 写入；
    content 由**服务端按行拆分**为段落块数组（不做 markdown 语义转换——标题/列表等标记
    原样作文本，作者在编辑器里自行排版）；content_text 投影由服务端派生
  注：AI 不创建块级富格式（BlockNote 只活在 client 侧，服务端不引入其解析器）
```

### 执行类（用户通过 GUI 直接操作）

这部分**不由 AI 调用**，而是用户通过 GUI 界面直接完成。AI 的 `propose_*` 产生提案卡片后，用户可以选择确认，由 Tool Executor 执行对应的底层操作。

```typescript
// 底层执行工具（不暴露给 LLM，由 Tool Executor 在用户确认后调用）
create_entity(type, name, data)       → id
update_entity(id, patches)            → updated
delete_entity(id)                     → void
add_relation(source, target, type)    → id
remove_relation(id)                   → void
add_delta(node_id, target, changes)   → id
create_outline_node(type, title, parent) → id
move_node(node_id, parent, order)     → void
delete_node(node_id)                  → void
advance_hook(hook_id, node_id, description)  → id   // 复合写（2026-08 修订，🟠-7）：
                                                     // delta_records 记 status 变化（**op=set**，2026-09 裁决 a：
                                                     //   状态机字段为物化事实，不声明 from；from→to 叙事写在 description）
                                                     //   + relation_records 插 advances
                                                     // 一次提交，幂等（按 (node_id, hook_id, relation_type)
                                                     // 判重：重复确认或重复提案均不重复推进）
                                                     // node_id **仅章**（2026-09）：伏笔锚点限 chapter
resolve_hook(hook_id, node_id, description)  → id   // 复合写：delta 记 status=resolved + relation 插 resolves
abandon_hook(hook_id, description)          → id   // 复合写：delta 记 status=abandoned（2026-08 修订）
reorder_timepoints(timepoint_ids)           → { reordered }  // 时间点批量重排（整组线性序，不是单条移动）
                                                     //   校验 timepoint_ids 与库内集合相等（缺/多 → 抛错），
                                                     //   事务内按新序重写 entities.sort_order 0..n-1；无 delta/无 relation
```

> **复合写说明（2026-08 修订）**：`advance_hook` / `resolve_hook` 对应伏笔生命周期的推进/回收动作，确认后由 Tool Executor 调用，封装「delta + relation」两步写为一次提交，失败不产生半状态。
> 实现：幂等只查关系记录 ⇒ 关系被**手动物理删**（手动删关系不进回收站）后重复确认会再写一条 delta + relation——幂等失效但语义自洽（关系已不存在，重写即恢复；delta 记 `op=set` 的单点状态，重复写不引入陈旧 `from`）。事务内插入 delta 后**同步** `entities.data.status`（终态守卫 / 列表分组 / AI 统计都直接读它；幂等命中路径不重复同步）。

## 与 InkOS 的关键差异对比

| 维度 | InkOS | AI Editor |
|------|-------|-----------|
| **工具集** | 按 sessionKind 切换（chat/play/book 不同） | **单一工具集**，一次注册 |
| **生产工具** | LLM 可直接调用 sub_agent/write/edit（部分模式） | LLM **只能提案**，不暴露写入工具 |
| **确认机制** | `propose_action` → 切换 session | `propose_*` → 提案卡片 → 用户确认 → Tool Executor 执行 |
| **写入方式** | LLM 输出 delta，服务端归约渲染 | 用户确认后，Tool Executor 直接写 SQLite/JSON |
| **analysis 工具** | 无独立分析工具（由 Agent 对话完成） | **分析工具是一等公民** |
| **数据写入路径** | LLM → delta → 归约 → 渲染 | 用户确认 → Tool Executor → SQLite/JSON |

## 核心设计原则

```
AI 角色是分析顾问，不是操作员。

AI 可以：
  ✅ 自由查询任何数据（自动）
  ✅ 运行结构化分析（自动）
  ✅ 向用户提出修改建议（提案确认）

AI 不可以：
  ❌ 直接写入或修改数据
  ❌ 直接删除任何内容
  ❌ 调用执行类工具
  ❌ **直接**写入或改写任何文档（2026-09：工具面上**不存在任何直接写文档的工具**）
      —— 边界是**非对称**的：章正文只能读（get_chapter_text），不存在任何写正文的工具；
      参考资料可由 propose_create_reference **提案新建**（正文 = 纯文本摘录，用户确认后由服务端
      按行拆块写入 document_records），但**已有参考资料的正文不可改**（无任何编辑类提案工具）——
      正文可读、可评论、可建议，落笔永远由作者完成

用户始终是最终决策者。
```

## 工具执行契约（由 pi 强制）

- **抛错即失败**：工具执行抛错 = 失败，pi 统一转换为结构化错误 tool result（`isError: true` + 错误信息）喂回 LLM 自纠；工具自身**不得把失败编码进正常 content**。
- **批量先校验后执行**：一条 assistant 消息含多个 tool_call 时，pi **先全部参数校验（fail fast）再执行**，结果按源顺序回填。
- **截断不执行**：`stopReason === "length"` 时该消息内全部 tool call 一律不执行，以错误喂回并要求重发（pi 原生）。
- **截断必须显式告知**：工具结果超 token 上限截断时，返回内容注明「已截断 + 提示缩小范围」——静默截断会让 LLM 基于残缺数据继续推理（如 `get_outline` 整树、`query_relationships` depth=3）。

## 循环终止与失败处理

见 [`../design/30-agent-loop.md`](../design/30-agent-loop.md) §1（无轮次上限；重试/压缩/取消均由 pi 承担）。工具侧只需保证：失败抛错、超限截断并告知、提案走 `details`。
