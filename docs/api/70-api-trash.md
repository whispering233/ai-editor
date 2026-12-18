# 回收站

> 回收站列表、restore（级联还原）、purge（物理清除）。公共约定/命名/响应结构见 [api-public.md](./api-public.md)，错误码见 [error-code.md](./error-code.md)；
> 请求/响应 schema 单一来源：`@whispering233/ai-editor-shared` `types/api.ts`；接口索引见 [00-api-index.md](./00-api-index.md)。

软删（软删）的实体与大纲节点进入回收站，本体保留可还原；回收站定期清理（实现期定义保留时长）。

> 实现：**级联还原 / 物理清除的唯一实现 = db 包 `queries/trash.ts`**（大纲子树 → 关系、实体侧同构）；路由只管写序与错误映射——大纲侧只要「先 DB 后 JSON」，实体侧是纯 DB 操作（无 `outline.json` 侧），写序天然满足。purge 语义拦截两侧同构（未软删对象拒绕 purge）；clear = 一次读树 + 一次原子写（不要循环逐节点 purge）。

### GET /api/v1/trash

列出回收站中的软删对象。

```typescript
// Res: 200
{
  entities: { id: string; type: string; name: string; deletedAt: string }[];
  nodes:    { id: string; type: string; title: string; deletedAt: string }[];
}
```

### POST /api/v1/trash/entity/:type/:id/restore

还原软删实体（恢复 `deleted_at` 为 NULL），并**级联还原**其关联的关系与 Delta。

```typescript
// Path
type: string;
id: string;

// Res: 200
{ restored: true; restoredRelations: number; restoredDeltas: number }

// Res: 404
{ error: { code: "ENTITY_NOT_FOUND" } }
```

> **可见性**：级联还原全部关系（不因另一端仍软删而跳过）；还原后若某关系的端点仍软删，该关系暂不可见，端点还原后自动可见。

### POST /api/v1/trash/outline/:nodeId/restore

还原软删大纲节点（恢复 `deleted`/`deleted_at` 标记），并**级联还原**其关联的关系与 Delta；子节点若仍在回收站则一并还原。可见性规则同实体 restore（端点仍软删的关系暂不可见）。

```typescript
// Path
nodeId: string;

// Res: 200
{ restored: true; restoredChildren: number; restoredRelations: number; restoredDeltas: number }

// Res: 404
{ error: { code: "OUTLINE_NODE_NOT_FOUND" } }

// Res: 409
{ error: { code: "OUTLINE_ANCESTOR_DELETED", message: "..." } }
// 存在软删祖先：需先还原祖先，杜绝「可见节点挂在不可见父」的畸形树
```

### DELETE /api/v1/trash/entity/:type/:id

彻底删除（purge，物理清除且不可恢复）：清除实体本体及其关联的关系与 Delta。仅用于回收站清理。

```typescript
// Path
type: string;
id: string;

// Res: 200
{ purged: true }
```

### DELETE /api/v1/trash/outline/:nodeId

彻底删除大纲节点（purge，物理清除且不可恢复）：**递归物理删除整棵子树**（子节点一并清除），并清除其关联的关系、Delta、章正文行、历史快照与批注。仅用于回收站清理。

```typescript
// Path
nodeId: string;

// Res: 200
{ purged: true }
```

### POST /api/v1/trash/clear

清空回收站（一次性物理清除两侧全部软删对象，不可恢复）。

```typescript
// Req: (none)

// Res: 200
{
  purgedEntities: number; // 实际清除的软删实体数（按回收站列表条目计）
  purgedNodes: number;    // 实际清除的软删大纲节点数（含随父级一起消失的子孙）
}
```

**语义**：

- 服务端一次读树 → 取「父未软删」的顶层软删节点 → 收集整棵子树 id → 一次 `cascadePurge` 清关系 / Delta → 清正文行 / 历史快照 / 批注 → **一次原子写**移除这些顶层节点；实体侧逐个 `purgeEntity` 并清理 reference 正文行。
- **幂等**：回收站为空（或已被并发清掉）→ 200 `{ purgedEntities: 0, purgedNodes: 0 }`，**不返回 400 / 404**。
- 只删**已软删**对象；未软删数据不受影响。
- 部分失败（IO / DB 错误）→ 500；客户端重拉列表即可（已清除的部分不会回来）。
- 写序与单条 purge 一致（先 DB 后 JSON）；极端崩溃窗口（DB 已清、JSON 未写）也与单条 purge 相同，属已知边界。

---
