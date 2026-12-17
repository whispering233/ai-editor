# 章正文（块文档）

> 实现：自动保存 = 编辑器内容变化后空闲落盘（`AUTOSAVE_DELAY_MS`），卸载 / 切路由前 flush；**保存失败必须可见**（顶部错误条 + 重试，不静默），组件已卸载时（切章那一刻）改走全局 toast。手动保存按钮恒发一次 PUT（保底入口，不是关页面 / 退出桌面版的自动兜底）。

> 章级正文的读写端点。公共约定/命名/响应结构见 [api-public.md](./api-public.md)，错误码见 [error-code.md](./error-code.md)；
> 请求/响应 schema 单一来源：`@whispering233/ai-editor-shared` `types/api.ts`；接口索引见 [00-api-index.md](./00-api-index.md)。
> 设计语义与不变式见 [`../design/10-data-model.md`](../design/10-data-model.md) §13。

**载荷**：`content` = 块编辑器原生文档（块数组）的 **JSON 字符串**，真相存 `data.db` 的 `document_records`（`owner_kind='chapter'`，`owner_id` = 章节点 id）。服务端另存 `content_text`（**server 派生的轻量 md 投影**，供 AI 读取/摘要/字数）：

- **投影只能由服务端生成**：读写端点都不接受、不信任客户端提交的投影文本；写入时按块数组重算（派生失败不阻断保存，最坏退化为尽力抽取的文本）。
- **正文不进 `outline.json`**、不落项目目录文件；备份/导出/云端随 `data.db` 一起走（客户端无额外路径）。

### GET /api/v1/manuscript/:chapterNodeId

读取某章正文（含版本戳，供保存时的冲突判定）。

```typescript
// Path
chapterNodeId: string;

// Res: 200
{
  chapterNodeId: string;
  content: string;            // 块数组 JSON 字符串；从未写过 = ""（客户端按空文档处理）
  updatedAt: string | null;   // 版本戳（ISO 8601）；从未写过 = null
  charCount: number;          // 正文字数 = content_text 的 **JS 字符串长度**（UTF-16 code unit，与端点同源口径）；从未写过 = 0
}

// Res: 400（节点类型不是章）
{ error: { code: "VALIDATION_ERROR", message: "正文只能挂在章节点上: sc-9" } }

// Res: 404（节点不存在 / 已软删）
{ error: { code: "OUTLINE_NODE_NOT_FOUND" } }
```

### GET /api/v1/manuscript/:chapterNodeId/text

阅读模式取某章**纯文本**（`content_text` 投影：与 AI 读取 / 导出 / 字数统计同源，**不读块 JSON**）。只读、无副作用；响应 schema = shared `manuscriptTextResSchema`。

```typescript
// Path
chapterNodeId: string;

// Res: 200
{
  chapterNodeId: string;
  text: string;        // content_text 原样投影；从未写过 = ""；段落以 \n 分隔（不重排）
  charCount: number;   // = text.length（JS 字符串长度，与 GET /manuscript/:id 同口径）
}

// Res: 400（节点类型不是章）
{ error: { code: "VALIDATION_ERROR", message: "正文只能挂在章节点上: sc-9" } }

// Res: 404（节点不存在 / 已软删，与 GET /manuscript/:id 同语义）
{ error: { code: "OUTLINE_NODE_NOT_FOUND" } }
```

- 仅小说工作区（路由组挂 `requireKind("novel")`，练习 → 400 `KIND_MISMATCH`）。
- 不返回块 JSON / 版本戳：阅读页不进入编辑与保存路径，不带编辑态字段。
- **空章 ≠ 404**：200 且 `text === ""` 才是「还没有正文」；404 是「章节不存在或已删除」，客户端不得降级成空章文案。

### PUT /api/v1/manuscript/:chapterNodeId

保存某章正文（整篇覆盖；客户端把编辑器文档序列化为块数组 JSON 字符串提交）。

