# 工具目录：提案类与执行类

> 工具分级 / 设计原则 / 执行契约见 [tool-calling.md](./tool-calling.md)；自动工具见 [tool-calling-auto.md](./tool-calling-auto.md)。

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
