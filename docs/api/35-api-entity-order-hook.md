# 实体排序移动与伏笔端点

> 实体 CRUD、名录与人物提及、参考资料导入导出见 [30-api-entity.md](./30-api-entity.md)。

### PUT /api/v1/entity/event/:id/move

调整事件在时间轴上的位置（拖拽重排）。**仅 `event` 类型支持**——时间轴事件顺序是全局事件线性序，持久化到 data.db `entities.sort_order` 列（组内排序键）。

```typescript
// Path
type: "event";                // 仅事件可排序（其余实体类型无 sort_order 语义）
id: string;

// Req（shared: entityMoveReqSchema，命名风格同 outlineMoveReqSchema）
{
  order: number;             // 目标位置（0-based 全局事件线性序，范围 [0, 事件总数]）
}

// Res: 200（shared: entityMoveResSchema）
{
  moved: true;
}

// Res: 404
{ error: { code: "ENTITY_NOT_FOUND" } }
```

**语义**（与 `PUT /outline/:nodeId/move` 口径一致）：
- `order` 超过当前事件总数 → clamp 到末尾（不返回 4xx）；**负数在 HTTP 层被 schema 拒绝（400 VALIDATION_ERROR，`z.number().int().min(0)`）**——db 层 moveEvent 对负数 clamp 至 0 仅为内部防御语义（HTTP 路径不可达）。
- 排序为拖拽权威：移动后事件列表（`GET /api/v1/entity/event`）按新 `sort_order` 升序返回。
- **跨组拖拽**：事件拖到另一时间点区块 = 改挂载（`occurs_at` 关系移除 + 新建）+ 重排——由前端**单请求调用复合端点 `POST /entity/event/:id/move_to`**（服务端事务内一次完成，见下节；两步分调已废弃——非事务有中间态风险）。

### PUT /api/v1/entity/timepoint/:id/move

> 实现：AI 的排序提案（`propose_reorder_timepoints`）确认后由执行器重排 `sort_order` 并经 `notifyDataChanged` 通知列表重拉——客户端不自行排序。

调整时间点在时间轴上的位置（拖拽重排）。**仅 `timepoint` 类型支持**——时间点顺序是全局时间点线性序（组间顺序），持久化到 data.db `entities.sort_order` 列。

```typescript
// Path
type: "timepoint";            // 仅时间点可排序
id: string;

// Req（shared: entityMoveReqSchema 同款）
{
  order: number;             // 目标位置（0-based 全局时间点线性序，范围 [0, 时间点总数]）
}

// Res: 200（shared: entityMoveResSchema 同款）
{
  moved: true;
}

// Res: 404
{ error: { code: "ENTITY_NOT_FOUND" } }
```

**语义**：同 event move（clamp 到末尾、负数 400）。**拖拽时间点不修改其下事件序**——仅重排时间点 sort_order（整组移动不动内部；双独立线性序）。


### PUT /api/v1/entity/setting/:id/move

设定同级重排 / 改父 + 重排（2026-08）。**仅 `setting` 类型支持**——设定手动排序 = 同级组内线性序（同父/同根组内 0..n-1），持久化到 data.db `entities.sort_order` 列（新语义；列本身已引入，**无 DDL 迁移，SCHEMA_VERSION 保持 5**）。

```typescript
// Path
id: string;   // 设定实体 id（set- 前缀）

// Req（snake_case）
{
  // 目标父设定 id；null = 移为顶层根（无上级）。null 与「不传」均视为根目标；
  // 与当前父相同（含同为根）→ 不改父，仅重排
  parent_id: string | null;
  // 目标位置（0-based 同级组内序）：改父后 = 新父子级组内位置 / 未改父 = 当前同级组内位置；
  // 越界 clamp（负数 400 schema 拒绝；超组内数 → 组尾）；不传 = 追加到组尾
  order?: number;
}

// Res: 200
{
  moved: true;
}
```

**语义**：

- **复合写端点（对齐 event `move_to` 先例）**：改父 + 重排**一次事务提交**——①目标父存在性校验（不存在/已软删 → 400 `VALIDATION_ERROR`）；②改父（parent_id ≠ 当前父）→ 事务内建新 belongs_to 边（**防环沿用层级校验**，自指/成环 → 400 `VALIDATION_ERROR`）+ 删旧边；③重排目标同级组（组内 0..n-1 重写 sort_order，仅被移行刷 updated_at——版本戳语义；组内排序键 = `sort_order IS NULL, sort_order ASC, name ASC`，存量 NULL 沉底）。
- 设定不存在/已软删 → 404 `ENTITY_NOT_FOUND`。
- **幂等 no-op**：parent_id 与当前父相同且 order 指向当前位置 → 仅重写组内序（无副作用等价结果）。
- 前端「设定树」：手动排序模式拖拽行间插入线 / ↑↓ 箭头按钮走本端点；拖拽改父流程由原「createRelation + deleteRelation 两步」切换为本端点（详情页 handleSetParent 流程不动，超范围）。
- 其余实体类型无此端点（同 event/timepoint move 先例：仅相应类型支持排序端点）。

### POST /api/v1/entity/event/:id/move_to

事件跨组拖拽复合端点（改挂载 + 重排一次提交，事务原子）。**由前端跨组拖拽单请求调用**——替代「DELETE 旧 occurs_at + POST 新 occurs_at + event move」的按序两步分调（非事务有中间态风险，已废弃）。