```typescript
// Path
chapterNodeId: string;

// Req
{
  content: string;              // 块数组 JSON 字符串（服务端浅校验：JSON.parse 后必须是数组，否则 400）
  base_updated_at?: string;     // 保存前读到的版本戳；提供时不一致 → 409 DOCUMENT_STALE
                                // 省略 = 不做冲突检查（「覆盖保存」与导入路径显式使用）
  force_snapshot?: boolean;     // 可选，默认 false。true = 为「被覆盖的旧内容」强制压一份章快照
                                // （绕过节流，去重与预算照旧）；仅在内容确实变化时生效，409 时不压
}

// Res: 200
{
  updated: true;
  updatedAt: string;            // 本次写入后的新版本戳
  charCount: number;            // 重算后的字数
}

// Res: 400（两条路径，状态码/错误码相同）
// ① schema 层：content 缺失/非字符串/含未知字段（请求体 .strict）→ Zod 默认消息 + fields:["content"]
//   例：{ error: { code: "VALIDATION_ERROR", message: "Invalid input: expected string, received undefined", fields: ["content"] } }
// ② 路由层：content 不是合法块数组 JSON（解析失败 / 解析后非数组）
{ error: { code: "VALIDATION_ERROR", message: "content 必须是块数组 JSON 字符串" } }

// Res: 404（节点不存在 / 已软删）
{ error: { code: "OUTLINE_NODE_NOT_FOUND" } }

// Res: 409（版本戳不一致：另一标签页/窗口写过）
{ error: { code: "DOCUMENT_STALE", message: "正文已被其他窗口修改" } }
```

**语义**：

| 项 | 口径 |
| :--- | :--- |
| 层级 | **仅 `chapter`**——卷/场景 → 400（与 `current_position`、Delta 锚点、伏笔锚点的章级口径一致） |
| 生命周期 | 行随章存在：章软删 → 端点 404（正文行保留，还原后原样回来）；章 purge → 正文行一并物理删 |
| 副作用 | 保存正文**不产生 Delta、不推进 `current_position`**、不进关系表（内容不是状态事实）；**唯一附加副作用 = 码字日统计**（见下） |
| 版本戳 | 每次写入更新 `updated_at`；多标签页/多窗口共用同一章时靠 `base_updated_at` 拦截覆盖 |
| 并发 | 同项目单进程写；无需乐观锁之外的保护（多标签页为已登记延期项，此处只做防覆盖） |

**`force_snapshot`**：给「整章覆盖」类客户端动作留退路，当前唯一消费者 = 正文「全部替换」。语义与边界：

- **只绕过节流，不去重、不绕预算**：内容未变（`existing.content === content`）根本不压；最新一份快照与待压内容相同也不压；`MAX_SNAPSHOTS_PER_DOCUMENT` 与全书预算照常裁剪。
- **在版本戳比对之后执行**：400 / 404 / 409 时不产生快照。
- **best-effort 不变**：快照写失败只记日志，不改变 200。
- **一次性语义**：客户端只在触发「全部替换」的那次保存上带 `true`，该次保存结束（成功或失败）即清除，不进入后续自动保存。
- 口径详见 [`../design/97-find-replace.md`](../design/97-find-replace.md) §4。

### 与大纲接口的关系

`GET /api/v1/outline?with_metadata=true`（见 [60-api-outline.md](./60-api-outline.md)）的章节点 `metadata` 增 `textLength`（= `document_records.content_text` 长度；无文档 = 0）与 `documentUpdatedAt`（= `document_records.updated_at`；无文档 = 字段缺省）——大纲树与写作页卷章导航栏据此显示「已写 / 字数」，写作页在最近打开失效时据此回退解析最近编辑的章，**不读取正文全文**。

**与写作页「最近导航」的关系**：`#/writing` 先读 localStorage `ai-editor:writing-last-opened`（per-book 最近打开），命中不了才回退到 `documentUpdatedAt` 最大值。`PUT` 返回的 `updatedAt`（本次写入后的 `document_records.updated_at`）同时是 `documentUpdatedAt` 的取值；客户端保存成功后用它更新本地大纲镜像，回退指针因此立即生效（不重拉大纲树）。

### 导入导出（无端点）

正文的导入导出是**纯客户端功能**，沿用现有读写端点，不新增 API：

- **导出**：块 JSON（无损，可再导入）/ markdown（**有损**：颜色/对齐/嵌套/媒体在 md 中无表达，导出前必须提示用户）/ 纯文本 TXT（**有损**：只保留 `content_text` 文本；两种排版——保真 = 段间空行、不缩进；网文 = 段首两个全角空格、段间不空行。**纯客户端、无端点、不可再导入**；正文第一行 = `第M章 章名`，文件名 = `{章名}.txt` / `{章名}-网文.txt`（章名空 → `正文.txt` / `正文-网文.txt`））；
- **TXT 的正文来源**：编辑器最新块 JSON（`latestRef`，**含未保存改动**）→ shared `blocksToPlainMd`（与 `content_text` 同源）→ shared `buildNovelTxt`；不读服务端、不新增端点、不新增依赖。章名空 → `第M章`；编号取不到 → 只用章名；都空 → `正文`。
- **导入**：块 JSON（浅校验后覆盖）/ markdown（先解析再与原文比对，**存在无法导入的结构时必须提示**并让用户确认，不静默丢弃）。

