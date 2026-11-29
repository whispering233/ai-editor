# 小说分析（150）

> 设计语义与边界见 [`../design/80-text-analysis.md`](../design/80-text-analysis.md)；页面契约见 [`../ui/DESIGN.md`](../ui/DESIGN.md) `text-analysis-page`；调研依据见 [`../research/10-novel-analysis.md`](../research/10-novel-analysis.md)。
> 公共约定 / 错误包裹见 [api-public.md](./api-public.md)，错误码见 [error-code.md](./error-code.md)。请求 / 响应 schema 单一来源 = `@whispering233/ai-editor-shared` `types/api.ts`。

小说分析只在**小说工作区**（`kind = "novel"`）可用：路由组挂 `requireKind("novel")`。

**端点只有一个、只读、无参数、无分页、无写入口**：一次请求返回全书快照的全部统计结果（三视图共用）。请求 / 响应类型名 = shared `textAnalysisResSchema` / `TextAnalysisRes`（**带 `Text` 前缀**，与 `packages/tools/src/analysis/` 的 AI 分析工具区分）。清洗与排序口径见设计文档；本节只写契约。

## GET /api/v1/analysis/text

```typescript
// Res: 200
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

// Res: 400（练习工作区）
{ error: { code: "KIND_MISMATCH", message: "该端点仅适用于小说工作区" } }

// Res: 409（未打开任何项目）
{ error: { code: "NO_PROJECT_OPEN" } }
```

**语义**：

| 项 | 口径 |
| :--- | :--- |
| 作用域 | 当前打开的小说工作区；切书 = 换 `data.db` = 另一份结果 |
| 文本源 | `outline.json` 未软删章节点 × `document_records.content_text`（不读块 JSON、不含标题 / 实体描述 / 参考资料） |
| 分词 | `Intl.Segmenter("zh-CN")` + **本书实体词典最长匹配覆盖**（character / setting / location 的 name + `character.alias`） |
| 清洗 | 单字丢弃（实体豁免）→ 停用词（自建三表 ∪ 百度表，保留词白名单优先）→ 功能字碎片整词判定 |
| 词条标记 | `kind = "entity"` 表示命中实体词典；同一串字在本书既是实体又是普通词时按实体计 |
| 词频排序 | 次数降序；同分按词码元序（**平台无关**，不用 `localeCompare`） |
| 关键词排序 | **覆盖率**（`chapters / summary.chapters`）降序，次数次序；门槛 `chapters ≥ min(N, max(ANALYSIS_TOPIC_MIN_DOC_FREQ, ceil(ANALYSIS_TOPIC_MIN_DOC_RATIO × N)))` 且 `count ≥ ANALYSIS_TOPIC_MIN_COUNT`（`N = summary.chapters`；`min(N, …)` 是短书保护）；**实体词豁免门槛** |
| 关键词条数 | 两组各最多 `ANALYSIS_KEYWORD_LIMIT` 条 |
| 空数据 | 新书 / 全空章 → `chapters = 0`、`chars = 0`、两个数组均为 `[]`（仍是 200） |
| 词云数据 | **不单独下发**：客户端取 `words` 前 `ANALYSIS_CLOUD_WORDS` 条即可（少一个字段、少一份口径） |
| 体量 | `words` 上限 `ANALYSIS_TABLE_WORDS` 条；响应体积随词表与词长变化，不另设分页 |
| 落库 / 缓存 | **不落库、不缓存、无派生列**；每次请求现算（实测 264ms，见设计文档 §6） |
| 备份 / 云 | 无新增存储 ⇒ 备份 / 导出 / 云端零改动；结果随正文变化（恢复旧包后统计一并回退） |

**失败语义**：本端点读的都是已有数据（`outline.json` + `document_records.content_text`，后者非空），**没有“单章投影损坏”这个失败面**。真实失败面 = `outline.json` 解析失败（`readOutlineFile` 直接抛，落 `errorHandler` 的 500）与数据库不可读——两者都不做额外兜底，与其它只读端点一致。

**不提供**（明确边界）：写 / 删 / 重算端点、范围参数（卷 / 章 / 时间窗）、分页、排序参数、章级明细、导出、停用词配置、跨书聚合。
