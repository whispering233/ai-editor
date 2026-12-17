# 段落批注（190）

> 批注 = AI 对某一章的某一段原文的一句话意见；锚点存独立表，**不改正文**。设计见 [`../design/95-annotations.md`](../design/95-annotations.md)，表结构见 [`../db/10-db-novel.md`](../db/10-db-novel.md)，界面见 [`../ui/DESIGN-layout-components.md`](../ui/DESIGN-layout-components.md) `writing-page`「批注」抽屉一栏。

## GET /api/v1/annotation

按章列出批注（只读派生，不调 LLM、不落库）。仅小说工作区。

```typescript
// Query
chapter_id: string;              // 必填（ch-*）；缺失 → 400 VALIDATION_ERROR

// Res: 200
{
  items: {
    id: string;                  // ann-*
    chapterId: string;
    quote: string;               // 锚点原句（客户端据此现算位置）
    body: string;
    author: "ai";
    status: "open" | "resolved" | "dismissed";
    kind: "structure" | "character" | "dialogue" | "prose" | "general";
    createdAt: string;           // ISO 8601
    updatedAt: string;
  }[];
  counts: { open: number; resolved: number; dismissed: number };
}
```

**语义**：

- **类型（`kind`）**：`structure` / `character` / `dialogue` / `prose` / `general`。前四类由 AI 在提交时选（`docs/api/tool-calling-auto.md`）；`general` = 旧数据 / 兜底。**筛选是客户端本地行为**，不新增 query 参数。

- 排序 = `open` 优先（`created_at` 升序）→ `resolved` / `dismissed`（`updated_at` 降序）→ 同组内 `id` 升序（**码元比较**，不用 `localeCompare`）。**orphan 不在这里判定**（位置是客户端的派生结果，服务端不知道锚点是否仍然存在）。
- **只返回可见章的批注**：章软删 ⇒ 该章整批不可见（不报 404，返回空列表 `items: []`）；章不存在 / 不是 `chapter` ⇒ 404 `OUTLINE_NODE_NOT_FOUND` / 400 `VALIDATION_ERROR`（两者都按「查询目标是否合法」处理，不返回空列表——空列表会让客户端把「章 id 打错」误当成「这章没有批注」）。
- 不分页：单章批注量级 = 一次审稿上限 × 重审次数，全量返回；不做 `offset` / `limit`。

**为什么必须带 `chapter_id`**：全库批次会诱导「跨章收件箱」这个 v2 能力提前落地；v1 的消费面只有写作页的章级抽屉。

## PATCH /api/v1/annotation/:id

切换状态（作者了结 / 退回）。

```typescript
// Path
id: string;

// Body
{
  status: "open" | "resolved" | "dismissed";   // 必填；三态可互相切换
}

// Res: 200
{
  id: string;
  status: "open" | "resolved" | "dismissed";
  updatedAt: string;
}
```

- 幂等：写入同值也返回 200 并推进 `updated_at`（不做「无变化就早退」，那会让「刚点过又点一次」的客户端时钟与服务端不一致）。
- 章已软删 ⇒ 404 `ANNOTATION_NOT_FOUND`（与 GET 的「整批不可见」口径一致：不可见的对象一律按不存在处理）。
- 不存在 ⇒ 404 `ANNOTATION_NOT_FOUND`。

## DELETE /api/v1/annotation/:id

**物理删除**（不进回收站）。用途 = 清理位置已失效的 orphan 与作者不想留的意见。

```typescript
// Path
id: string;

// Res: 200
{ deleted: true }

// Res: 404
{ error: { code: "ANNOTATION_NOT_FOUND" } }
```

- 与 `PATCH` 的差别：`dismissed` 是「不采纳但留档」，`DELETE` 是「这条我不要了」。两者都允许，语义不同，不合并。
- 章已软删 ⇒ 404（同 PATCH）。

## 写入路径（没有 REST 写入口）

批注**只能由 AI 经 `submit_annotations` 工具写入**（对话链路，见 [`80-api-chat.md`](./80-api-chat.md) 的 `context.annotation_review`）。没有 `POST /annotation`：作者写批注是未排期能力（`author` 列已留）。

## 边界与错误

| 场景 | 行为 |
| :--- | :--- |
| 练习工作区 | 400 `KIND_MISMATCH`（路由组挂 `requireKind("novel")`） |
| 无项目 | 409 `NO_PROJECT_OPEN`（与其余项目内端点一致） |
| 非章的大纲节点 id（卷 / 场） | 400 `VALIDATION_ERROR` |
| 章不存在 / 实体 id 等非大纲节点 id | 404 `OUTLINE_NODE_NOT_FOUND` |
| 章软删 | GET 空列表；PATCH / DELETE 404 `ANNOTATION_NOT_FOUND` |
| 批注随备份 / 云端 | 随 `data.db` 走，端点无感知；**不进任何导出物** |