同款能力对参考资料正文同样可用（见 [30-api-entity.md](./30-api-entity.md)）。

### 码字统计（无独立写端点）

每次 **PUT** 都按保存前后的 `content_text.length` 做差：**只有正差**（本章变长了多少）累加到服务端本地日的 `writing_stats_daily` 行（见 [130-api-writing-stats.md](./130-api-writing-stats.md)）。删除 / 回退 / 覆盖为空**不扣减**；粘贴与文件导入经同一保存路径的正差照常计入。

- **不新增请求字段**：日期、增量都由服务端计算，客户端不能提交；
- **best-effort**：统计写失败不回滚正文、不改变本端点的 200；最坏少记当天一次（正文主数据优先）；
- **无独立写 / 删端点**：不允许人工改统计，也不做历史重算；
- 统计行随 `data.db` 进入备份 / 导出 / 云端 / 恢复 / 导入；恢复旧包会把统计一并回退。
### 章级历史（快照 + 恢复）

保存正文时**服务端自动**把「被覆盖的旧内容」压一份快照（用于误操作找回），客户端保存后无需任何额外调用；历史随 `data.db` 进备份 / 云端 / 导入导出。表与不变式见 [`../db/10-db-novel.md`](../db/10-db-novel.md)「document_snapshots」。

> 实现：**章正文保存核心 `saveChapterContent` 是 `PUT` 与 `restore` 的唯一写路径**（禁止为恢复另起第二份保存逻辑）：浅校验 → 版本戳比对 → 派生投影 → 压被覆盖旧内容快照（节流 / 去重 + 裁剪）→ upsert → 码字统计正差。快照与裁剪失败只记日志、不影响保存（历史是附加能力，正文主数据优先）。

- **显式强制留档 = `PUT` 的 `force_snapshot`**（同一条保存核心，不是第二条写路径）：客户端「整章覆盖」动作（当前 = 全部替换）用它绕过节流，保证关窗后仍能回退。

- **数值单一定义** = shared `constants/snapshot.ts`：`CHAPTER_SNAPSHOT_MIN_INTERVAL_MS`（同一章两份快照的最小间隔）/ `SNAPSHOT_RECENT_KEEP`（最近保留份数）/ `SNAPSHOT_DAILY_BUCKET_MS` + `SNAPSHOT_DAILY_BUCKETS`（每日桶窗口与桶数）/ `SNAPSHOT_WEEKLY_BUCKET_MS` + `SNAPSHOT_WEEKLY_BUCKETS`（每周桶窗口与桶数）/ `MAX_SNAPSHOTS_PER_DOCUMENT`（单章份数上限）/ `SNAPSHOT_BUDGET_MULTIPLIER`（全书预算 = 该书正文总量 × 该倍数）。节流、去重与裁剪**全在服务端**（同一份 `data.db` 跨标签页天然一致）。
- **节流**：距该章最新一份快照不足最小间隔 → 本次保存不压快照。
- **去重**：内容与旧值相同（没有「被覆盖的旧内容」）不压；最新一份快照内容与待压内容相同也不压。
- **保留（按年龄分桶）**：最近 `SNAPSHOT_RECENT_KEEP` 份无条件保留；其余按「距本次保存的年龄」滚动分桶——`SNAPSHOT_DAILY_BUCKETS` 个 `SNAPSHOT_DAILY_BUCKET_MS` 桶内每桶保留最新 1 份，其后 `SNAPSHOT_WEEKLY_BUCKETS` 个 `SNAPSHOT_WEEKLY_BUCKET_MS` 桶内每桶保留最新 1 份，更旧丢弃。桶以保存时刻为基准**滚动**计算（不按日历日，避免时区边界）。
- **裁剪**：每章先按上述分桶选保留集（上限 `MAX_SNAPSHOTS_PER_DOCUMENT`）；再按全书预算从最旧删（唯一排序键 = 自增 `seq`，与 `created_at` 无关——同秒多次保存也不会打乱顺序）。**全局预算优先**：极端大书 / 高频编辑时，周份可能被预算裁掉。
- **桶内留最新**：快照存的是被覆盖的旧内容，桶内最新一份 ≈ 该时间窗末尾的状态（与当前正文差异最小）；留最旧会让用户先看到「一周前刚开写」的版本，反而更难找回。
- **坏时间戳防御**：`created_at` 无法解析 / 晚于本次保存时刻 → 该份不参与年龄分桶，按「保留」处理（宁可多留，不因坏值删历史）；但**每章上限优先**——超过 `MAX_SNAPSHOTS_PER_DOCUMENT` 时仍按 `seq` 从旧到新裁，坏值行不豁免。
- **开销口径**：每次真正压入后仍要重算全书预算（`SUM(LENGTH(content_text))`）并跑一次全局裁剪；深度从 4 抬到 15 会让快照行数约 3.75×，库 / 备份 zip / 云端体积随之增长。验收须记录「保存 p50 前后对照 + 千章书快照表行数 / 体积」，不达标先优化（复用保存路径的 `statsDelta` 维护正文累计量），不要静默接受。
- **不做自动 `VACUUM`**：上限管的是活跃数据量，不是库文件大小。
- **客户端对比**：历史抽屉的「对比」是纯客户端 unified diff（快照 → 当前），不新增端点；超过上限时只显示字数差并提示切换「原文」。