```typescript
// Path
id: string;                    // 事件 id（ev- 前缀）

// Req（shared: eventMoveToReqSchema，.strict()）
{
  timepoint_id: string | null; // 目标时间点 id（须为存在且未软删的 timepoint，服务端校验）；
                               //   null = 移出到「未挂载」兜底区（仅重排，不建挂载）
  order: number;               // 目标位置（0-based 全局事件线性序，语义同 event move：越界 clamp、负数 400）
}

// Res: 200（shared: entityMoveResSchema 同款）
{
  moved: true;
}

// Res: 404
{ error: { code: "ENTITY_NOT_FOUND" } }   // 事件不存在或已软删（事务回滚，旧挂载不丢）

// Res: 400
{ error: { code: "VALIDATION_ERROR" } }   // timepoint 不存在/已软删（ENDPOINT_NOT_FOUND 映射）、参数校验失败
```

**事务内语义**（`withTransaction` 一次提交，失败整体回滚）：
1. 读事件当前 `occurs_at` 挂载（未软删）；
2. **改挂载**：目标与旧挂载不同（或目标为 null）→ 物理删除旧 occurs_at（关系轻量可重建）；目标与旧挂载相同 → **幂等跳过重建**（关系 id 不变，只重排）；
3. `timepoint_id` 非 null → 建立新 occurs_at（timepoint → event，1:n 校验在此路径天然满足——旧挂载已移除）；
4. `moveEvent` 重排全局事件线性序（组内序 = 全局序投影，跨组后全数组重排）。

---

### GET /api/v1/hook/expected

伏笔专属只读端点（不属泛型 `/entity` 面）：取**挂在某个大纲节点上的待回收伏笔**，供写作页卷章导航栏的「本章待回收 · N」块使用。

**为什么不走 `GET /api/v1/entity/hook?filters=`**：`data.expected_resolve_node_id` 是伏笔专属语义，通用 `filters` 只有 `status` / `tags`——把节点过滤塞进通用查询面，等于让一条伏笔规则漏进所有实体类型的口径。

```typescript
// Query（必填；缺省 / 空串 → 400 VALIDATION_ERROR）
{
  node_id: string;   // 大纲节点 id（通常为当前章 ch-…）
}

// Res: 200（无分页：单章命中量天然很小）
{
  items: Array<{
    id: string;                // hook- 前缀
    name: string;
    status: "planted" | "progressing";   // 已归一到「未回收」两态（缺失 status → planted）
  }>;
}

// Res: 400
{ error: { code: "VALIDATION_ERROR" } }   // 缺 node_id
```

**语义**：

- 命中 = 未软删 + `type = 'hook'` + `data.expected_resolve_node_id` **字面相等**于 `node_id`（**不做**「已过期 / 该回收了」派生——那层判定属分析层 `packages/tools` 的 `ready_to_resolve`）。
- 状态未回收：`resolved` / `abandoned` 不列（已回收、已弃用都不再「待回收」），口径与客户端 `hookGroupOf` 的 active 分组同源；`data.status` 缺失按 `planted`（创建即埋设）。
- **坏 JSON 不打挂列表**：`data` 提取带 `json_valid` 守卫（SQLite `CASE` 懒求值），单条非法 JSON 行不匹配、不打挂整表查询（同 `listEntities` 的 `parseDataColumn` 防御口径）。
- 排序 = `name` 升序 + `id` 升序（rail 行序稳定）；空命中 → `items: []`（客户端据此不渲染整块）。
- 写侧不变：预计回收节点仍是 `data.expected_resolve_node_id`（`hookDataSchema`，UI 选择器只列章）。

---

### GET /api/v1/hook/written-unresolved

伏笔专属只读端点：取**「已写未回收」伏笔**——预计回收的章已经写了正文、伏笔却仍未回收。供伏笔页的「已写未回收」标记 / 筛选（以及写作页 rail 的计数块）使用。

```typescript
// Query：无参

// Res: 200（无分页：单书命中量小）
{
  items: Array<{
    id: string;                          // hook- 前缀
    name: string;
    status: "planted" | "progressing";   // 已归一到「未回收」两态（缺失 status → planted）
    expectedResolveNodeId: string;       // 预计回收章节点 id
    expectedResolveChapterNumber: number; // 全局章序号（`deriveChapterOrder` 口径）
    expectedResolveChapterTitle: string;
  }>;
}
```

**语义**：

- 四个条件**在一个 SQL 查询里**判定（正文判定走 `EXISTS` 子查询，不先把伏笔拉进内存再逐条扫正文）：未软删 + `type = 'hook'` + `data.status ∈ {planted, progressing}`（缺失按 `planted`）+ `data.expected_resolve_node_id` 非空 + **该章 `document_records.content_text` 非空白**（`owner_kind = 'chapter'`）。
- **与 `analyze_hook_health` 的 `overdue` 不是一回事**：`overdue` 是时间衰减（埋设龄期 > 半衰期 × 2），本端点只问「该回收的章已经写了、伏笔却还没回收」（看正文是否已写，不看龄期）。
- 章号 = `deriveChapterOrder`（阅读序单源，含软删章的既有口径）；脏引用（预计回收章已不在大纲树里）不列表。
- **坏 JSON 不打挂列表**：`data` 提取带 `json_valid` 守卫（同 `/expected`）。
- 排序 = 章号升序 + `name` + `id`（最早该回收的在前，行序稳定）；空命中 → `hooks: []`。
- 数据源与 `analyze_hook_health` 的 `written_unresolved` 同源（db `listHooksWrittenUnresolved`）——两处不可各拉一条判定链。
