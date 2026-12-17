# 小说分析（150）

> 设计语义与边界见 [`../design/80-text-analysis.md`](../design/80-text-analysis.md)；页面契约见 [`../ui/DESIGN-pages.md`](../ui/DESIGN-pages.md) `text-analysis-page`；调研依据见 [`../research/10-novel-analysis.md`](../research/10-novel-analysis.md)。
> 公共约定 / 错误包裹见 [api-public.md](./api-public.md)，错误码见 [error-code.md](./error-code.md)。请求 / 响应 schema 单一来源 = `@whispering233/ai-editor-shared` `types/api.ts`。

小说分析只在**小说工作区**（`kind = "novel"`）可用：路由组挂 `requireKind("novel")`。

**端点只有一个、只读、无副作用、无分页、无写入口**：一次请求返回全书快照的全部统计结果（三个视图共用）。用 `POST` 而非 `GET` 的唯一原因是入参里有**两张词表（数组）**——放进 URL 会让长度与转义都不可控；它的语义仍是只读查询（无副作用、可重放、结果只取决于当前书 + 入参）。请求 / 响应类型名 = shared `textAnalysisReqSchema` / `textAnalysisResSchema`。清洗与排序口径见设计文档；本节只写契约。

可选入参的缺省值与范围 = shared `constants/analysis.ts`（`ANALYSIS_DEFAULTS` / `ANALYSIS_LIMITS`），本节的数字是登记值，与 [`../design/80-text-analysis.md`](../design/80-text-analysis.md) §5.2 同表。

## POST /api/v1/analysis/text

```typescript
// Req（body 可省略；省略 = 全部缺省。字段都可选，只传要改的那几个）
// 键名一律 snake_case（`api-public.md` 命名约定）；本机配置存 camelCase，转换在客户端一处做
{
  keywords?: {
    min_doc_freq?: number,   // 1–200，缺省 3       —— 关键词的最小覆盖章数
    min_doc_ratio?: number,  // 0.01–0.5，缺省 0.05 —— 关键词的最小覆盖率（**小数**，× 章数向上取整）
    min_count?: number,      // 1–10000，缺省 8     —— 关键词的最小全书次数
  },
  entity_exempt?: boolean,   // 缺省 true —— 专有词豁免（清洗豁免 + 门槛豁免同时开关；词典命中不变）
  stopwords?: string[],      // 缺省 []；≤ 200 条，每条 1–20 字 —— 自定义停用词（命中即丢）
  keep_words?: string[],     // 缺省 []；同上 —— 自定义保留词（命中即留，压过停用词与内置规则）
}

// Res: 200（形状与入参无关，永远返回全量）
{
  summary: {
    chapters: number,      // 参与统计的章数（有正文的未软删章；空章不计）
    chars: number,         // 这些章 content_text 的字符数之和（JS 字符串长度口径）
  },
  words: Array<{           // 词频清单：次数降序、同分按词码元序；上限 ANALYSIS_TABLE_WORDS
    word: string,          // 词条（实体词为整词，如「沈停云」）
    count: number,         // 全书出现次数；恒 > 0
    chapters: number,      // 覆盖章数（出现在多少章里）；1 ≤ chapters ≤ summary.chapters
    kind: "entity" | "plain", // 专有词（命中本书实体词典） / 普通词
  }>,
  keywords: {
    entities: Array<{ word: string, count: number, chapters: number }>, // 专有词主题榜（排序与门槛见下）
    plain: Array<{ word: string, count: number, chapters: number }>,    // 普通词主题榜
  },
}

// Res: 400（入参越界 / 类型不符）
{ error: { code: "VALIDATION_ERROR", message: "...", fields: ["keywords.min_count"] } }

// Res: 400（练习工作区）
{ error: { code: "KIND_MISMATCH", message: "该端点仅适用于小说工作区" } }

// Res: 409（未打开任何项目）
{ error: { code: "NO_PROJECT_OPEN" } }
```

**语义**：