#### GET /api/v1/manuscript/:chapterNodeId/snapshots

该章历史列表（**`seq` 降序 = 新→旧**，不带正文）。

```typescript
// Res: 200
{
  snapshots: Array<{
    seq: number;        // 快照 id（自增序号，恢复与单份读取都用它）
    createdAt: string;  // 该快照写入时刻（ISO 8601）
    charCount: number;  // 该快照的正文字数（与当前正文的 charCount 之差 = 「多/少 N 字」）
  }>;
}

// Res: 400 `VALIDATION_ERROR`（节点类型不是章）；Res: 404 `OUTLINE_NODE_NOT_FOUND`（节点不存在 / 已软删）
```

#### GET /api/v1/manuscript/:chapterNodeId/snapshots/:seq

单份快照正文（只读预览；恢复前用它与当前正文比对）。

```typescript
// Res: 200
{
  seq: number;
  createdAt: string;
  charCount: number;
  content: string;   // 块数组 JSON 字符串（与 GET 正文同形，可直喂块编辑器只读渲染）
}

// Res: 400 `VALIDATION_ERROR`（节点不是章 / seq 非正整数）
// Res: 404 `OUTLINE_NODE_NOT_FOUND`（节点不存在 / 已软删）
// Res: 404 `SNAPSHOT_NOT_FOUND`（该章没有这个 seq）
{ error: { code: "SNAPSHOT_NOT_FOUND" } }
```

#### POST /api/v1/manuscript/:chapterNodeId/restore

恢复到某份历史快照。**复用保存核心**（与 `PUT` 同一条写入路径），因此 `updated_at` 推进、码字统计按正差累加（同 PUT 口径）。

```typescript
// Req（.strict）
{ snapshot_id: number }   // 目标快照的 seq（列表端点返回的自增值）

// Res: 200（与 PUT 同形）
{ updated: true; updatedAt: string; charCount: number }

// Res: 400 `VALIDATION_ERROR`（snapshot_id 缺失/非正整数/含未知字段；节点不是章）
// Res: 404 `OUTLINE_NODE_NOT_FOUND`（节点不存在 / 已软删）
// Res: 404 `SNAPSHOT_NOT_FOUND`（快照不属于该章）
{ error: { code: "SNAPSHOT_NOT_FOUND" } }
```

**语义**：

| 项 | 口径 |
| :--- | :--- |
| 恢复前先压当前内容 | **强制**压一份（绕过节流，去重照旧）——因此恢复完还能退回「恢复前那一版」；恢复链可反复 |
| 幂等 | 当前内容与目标快照相同 → 直接返回当前状态：不写库、不产生无意义快照、`updated_at` 不动 |
| 恢复不带版本戳 | 服务端主动动作，不做 `base_updated_at` 冲突判定（客户端恢复前若需防覆盖，先 `GET` 正文自行确认） |
| 快照存什么 | 只存块 JSON + 字数；`content_text` 恢复时由服务端用 shared `blocksToPlainMd` 重算（不做第二份投影） |