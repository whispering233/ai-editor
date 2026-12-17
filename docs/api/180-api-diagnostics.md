# 作品体检（180）

> 设计语义与边界见 [`../design/85-diagnostics.md`](../design/85-diagnostics.md)；页面契约见 [`../ui/DESIGN-pages.md`](../ui/DESIGN-pages.md) `diagnostics-page`；同名分析器（AI 工具面）见 [`tool-calling-auto.md`](./tool-calling-auto.md)。
> 公共约定 / 错误包裹见 [api-public.md](./api-public.md)，错误码见 [error-code.md](./error-code.md)。请求 / 响应 schema 单一来源 = `@whispering233/ai-editor-shared` `types/api.ts`。

作品体检只在**小说工作区**（`kind = "novel"`）可用：路由组挂 `requireKind("novel")`。

**端点只有一个、只读、无副作用、无分页、无写入口**：一次请求返回当前书的全部规则命中。用 `GET` 而不是 `POST`：没有入参；语义是纯查询（无副作用、可重放、结果只取决于当前书）。请求 / 响应类型名 = shared `diagnosticsHealthResSchema`（无 Req schema）。

## GET /api/v1/diagnostics/health

```typescript
// Req：无参数

// Res: 200（形状与数据无关，永远返回全部分组；空库 / 空书 = 各数组为空）
{
  generatedAt: string,            // ISO 8601；本次计算时刻
  scanned: {
    entities: number,             // 实际扫描的未软删实体数
    relations: number,            // 可见关系数
    chapters: number,             // 未软删章数
    hooks: number,                // 全部未软删伏笔（含 resolved / abandoned；≠ hookHealth.activeCount）
  },
  truncated: boolean,             // true = 实体扫描达到 DIAGNOSTICS_MAX_ENTITIES，结果可能不完整
  counts: {
    error: number,                // 全部组里 severity = "error" 的行数
    warning: number,              // severity = "warning" 的行数
    total: number,                // error + warning（行数口径，不按规则去重）
  },
  groups: {
    entityIssues: Array<{
      entityId: string,
      entityType: string,         // 七类实体之一
      entityName: string,
      severity: "error" | "warning",
      field: string,              // 命中的 data 字段（如 "age" / "personality" / "expected_resolve_node_id"）
      description: string,        // 一句中文说明（含具体值）
    }>,

    relationConflicts: Array<{
      rule: "symmetric_missing" | "mutually_exclusive" | "mutual_kill",
      severity: "error" | "warning",
      entityA: { id: string, type: string, name: string },
      entityB: { id: string, type: string, name: string },
      field: "relations",
      description: string,
    }>,

    orphans: {
      unusedCharacters: Array<{
        id: string,
        name: string,
        lastActiveChapter: number | null,  // 从未出场 = null
        severity: "error" | "warning",     // 本组固定 warning（见 `docs/design/85-diagnostics.md` §2.3）
        description: string,
      }>,
      unresolvedDeltas: Array<{
        id: string,
        nodeId: string,
        targetType: string,
        targetId: string,
        reason: string,                    // db 诊断层的不可见原因
        severity: "error" | "warning",     // 本组固定 warning
        description: string,
      }>,
      danglingRelations: Array<{
        id: string,
        sourceId: string,
        targetId: string,
        relationType: string,
        reason: string,
        severity: "error" | "warning",     // 本组固定 error
        // 无 name / description：端点已物理删除，名字取不到 → 不渲染引用 chip
      }>,
      inconsistentSoftDeletes: Array<{
        kind: "relation" | "delta",
        recordId: string,
        nodeId: string | null,             // delta 侧 = 触发节点；relation 侧 = null
        endpointId: string | null,         // relation 侧 = 已软删端点；delta 侧 = null
        severity: "error" | "warning",     // 本组固定 error
        description: string,
      }>,
    },

    hookHealth: {
      currentChapter: number | null,       // current_position 所属章；未设置 = 树末章；无章 = null
      activeCount: number,                 // status ∈ {planted, progressing} 的伏笔数
      stale: Array<{ id: string, name: string, severity: "warning" }>,
      overdue: Array<{ id: string, name: string, severity: "warning" }>,
      blockedChains: Array<{
        hookId: string,
        hookName: string,
        blockedBy: Array<{ id: string, name: string }>,
        severity: "warning",
      }>,
      writtenUnresolved: Array<{
        id: string,
        name: string,
        status: string,
        expectedResolveNodeId: string,
        expectedResolveChapterNumber: number,
        expectedResolveChapterTitle: string,
        severity: "warning",
      }>,
    },
  },
}

// Res: 400（练习工作区）
{ error: { code: "KIND_MISMATCH", message: "该端点仅适用于小说工作区" } }

// Res: 409（未打开任何项目）
{ error: { code: "NO_PROJECT_OPEN" } }

// Res: 500（outline.json / data.db 不可读；不做额外兜底，与其它只读端点一致）
{ error: { code: "INTERNAL_ERROR" } }
```

**语义**：

| 项 | 口径 |
| :--- | :--- |
| 作用域 | 当前打开的小说工作区；切书 = 换 `data.db` = 另一份结果 |
| 扫描 | 未软删实体**全量**（不走列表 200 条分页上限）+ 可见关系 + 未软删章 + 伏笔；实体上限见 `docs/design/85-diagnostics.md` §3 |
| 严重级 | `error` = 确定矛盾 / 数据完整性；`warning` = 可疑或建议；只有这两档；**每个条目都带 `severity`**，客户端不再按数组身份映射 |
| 分组 | 四个组各管一类规则；**不跨组去重**（同一数据可能在不同规则下各命中一次） |
| 计数 | `counts` 按**渲染行数**统计：entityIssues + relationConflicts + orphans 四数组 + hookHealth 四数组（blockedChains 按链计） |
| 排序 | 严重级（error 前）→ id 的码元序；**平台无关**（不用 `localeCompare`） |
| 引用 | 所有条目带 id + 展示名；客户端用现有详情路由跳转，不二次请求补名 |
| 空数据 | 新书 / 空库 → 各数组为 `[]`，`scanned` 计数为 0（仍是 200） |
| 体量 | 无分页；结果条数 = 规则命中数；`truncated` 只由实体上限触发 |
| 落库 / 缓存 | **不落库、不缓存、无派生表**；每次请求现算 |
| 备份 / 云 | 无新增存储 ⇒ 备份 / 导出 / 云端零改动 |

**失败语义**：入参非法（无入参，故不存在）、练习工作区（400）、未打开项目（409）、数据不可读（500）。规则命中不是失败——空结果也是 200。

**不提供**（明确边界）：写 / 修复 / 忽略 / 已读端点、历史趋势、分页、排序参数、按组过滤、导出报告、人物 × 章矩阵、按章状态快照、正文校对 / 敏感词、AI 深挖（后续单独立项）。
