# 检索（命令面板）

> 小说工作区专属的**只读**检索端点，唯一消费点 = 命令面板（`Cmd/Ctrl+K`）。它只回两组：**章正文命中**与**实体名称命中**。
> 大纲结构（卷 / 章 / 场）的标题与摘要命中由客户端用已加载的大纲树本地匹配（`client/src/lib/outline-search.ts` 的 `matchOutlineNodes`），**不经本端点**。
> 公共约定/命名/响应结构见 [api-public.md](./api-public.md)，错误码见 [error-code.md](./error-code.md)；
> 请求/响应 schema 单一来源：`@whispering233/ai-editor-shared` `types/api.ts`；接口索引见 [00-api-index.md](./00-api-index.md)。

**检索面与排序**：

| 组 | 数据源 | 匹配面 | 排序 |
| :--- | :--- | :--- | :--- |
| `chapters` | `document_records.content_text`（`owner_kind='chapter'`、章未软删） | 正文 `LIKE %q%`（**不搜标题 / 摘要**——那归客户端结构组） | 阅读序（卷序 → 卷内章序） |
| `entities` | `entities`（未软删） | `name LIKE %q%`（七类实体；**不搜 `data` / 标签 / 正文**） | 精确 > 前缀 > 包含（**两侧 `toLowerCase()` 后比较**：SQLite `LIKE` 对 ASCII 大小写不敏感，JS 分档必须同口径）；同档按 `updatedAt` 降序；跨类型合并后取前 `limit` |

**口径**：

- 空 `q` / 纯空白 → 400（不返回「列出全部」）；`q` 长度上限 = shared `SEARCH_QUERY_MAX_CHARS`。
- `limit` = **每组**上限（缺省 `SEARCH_LIMIT_DEFAULT` / 上限 `SEARCH_LIMIT_MAX`）；`total` 是命中总数，`truncated = total > items.length`。
- **只读、无副作用**：不写库、不写文件、不调 LLM、不缓存；同一请求可重放。
- 软删章 / 软删实体一律不出现（沿用章序表与 `listEntities` 的既有可见性口径）。
- 参考资料只按**名称**匹配，不搜正文；跨 `owner_kind` 的正文合并检索是独立 backlog 项，不在这里做。
- `%` / `_` **不转义**（沿用 `searchChapterIds` / `listEntities` 的既有 LIKE 语义）：`q=%` 会命中全部，靠 `limit` 封顶——v1 不转义、也不拒绝这类输入。
- 单类型命中超过 `MAX_ENTITY_LIST_LIMIT`（200）时分档只在窗口内计算（窗口外的高分名称不参与）。
- `SEARCH_LIMIT_MAX` **必须 ≤ `MAX_MANUSCRIPT_SEARCH_HITS`**（正文工具的单页上限）：不等就会出现「请求 30 条只回 20 条，而 `total` 仍报全量」的静默少结果；该关系有断言。
- `chapters.total` = 正文命中章数（不含客户端结构组）；两组并列展示、不互相抵消。
- v1 **不做**多关键词分词（整串匹配，与 AI 的 `search_manuscript` 同口径）、不做相关度打分、不做翻页。

### GET /api/v1/search

**Query**

| 字段 | 是否必选 | 数据类型 | 取值范围 | 备注 |
| :--- | :--- | :--- | :--- | :--- |
| q | 是 | string | trim 后 1–100 字符 | 关键词；空白 → 400 |
| limit | 否 | number | 1–20，默认 8 | **每组**返回上限 |

```typescript
// Res: 200
{
  q: string;
  chapters: {
    items: Array<{
      chapterId: string;      // 章节点 id（ch-*；沿用 runSearchManuscript 的字段名，不做重命名）
      title: string;
      chapterNumber: number; // 全局章号（阅读序）
      snippet: string;       // 命中位置前后各 40 字；首尾被截的一侧补「…」
    }>;
    total: number;
    truncated: boolean;
  };
  entities: {
    items: Array<{
      type: EntityType;      // character / setting / location / hook / event / timepoint / reference
      id: string;
      name: string;
    }>;
    total: number;
    truncated: boolean;
  };
}

// Res: 400（q 为空 / 纯空白 / 超 SEARCH_QUERY_MAX_CHARS；limit < 1 或 > SEARCH_LIMIT_MAX；fields 指明字段）
{ error: { code: "VALIDATION_ERROR", message: "...", fields: [] } }

// Res: 400（练习工作区）
{ error: { code: "KIND_MISMATCH", message: "该端点仅适用于小说工作区" } }

// Res: 409（未打开任何项目）
{ error: { code: "NO_PROJECT_OPEN" } }
```

```json
{
  "success": true,
  "data": {
    "q": "林轩",
    "chapters": {
      "items": [{ "chapterId": "ch-abc", "title": "初入宗门", "chapterNumber": 3, "snippet": "…林轩推开门，看见…" }],
      "total": 1,
      "truncated": false
    },
    "entities": {
      "items": [{ "type": "character", "id": "char-1", "name": "林轩" }],
      "total": 1,
      "truncated": false
    }
  }
}
```

**实现单源**：正文组与实体匹配复用 tools（`runSearchManuscript` / `runSearchEntities`）；**实体合并与分档是新增纯函数**（`server/src/search.ts` 的 `mergeEntityHits`，有单测），路由只做编排与 `okParsed` 自检——**不在路由里内联 LIKE / 排序**。

**客户端消费（唯一）**：命令面板打开即显示结构命中（本地，零请求）；输入按 `SEARCH_DEBOUNCE_MS` 防抖后请求本端点补两组；每组最多 `limit` 条并披露「共 N 条」。面板不替代任何页内搜索（定位型 / 过滤型仍归各自页面）。