| 项 | 口径 |
| :--- | :--- |
| 作用域 | 当前打开的小说工作区；切书 = 换 `data.db` = 另一份结果 |
| 请求形态 | `POST` + 可选 JSON body；**空 body / 省略 body = 全缺省**（与不带配置的历史行为逐字节一致） |
| 入参校验 | 只校验不夹逼：越界 / 类型不符 / 多余键 → 400 `VALIDATION_ERROR`（`fields` 指到具体键，如 `keywords.min_count`）。schema 与仓内其它 Req 同口径：**`.strict()`**（拒绝多余键，旧 camelCase 键名同样 400），两张词表的**条数上限与单条长度在 schema 内**（`z.array(z.string().trim().min(1).max(20)).max(200)`）。客户端表单自己保证合法，服务端不替它猜 |
| 文本源 | `outline.json` 未软删章节点 × `document_records.content_text`（不读块 JSON、不含标题 / 实体描述 / 参考资料） |
| 分词 | `Intl.Segmenter("zh-CN")` + **本书实体词典最长匹配覆盖**（character / setting / location 的 name + `character.alias`） |
| 清洗 | 顺序固定：自定义保留词保留 → 自定义停用词丢弃 → 实体命中（`entity_exempt` 开则保留，关则按普通词继续）→ 内置白名单保留 → 单字丢 → 纯数字 / ASCII 丢 → 内置停用词丢 → 功能字碎片整词判定（[`../design/80-text-analysis.md`](../design/80-text-analysis.md) §3.3） |
| 词条标记 | `kind = "entity"` 表示命中实体词典（与是否被自定义停用词杀掉无关：杀了就不出现在结果里）；同一串字在本书既是实体又是普通词时按实体计 |
| 词频排序 | 次数降序；同分按词码元序（**平台无关**，不用 `localeCompare`） |
| 关键词排序 | **覆盖率**（`chapters / summary.chapters`）降序，次数次序；门槛 `chapters ≥ min(N, max(min_doc_freq, ceil(min_doc_ratio × N)))` 且 `count ≥ min_count`（`N = summary.chapters`；`min(N, …)` 是短书保护）；`entityExempt` 开时专有词豁免门槛 |
| 关键词条数 | 两组各最多 `ANALYSIS_KEYWORD_LIMIT` 条 |
| 空数据 | 新书 / 全空章 → `chapters = 0`、`chars = 0`、两个数组均为 `[]`（仍是 200） |
| 词云数据 | **不单独下发**：客户端取 `words` 前「词云候选数」条即可（少一个字段、少一份口径） |
| 体量 | `words` 上限 `ANALYSIS_TABLE_WORDS` 条；响应体积随词表与词长变化，不另设分页 |
| 落库 / 缓存 | **不落库、不缓存、无派生列**；每次请求现算（实测 264ms–0.6s，见 [`../design/80-text-analysis.md`](../design/80-text-analysis.md) §6） |
| 备份 / 云 | 无新增服务端存储 ⇒ 备份 / 导出 / 云端零改动；结果随正文变化（恢复旧包后统计一并回退） |

**失败语义**：本端点读的都是已有数据（`outline.json` + `document_records.content_text`，后者非空），**没有“单章投影损坏”这个失败面**。真实失败面 = 入参非法（400）、`outline.json` 解析失败（`readOutlineFile` 直接抛，落 `errorHandler` 的 500）与数据库不可读——后两者不做额外兜底，与其它只读端点一致。

**为什么不把配置存服务端**（这样端点就能回到无参）：口径配置一旦进书的目录，就要同步改备份打包清单、云端变更判定、恢复 / 导入导出三处；换来的收益只是"换机能带过去"。取舍与边界见 [`../design/80-text-analysis.md`](../design/80-text-analysis.md) §5.3 / §7。

**不提供**（明确边界）：写 / 删 / 重算端点、范围参数（卷 / 章 / 时间窗）、分页、排序参数、章级明细、导出、配置的持久化（配置只在本机）、跨书聚合。
