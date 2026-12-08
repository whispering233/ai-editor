# 项目管理

> **项目 = 工作区**（2026-10）：创作根下的顶层单位，类型由 `project.json` 的 `kind` 决定（缺省 `novel`；`practice` = 文风仿写练习工作区，目录 `practice/`）。工作区抽象见 [`../design/00-master-design.md`](../design/00-master-design.md)；练习端点见 [120-api-practice.md](./120-api-practice.md)。
>
> 项目（书）创建/打开/关闭/书架列表/配置/项目规则文件（AGENTS.md）/导出/导入。公共约定/命名/响应结构见 [api-public.md](./api-public.md)，错误码见 [error-code.md](./error-code.md)；
> 请求/响应 schema 单一来源：`@whispering233/ai-editor-shared` `types/api.ts`；接口索引见 [00-api-index.md](./00-api-index.md)。

### POST /api/v1/project/create

创建新项目。

```typescript
// Req
{
  path: string;          // 项目目录路径（绝对路径）——客户端按 shared 常量表的 kind→目录映射拼（novel = books/、practice = practice/）
  config?: {
    name?: string;       // 项目名称，默认取目录名
    language?: "zh" | "en";
    kind?: "novel" | "practice";  // 工作区类型（缺省 novel）；落 project.json，决定目录约定之外的 AI 工具集/提示词/导航
    author_id?: string;  // **仅 kind = "practice"**：预置作家 id（shared AUTHOR_CATALOG 的键），落 project.json 的 author_id
                         //   （懒创建练习工作区时由客户端传入）；kind = "novel" 传入 → 400 VALIDATION_ERROR；
                         //   给了但不在预置清单内 → 400 VALIDATION_ERROR
    // prompt 已移除：strict schema 不接受该字段（传入 → 400 VALIDATION_ERROR）；
    // 项目规则改由 PUT /api/v1/project/agents 写入 AGENTS.md
  };
}

// Res: 200
{
  id: string;            // project_id
  path: string;
  created: true;
}
```

**工作区类型语义（2026-10）**：`kind` 只影响后续能力面（工具集 / 内核提示词 / 路由守卫 / 导航）与**删除时的目录约束**（见 `/project/delete`）；create 仍只校验路径合法性（与既有行为一致），不强制 `path` 落在对应目录下。`kind` 不影响响应体。

### POST /api/v1/project/open

打开已有项目。

```typescript
// Req
{
  path: string;          // 已有项目目录（必须包含 project.json）
}

// Res: 200
{
  id: string;
  name: string;
  language: "zh" | "en";
  config: ProjectConfig;  // 完整项目配置
  // ProjectConfig 含 schema_version: number（对应 project.json 的 schema_version）
  // 附加字段（shared projectOpenResSchema 未含，服务端附加构造）：
  //   rebuilt?: true    —— 删库重建发生（提示客户端「已重建」）
  //   migrated?: true   —— 前向迁移发生（旧版本经 runMigrations 自动升级；与 rebuilt 互斥）
  //   fromVersion?: number —— 重建/迁移前的旧版本号（备份/快照命名 v{n}）
}
```

**副作用（2026-09）**：open 成功后服务端把目标目录的绝对路径合并写入**创作根** `.ai-editor/config.json` 的 `lastProject`（原子写，保留同文件其他键）——下次启动自动打开这本书（见 `../design/build.md` §启动流程）。写入失败（只读目录等）静默，不影响 open 结果。

**路径校验（create/open 通用）**：
- 路径需规范化（`path.resolve`），拒绝相对路径逃逸与符号链接指向项目目录之外（防越权读写任意目录）。
- open 必须校验目标目录包含 `project.json`，否则拒绝。
- 校验失败返回 `{ code: "INVALID_PROJECT_PATH" }`（400）。

**schema 版本检测（open 时）**：
- 以 data.db 的 `user_version` 为准判定，三分支：
  - **同版本**（`user_version` === 当前）→ 正常打开。
  - **旧版本**（`user_version` < 当前）：
    - **有迁移路径**（`MIGRATIONS` 存在从当前版本到目标版本的连续迁移链，见 `../design/10-data-model.md` §7）→ **前向迁移**（`runMigrations`：整批迁移前自动快照 `data.db.v{n}.{时间戳}.bak` + 每迁移一个事务原子提交）；响应附加 `migrated: true` + `fromVersion`；数据保全完整。
    - **无迁移路径** → **删库重建兜底**（备份 `data.db.v{n}.bak` + `outline.json.v{n}.bak`、重置 outline 空树、清空回收站）；响应附加 `rebuilt: true` + `fromVersion`。
  - **未来版本**（`user_version` > 当前——堵「装新版后回退旧版 → 降级重建清零」的降级数据丢失路径）：**拒绝打开**，返回 409 `PROJECT_VERSION_NEWER`（message 提示「项目 data.db 版本高于当前程序版本，请升级程序后打开」）；**不触发任何重建/备份/写操作**，数据文件原封不动。
- `project.json` 的 `schema_version` 仅用于 JSON 结构判断。

### POST /api/v1/project/close

关闭当前项目（释放数据库连接）。

```typescript
// Req: (none)

// Res: 200
{
  saved: true;
}
```

### POST /api/v1/project/delete

删除书架中的一本书（本地目录 + 可选云端目录）。**删除不可恢复**：本地 `.backups/` 在该书目录内，随目录一并删除。**练习工作区的删除 = 重置**（删后预置作家卡回到「未开始」；作家素材与预置说明不受影响）。

```typescript
// Req
{
  path: string;           // 工作区目录绝对路径；须是「该 kind 对应目录」的直接子目录且含 project.json
                          //   （novel → <创作根>/books/、practice → <创作根>/practice/；
                          //    不存在/链接跳转/不在对应目录下 → 400 INVALID_PROJECT_PATH）
  force?: boolean;        // true = 云端前置推送失败时仍然删除本机（缺省 false = 中止、不删任何东西）
  delete_remote?: boolean;// true = 同时删除该书云端目录并清掉 cloud.json 的该书 state；
                          //   缺省 false = 云端备份原样保留（用户可在云盘网页自行删除）
}

// Res: 200
{
  deleted: true;
  path: string;
  pushed?: { fileName: string };  // 删除前推送成功的那一份（云盘已配置且该书有同步记录时才有）
  remoteDeleted?: true;           // delete_remote 且云端目录删除成功
  remoteError?: { code: string; message: string };  // delete_remote 失败：本地已删、云端保留（best-effort）
}
```

**语义**：

1. **删除前推送（纯本地判据，不碰网络）**：`cloud.json` 已配置**且**该书有 book state（推过/拉过）→ 先打包本机最新状态并推送一次（未打开的书临时开 data.db，同覆盖前快照管道）；其余情况（云盘未配置 / 该书从未上云 = 「一个云端备份都没有」）→ 直接删，不发任何云端请求。
2. **推送链路失败 → 不删**，按原错误码返回（云错误：不可达 / 认证 / 配额 → 502 `CLOUD_*`；冲突 → 409 `CLOUD_CONFLICT`；备份包超云盘单文件上限 → 400 `CLOUD_BACKUP_TOO_LARGE`；打包或统计失败等本机错误 → 500 `INTERNAL_ERROR`）；`force: true` 才继续删（最新改动不会上云，风险由用户确认时承担）。**前置推送对未打开的书用裸连接打开 `data.db`（不走 open 的版本对齐管道）**——删书不应触发迁移/重建；版本更高导致的读取失败按 500 处理（可 `force` 越过）。
3. **删除动作顺序**：若删的是当前打开的书：`closeProject` + 清空 `currentProject` + 抹掉 `<创作根>/.ai-editor/config.json` 的 `lastProject` 键（下次启动回书架，不指向已删目录）→ 物理删目录。
4. **`deleteRemote` 是 best-effort**：在本地删除**之后**执行（WebDAV 集合删除 = 尾斜杠 + `Depth: infinity` + 清 `cloud.json` state）；失败不改变「本地已删」的结果，以 `remoteError` 返回，UI 提示可去云盘网页手动清理。
5. 目标已是当前书时，删完客户端应回书架并发刷新书架/项目配置/云端状态。

**错误码**：400 `INVALID_PROJECT_PATH`（路径非法/已不存在/不在该 kind 对应的工作区目录下/目录不含 `project.json`）、400 `CLOUD_BACKUP_TOO_LARGE` / 502 `CLOUD_*` / 409 `CLOUD_CONFLICT` / 500 `INTERNAL_ERROR`（前置推送链路失败且未 `force`）。

### GET /api/v1/project/list

书架列表：扫描创作根下**各工作区目录**（`books/` 与 `practice/`）中含 `project.json` 的直接子目录，供根首页按 `kind` 分区展示。

```typescript
// Query: (none)

// Res: 200
{
  rootPath: string;   // 创作根（server 启动参数 projectRoot）
  books: Array<{      // 字段名保留 books（历史命名）：内容 = **全部工作区**，按 kind 区分
    id: string;        // project.json 的 id（**项目身份**：当前工作区高亮/打开判定一律按它，不按 name）
    name: string;      // 目录名（书名 / 练习区名）
    path: string;      // 工作区目录绝对路径（创作根/<kind 目录>/<名字>/）
    kind: "novel" | "practice";  // 工作区类型（旧文件缺 kind → 服务端兜底 novel 后输出）
    authorId: string | null;      // **仅练习工作区**：预置作家 id（project.json 的 author_id；缺失/未知 → null）——
                                  //   客户端据此把练习行与预置作家清单对应；**解析不到预置作家的练习行客户端不展示**（存量目录留盘）
    updatedAt: string; // project.json 的 updated_at（ISO 8601）
  }>;
  unreadable: Array<{ // 有 project.json 但读不出来（JSON 语法坏 / 顶层结构不符）的目录：不列入 books，但必须让用户看见
    name: string;     // 目录名（读不出 name，只能用目录名）
    path: string;     // 目录绝对路径（创作根/<kind 目录>/<名字>/）
    reason: string;   // 原始错误消息（给人排障用，非稳定契约）
  }>;
}
```

**语义**：
- **不依赖当前项目**——待命（无 currentProject）时同样可用；目录不存在返回空数组（不报错）。
- 排序按 `updatedAt` 倒序（最近更新在前）；**分区渲染由客户端做**（服务端不做分组逻辑；练习分区与预置作家清单的合并（未开始卡）也在客户端——服务端只报盘上已有工作区）。
- 过滤规则：仅目录 + 含 `project.json`（`readProjectFile` 探测）；无 project.json 的目录（如草稿箱）与普通文件不列出。
- **坏 `project.json` 不拖垮列表**：某个目录的 `project.json` 存在但解析失败 / 顶层结构不符 → 该书**不列入 `books`**，记入 `unreadable`（`name` = 目录名、`path` = 绝对路径、`reason` = 原始错误消息）；其余工作区照常返回 200。无 `project.json` 的目录仍静默跳过（那不是工作区）。客户端据此在书架给一条可重试的提示，不静默隐藏坏书。
- 兼容旧语义：创作根自身若有 `project.json`（旧部署模式）仍按 `detectProject` 打开，`list` 只列工作区子目录（根自身不是工作区）。

### GET /api/v1/project/config

获取当前项目配置。

```typescript
// Query: (none)

// Res: 200
{
  id: string;
  name: string;
  language: "zh" | "en";
  kind: "novel" | "practice";  // 工作区类型（**恒下发**）：服务端经 shared resolveWorkspaceKind 兜底后输出——
                               //   旧 project.json 缺 kind / 未知值 → "novel"（客户端不二次兜底）
  authorId: string | null;   // **仅练习工作区有值**：预置作家 id（shared AUTHOR_CATALOG 的键）；
                             //   小说工作区 / 存量练习工作区缺 author_id → null（后者不在根首页列出，其练习端点 → 400 VALIDATION_ERROR）
  // 项目规则不在本结构里——唯一事实源 = 项目目录 AGENTS.md（见 GET /api/v1/project/agents）
  schemaVersion: number;     // schema 版本（对应 project.json 的 schema_version）
  currentPosition: string | null;  // 大纲「阅读进度」节点 id（**UI 文案 = 阅读进度；字段名不变**；project.json，伏笔健康指标/双视图依赖）——**仅章**：
                                   //   必须指向存在的非软删 chapter 节点（卷/场景不承载写作进度）
  deductionNodes: string[];  // **推演边界标记**（讨论阶段；章节点 id 数组；**顺序 = 可见章先序**，由写入侧归一）；
                             //   不决定推演起点、不自动进沙盘注入；字段缺失 = []；**读侧原样返回**（磁盘事实保真）——软删/已失效 id 的过滤
                             //   发生在渲染、讨论注入、AI 工具三处（见 ../design/10-data-model.md §15）
  backupFrequencyMinutes: number | null;  // 自动备份频率（分钟；null = 关闭；缺省 10）
  premise: string;           // **故事前提**（2026-12；project.json 的可选键 premise，缺键 / 非字符串 → ""）；
                             //   注入 system prompt 的 preamble 段、排在 logline 之后（见 ../design/20-context.md §4），练习工作区恒 ""
  storyConcept: string;      // **故事构思**（2026-12；project.json 的 story_concept，缺键 / 坏值 → ""）；**不进系统提示**；练习工作区恒 ""
  logline: string;           // **一句话主线**（2026-12；project.json 的 logline，缺键 / 坏值 → ""）；注入 preamble 段、排在最前；练习工作区恒 ""
  createdAt: string;         // ISO datetime
  updatedAt: string;
}
```

### PUT /api/v1/project/config

更新项目配置。

```typescript
// Req
{
  name?: string;
  language?: "zh" | "en";
  // prompt 已移除：strict schema 不接受该字段（传入 → 400 VALIDATION_ERROR）；
  // 项目规则改由 PUT /api/v1/project/agents 写入 AGENTS.md
  current_position?: string | null;  // 更新「阅读进度」（UI 文案）：须指向存在的非软删 **chapter** 节点；null = 清除
                                    // 错误码分两类：不存在/已软删 → 400 OUTLINE_NODE_NOT_FOUND（既有语义，
                                    //   project 路由用 400 而非 404——参数语义错误）；
                                    //   非章（volume/scene）→ 400 VALIDATION_ERROR
  backup_frequency_minutes?: number | null;  // 自动备份频率；null = 关闭；仅接受枚举值 1/5/10/15/30/60（BACKUP_FREQUENCIES），其他（含 0）→ 400 VALIDATION_ERROR——0 仅读侧兼容旧数据，写侧不接受
  deduction_nodes?: string[];  // **推演边界标记**（讨论阶段；**全量替换**）：服务端去重 + 按可见章先序归一后写入；
                               //   每个 id 须**可见**（自身与祖先链均未软删）+ 是 chapter——不存在/已软删/不可见 → 400 OUTLINE_NODE_NOT_FOUND（同 current_position 口径），
                               //   非章 → 400 VALIDATION_ERROR；[] = 清空全部标记；省略 = 不动
  premise?: string;            // **故事前提**（2026-12）：整段替换，空串 = 清空；长度 ≤ shared MAX_PROJECT_PREMISE_CHARS，越界 400
                                //   （只校验不夹逼）；**仅小说工作区**——练习工作区写入（含空串）→ 400 KIND_MISMATCH
                                //   （练习区没有「项目概览页」，也没有要注入的前提）；**值与已存不同**且命中在途对话 → 409（改前缀），值变化后释放运行时
  story_concept?: string;       // **故事构思**（2026-12）：整段替换，空串 = 清空；长度 ≤ shared MAX_PROJECT_STORY_CONCEPT_CHARS，越界 400；
                                //   **不进系统提示**，因此永不触发「在途对话 409」与运行时释放；仅小说工作区可写（同 premise）
  logline?: string;            // **一句话主线**（2026-12）：整段替换，空串 = 清空；长度 ≤ shared MAX_PROJECT_LOGLINE_CHARS，越界 400；
                                //   注入 preamble 段、排在最前——与 premise 同权：**值与已存不同**且在途 → 409，值变化后释放运行时；仅小说工作区可写
}

// Res: 200
{
  updated: true;
}
```

**工作区类型约束（2026-10）**：`current_position` 与 `deduction_nodes` 是**小说工作区**语义——练习工作区（`kind = "practice"`）上写入这两项 → 400 `KIND_MISMATCH`（**`null` / `[]` 也算写入**：两者都是全量替换语义的显式写；读侧不特殊处理：字段仍在响应中，未写入即自然为 `null` / `[]`）；`name` / `language` / `backup_frequency_minutes` 对所有工作区通用。

### GET /api/v1/project/agents

读取当前项目规则文件 AGENTS.md 内容（项目规则**唯一事实源**）。

```typescript
// Query: (none)

// Res: 200
{
  content: string;          // AGENTS.md 文件内容（文件不存在 → 空串）
  exists: boolean;          // 文件是否存在（false 时 content 为空串）
  updatedAt: string | null; // 文件 mtime（ISO 8601；文件不存在 → null）——外部修改检测依据
}
```

**语义**：
- 无当前项目 → 409 `NO_PROJECT_OPEN`（与 `/config` 一致）。
- **文件不存在不报错**：AGENTS.md 是可选文件（新项目/未迁移项目可能没有），返回 `exists: false` + 空串，前端据此展示空编辑区。
- `updatedAt` = 文件系统 mtime（ISO 8601）——**外部修改检测**：用户在文件管理器中直接编辑 AGENTS.md 后 mtime 变化，前端比对上次读取的 `updatedAt`，不一致即提示「文件已被外部修改，请刷新/重新加载」。
- 读取为**每次实时读文件**（不缓存）——外部编辑立即可见。

### PUT /api/v1/project/agents

写入当前项目规则文件 AGENTS.md（设置页直接编辑 AGENTS.md 文件内容）。

```typescript
// Req
{
  content: string;   // AGENTS.md 完整内容（整体替换；空串 = 清空规则文件，保留空文件不删除）
}

// Res: 200
{
  saved: true;
  updatedAt: string;  // 写入后的文件 mtime（ISO 8601）——前端更新本地比对基线
}
```

**语义**：
- 无当前项目 → 409 `NO_PROJECT_OPEN`。
- **整体替换**（非追加）：`content` 为 AGENTS.md 完整内容；空串 = 清空规则（保留空文件，不删除——`exists` 语义稳定）。
- 文件不存在时自动创建；写入走**原子写**（临时文件 + fsync + rename 同款）——防崩溃/断电损坏。
- 写入后返回新 mtime，前端更新本地比对基线（外部修改检测用）。
- 写入失败 → 500 `INTERNAL_ERROR`。

### GET /api/v1/project/prompts

读取当前这本书的内核提示词覆盖状态（调试页「提示词」卡用）。层级与回落语义见 [`../design/20-context.md`](../design/20-context.md) §1.1；文件字段见 [`../db/40-db-files.md`](../db/40-db-files.md)。

```typescript
// Res: 200
{
  enabled: boolean;              // 书的 enabled；文件缺失 / 整份忽略（invalid）→ true
  fileStatus: "ok" | "missing" | "invalid"; // missing = 没有该文件（等同全内置）；invalid = 坏 JSON / 结构不符 / version≠1（已整份忽略）
  error?: string;                // fileStatus = "invalid" 时的可读原因（指路文件路径）
  maxChars: number;              // 单项上限（= shared `MAX_PROMPT_OVERRIDE_CHARS`；客户端计数器与服务端校验同值）
  keys: ("novel" | "practice" | "deduction" | "completion")[]; // = shared `PROMPT_KEYS_BY_KIND[kind]`（本书适用键；顺序即分段控件顺序）
  builtin: { novel: string; practice: string; deduction: string; completion: string }; // 内置原文（客户端拿不到 agent 包，只能服务端下发）
  prompts: { novel?: string; practice?: string; deduction?: string; completion?: string }; // 仅覆盖项；缺键 = 用内置；越界键已忽略
  legacy?: { prompts: { ... } }; // 已退役的本机旧配置里**本书适用**的键；无可用内容时省略（只读、不生效，仅供一次性导入）
}
```

**语义**：
- 无当前项目 → 409 `NO_PROJECT_OPEN`（与 `/config` 一致）——提示词属于书，没书就没有可编辑对象。
- 无该文件不报错：是可选文件，返回 `fileStatus: "missing"` + 空 `prompts`（等同全内置）。
- 读取为**每次实时读文件**（不缓存）；**坏文件不影响开书**——整份忽略并在卡片顶部报警，实际生效的仍是内置文本。
- `legacy` 只服务一次性导入：文本来自 `~/.ai-editor/prompts.json`（不再参与装配），导入 = 客户端把它填进编辑草稿，落盘仍走 `PUT`。

### PUT /api/v1/project/prompts

整份写入本书的覆盖文件（**不是合并**：请求里没有的键 = 恢复默认）。写后**立即释放当前项目运行时**，下一轮对话按新提示词装配（历史会话不迁移，pi 以 `sections` 补丁生效）。

```typescript
// Req
{
  enabled: boolean;
  prompts: { novel?: string; practice?: string; deduction?: string; completion?: string };
}

// Res: 200 —— 与 GET 同形（回显落盘后的实际状态）
// 写侧归一（不报错）：trim 后为空 / 与内置逐字相同 → 不写该键（视为恢复默认）；**归一后一份覆盖也不剩 → 删掉该文件**（回 `fileStatus: "missing"`——空文件会白白进包、点亮 dirty）
// 请求 strict：未知键 → 400；**越界键 → 400**（键不在本书适用集 `PROMPT_KEYS_BY_KIND[kind]` 内——避免「存了永远不生效」的死键）
// 超限：任一项超过 maxChars → 400 VALIDATION_ERROR（不落盘）
// fileStatus = "invalid" 时保存 = 整份覆写（即修复路径）；响应里 fileStatus 回 "ok"
// 当前项目有在途对话 → 409 CHAT_BUSY（释放运行时会中止在途流，同 PUT /settings/pi/dir）
// 写入与读取共用 `src/prompts-config.ts`（路径 / 解析 / 上限 / 原子写的唯一实现点；读取路径可注入，单测不碰真实工作区）
```

### GET /api/v1/project/export

导出当前项目完整数据为 zip 备份包（产品承诺「数据主权归用户」的载体，见 `../design/00-master-design.md`）。

> **响应为二进制 zip（`application/zip`），不走 `{success, data}` 包裹**——「通用约定」成功响应的显式例外（契约见 `@whispering233/ai-editor-shared` 的 `PROJECT_EXPORT_FILE_NAMES` 常量注释）。

```typescript
// Query: (none)

// Res: 200 —— application/zip 二进制
//  Headers:
//   Content-Type: application/zip
//   Content-Disposition: attachment; filename="book.zip"; filename*=UTF-8''<书名>.zip  // RFC 5987（中文书名 percent-encoded）
//  Body: zip 内文件（条目名 = 数据文件原名/相对路径，import 侧按此固定名校验）
//   project.json
//   outline.json
//   data.db        // 导出前服务端 wal_checkpoint(TRUNCATE)——主文件为完整快照，无需附带 -wal/-shm
//                  // **含正文与参考资料**（document_records）与全部结构化数据
//   AGENTS.md      // 项目规则（**可选**：文件存在才在包内；不存在则无此条目）
//   prompts.json   // 书级内核提示词覆盖（**可选**：同上）
// （2026-09：不再有 references/** 条目——参考资料正文已进 data.db；**也不再含 `sessions/**`**
//   ——会话是纯本地目录，不进任何 zip。包内条目数 = 3–5：两个可选项目文件都在时为 5）
```

> **`Content-Disposition` 统一出口（2026-12 起）**：新增 / 触碰的下载端点一律经 shared `attachmentDisposition(fileName, asciiFallback)` 生成（2026-12 新增该函数，存量五处手拼随之收敛；RFC 5987 的 `filename*` 必须额外转义 `'` `(` `)` `*`——`encodeURIComponent` 不转义它们，而书名里合法会出现）。**不得**在各路由手拼头；客户端解析器只是宽容，不代表头合法。

**语义**：
- 导出**当前打开项目**（无项目 → 409 `NO_PROJECT_OPEN`，与 `/config` 一致）。
- zip 天然不含 DeepSeek key（key 存 pi 配置目录的 `auth.json`，不入项目文件；目录口径见 `../design/config.md`）。
- 三文件缺失任一 → 500 `INTERNAL_ERROR`（打开的项目三文件必然齐全，缺失即损坏，不导出半成品包）。
- 包内条目 = 三文件 + **可选**项目文件（`AGENTS.md` 项目规则 / `prompts.json` 书级提示词，均存在才含；旧包无这些条目照常可导入）。
- **`sessions/` 目录不在包内**（2026-09）：会话是纯本地目录，不进导出 zip（也不进备份/云端）——导出包只剩三文件（+ 可选项目文件）；正文与参考资料随 `data.db` 走，无额外目录。

### GET /api/v1/project/export-novel

导出当前项目**正文**为 markdown 小说文档包（卷/章目录树；用户侧入口与 `/project/export` 并列，见 [`../ui/DESIGN.md`](../ui/DESIGN.md) §书架主页 `export-book-dialog`）。

> **同 `/project/export`：响应为二进制 zip（`application/zip`），不走 `{success, data}` 包裹**；`Content-Disposition: attachment; filename="book.zip"; filename*=UTF-8''<书名>-小说文档.zip`（RFC 5987）。

```typescript
// Query
from_chapter_id?: string;  // 章区间起点（含）：须是**可见章**；省略 = 从首章起
 to_chapter_id?: string;    // 章区间终点（含）：须是**可见章**且不早于起点；省略 = 到末章止；两者都不传 = 全书

// Res: 200 —— application/zip 二进制
//  Body: zip 内条目（目录由条目名隐含；`/` 结尾 = 目录条目）
//   <书名>/第N卷 <卷名>/第M章 <章名>.md
//   <书名>/第N卷 <卷名>/                     // 仅无可见章的卷才显式产出空目录条目
//   注：N = 卷序、M = **全书连续**的章序；每一段都经文件名 sanitize 后才拼接（无 `..`/分隔符逃逸）
//
// 章文件内容：
//   # 第M章 章名
//   <空行>
//   <该章正文投影 document_records.content_text>
```

**命名与编号口径**（展示口径，与大纲页徽标同源）：

- 顶层目录 = 当前项目 `name`；卷目录 = `第N卷 {卷名}`；章文件 = `第M章 {章名}.md`；名字为空 → 退化为 `第1卷` / `第1章.md`
- 卷号 = **可见卷先序**（`deleted === true` 的卷及其整棵子树跳过）；章号 = **可见章先序、跨卷连续**（shared `orderVisibleChapters`——唯一编号口径）
- **无可见章的卷**照样占卷号，并产出一条**空目录条目**（`{书名}/第N卷 {卷名}/`）——卷下有章的卷不重复产目录条目（条目名隐含）
- 存量**直挂 root 的章**（旧数据读容忍）不进任何卷目录，直接放书名目录下（章号照常参与连续编号）
- **条目顺序 = 树序阅读序**：直挂 root 的章按其在树中的位置插入（不再固定排到最后）；无可见章的卷目录条目也按其卷在树中的位置产出
- 场景（scene）不产出文件（正文只能挂章）
- 名字段 sanitize = shared `sanitizeDocumentFileName`（控制字符与 `\ / : * ? " < > |` → 空格、折叠空白、去首尾点、截断 100 字符）

**章文件内容**：标题行 = `# 第M章 章名` + 空行 + 投影（`content_text`，派生函数 = shared `blocksToPlainMd`，与 AI 读取 / 字数统计同源）。

- **有损**：颜色 / 对齐 / 块嵌套 / 媒体**以及内联样式（粗体 / 斜体 / 下划线 / 高亮）**在 md 中无表达——投影不看 inline styles（见 [`../design/backlog.md`](../design/backlog.md)「小说文档导出的 md 保真度」）。
- **空章仍产出文件**（从未写正文 / 投影为空 ⇒ 只有标题行）——保证编号连续、结构完整。

**语义**：
- 导出**当前打开项目**（无项目 → 409 `NO_PROJECT_OPEN`，与 `/config` 一致）。
- **仅小说工作区**（`kind = "novel"`）：练习工作区无大纲/正文概念 → 400 `KIND_MISMATCH`（客户端据此在根首页按 kind 隐藏该导出项）。
- **无可见章 → 400 `VALIDATION_ERROR`**（不产出空包）。
- 只读项目数据（`outline.json` 派生编号 + `data.db` 批量取 `content_text` 投影，不读块 JSON），**不做 wal_checkpoint**、不写项目目录任何文件。
- 只含**正文**：参考资料 / 人物 / 设定 / 伏笔 / 时间轴 / 对话历史都不进包（`sessions/` 从不进任何 zip）。
- **产物不可再导入**：`POST /project/import` 只认 `/project/export` 的三文件 + 可选项目文件包。
- 客户端落盘 = 与 `/project/export` 同一条 `<a download>` 管道（默认下载目录；**zip 内才是目录树**，不解压不是磁盘目录树）。

**章区间范围（2026-12，四条正文出口共用 md / TXT / EPUB / DOCX）**：

- 过滤只发生在**导出取数层**（对 `numberVisibleOutline` 的可见章序列按章序切片，唯一实现 = shared 纯函数），四个端点共用同一判据；**项目包（`/project/export`）不接受范围**（它是全量备份，不是出版面）。
- **编号不重编**：范围内章的章号仍是**全书章号**（`第7章` 就是第 7 章），卷号同样是全书卷号——导出的是「这本书的一部分」，不是一本新书。
- **卷的呈现（带范围时，覆盖上面「无可见章的卷」那条规则）**：按全书树分组，**区间内至少命中一章的卷照常输出卷目录 / 卷标题**（哪怕只有部分章落在区间内，否则 `第7章` 会失去卷上下文）；**区间内一章都没命中的卷整体不输出**（连同它原有的空目录条目一起省略）。TXT / DOCX / EPUB 同口径：卷标题照出，DOCX 的 `firstOfVolume` = **区间内该卷的第一章**（仍决定卷首章同页）。
- 范围解析失败（id 不存在 / 已软删 / 不可见 / 不是章 / `to` 早于 `from`）→ 400 `VALIDATION_ERROR`；**范围内无可见章** → 400 `VALIDATION_ERROR`，文案区分「所选范围内没有正文章节」。
- 文件名不因范围而变（仍是 `{书名}-小说文档.zip` / `{书名}.txt` / `{书名}.epub` / `{书名}.docx`）——范围是「取哪几章」，不是新书名。

### GET /api/v1/project/export-novel-txt

导出当前项目**正文**为单个纯文本文件（`.txt`；用户侧入口与 `/project/export-novel` 并列，见 [`../ui/DESIGN.md`](../ui/DESIGN.md) §书架主页 `export-book-dialog`）。
> **同 `/project/export`：响应为原始文本（`text/plain; charset=utf-8`），不走 `{success, data}` 包裹**；`Content-Disposition: attachment; filename="book.txt"; filename*=UTF-8''<书名>.txt`（RFC 5987；网文排版为 `<书名>-网文.txt`）。

```typescript
// Query
layout?: "preserve" | "webnovel"; // 缺省 "preserve"；其他值 → 400 VALIDATION_ERROR
from_chapter_id?: string;        // 章区间（含）；省略 = 从首章起；范围语义见 /export-novel 「章区间范围」
 to_chapter_id?: string;         // 章区间（含）；省略 = 到末章止

// Res: 200 —— text/plain; charset=utf-8
//  Body: 单个 .txt（UTF-8 无 BOM、CRLF、末尾一个换行）
//   第N卷 卷名
//   <空行>
//   第M章 章名
//   <空行>
//   <该章正文投影 document_records.content_text>
//   ...
```

**排版口径**：

- `preserve`（默认）：正文原样（段间保留 `content_text` 的空行），不自动缩进；卷 / 章标题前后各一个空行。
- `webnovel`：普通段落去掉行首空白后加两个全角空格 `　　`，连续段落之间不空行；卷 / 章标题前后各一个空行。
- 非段落块（标题 / 列表 / 引用 / 代码 / 表格 / 图片 / 分隔线）按 `content_text` 原样保留、不缩进，并与前后内容空一行；v1 以「段首标记」判定（`#` / `- ` / `1. ` / `> ` / `|` / 代码围栏 / `![` / `---`），代码围栏内的行不缩进，不做块级精确判定（已知边界见 [`../design/backlog.md`](../design/backlog.md)）。
- 章标题由本端点生成，**不带 `#`**；不要复用 `buildNovelChapterMarkdown` 的 `# ` 前缀。正文里的标题块按非段落块原样保留。
- **不写书名、不写目录**；首行就是第一个卷 / 章标题；文件名承载书名。
- 卷标题 = `第N卷 卷名`、章标题 = `第M章 章名`；名字 `trim` 后为空 → 只留标签（不写「未命名」）；**标题用原始名（不 sanitize；sanitize 只用于文件名）**。
- 顺序 = `numberVisibleOutline.chapters` 的阅读序（`orderVisibleChapters` 先序；含存量直挂 root 的章，根级章按章号插入）；**无可见章的卷不输出卷标题**；软删节点不输出。
- **空章保留标题行**（无正文）；不产出空文件。
- 文件末尾 = 一个换行（CRLF 的最后一行也是 `\r\n`）。
- 整本只读**已保存**的 `content_text`；未保存改动以写作页自动保存为准（单章 TXT 则取编辑器当前内容，见 [`110-api-manuscript.md`](./110-api-manuscript.md) §导入导出）。

**语义**：

- 导出**当前打开项目**（无项目 → 409 `NO_PROJECT_OPEN`，与 `/config` 一致）。
- **仅小说工作区**（`kind = "novel"`）：练习工作区 → 400 `KIND_MISMATCH`（客户端据此在书架弹窗隐藏该选项）。
- **无可见章 → 400 `VALIDATION_ERROR`**（不产空文件）。
- 只读项目数据（`outline.json` 派生编号 + `data.db` 批量取 `content_text` 投影，不读块 JSON），**不做 wal_checkpoint**、不写项目目录任何文件。
- 只含**正文**：参考资料 / 人物 / 设定 / 伏笔 / 时间轴 / 对话历史都不进文件（`sessions/` 从不进任何导出）。
- **产物不可再导入**：`POST /project/import` 只认 `/project/export` 的三文件 + 可选项目文件包。
- 单章 TXT 不走本端点（纯客户端，见 [`110-api-manuscript.md`](./110-api-manuscript.md) §导入导出）。

### GET /api/v1/project/export-novel-epub

导出当前项目**正文**为 **EPUB 3 电子书**（用户侧入口与 `/project/export-novel` 并列，见 [`../ui/DESIGN.md`](../ui/DESIGN.md) §书架主页 `export-book-dialog`；包结构与会话口径见 [`../design/100-epub-export.md`](../design/100-epub-export.md)）。

> **同 `/project/export`：响应为二进制 zip（`application/epub+zip`），不走 `{success, data}` 包裹**；`Content-Disposition: attachment; filename="book.epub"; filename*=UTF-8''<书名>.epub`（RFC 5987）。

```typescript
// Query
from_chapter_id?: string;  // 章区间（含）；省略 = 从首章起；范围语义见 /export-novel 「章区间范围」
 to_chapter_id?: string;    // 章区间（含）；省略 = 到末章止

// Res: 200 —— application/epub+zip
// Body: EPUB 3 包（条目顺序固定）
//   mimetype                                  // application/epub+zip，**stored（level 0）且必须是第一项**
//   META-INF/container.xml                    // full-path = OEBPS/content.opf
//   OEBPS/content.opf                         // dc:title / dc:language / dc:identifier = urn:ai-editor:<projectId>
//                                             // 修改时间 = <meta property="dcterms:modified">（秒级 UTC，值取项目 updated_at）
//                                             // 小说工作区无作者字段 ⇒ 不写 dc:creator
//   OEBPS/nav.xhtml                           // TOC 两级：卷 → 章；直挂 root 的章在顶层；空卷只留卷名
//   OEBPS/styles/book.css
//   OEBPS/text/chapter-001.xhtml …            // 每可见章一个；文件名用全书连续章序（补零口径见设计文档 §3）
//
// 章 XHTML：<h1>第M章 章名</h1> + 每个非空行一个 <p>（content_text 投影，XML 转义）；空章只有标题行。

// Res: 409 NO_PROJECT_OPEN
// Res: 400 KIND_MISMATCH —— 练习工作区（服务端 assertWorkspaceKind）
// Res: 400 VALIDATION_ERROR —— 无可见章（不产空包）
```

**语义**：与 `/project/export-novel` 同——只读（不做 `wal_checkpoint`、不写项目目录任何文件）；仅小说工作区；无可见章 400。**有损**：内联样式 / 颜色 / 对齐 / 媒体在 `content_text` 投影里不存在；无封面、无卷标题页（卷只在 TOC 表达）、无 `toc.ncx`（EPUB 3 nav 即可）。**产物不可再导入**。

### GET /api/v1/project/export-novel-docx

导出当前项目**正文**为 Word（`.docx`）投稿稿（用户侧入口与 `/project/export-novel` 并列，见 [`../ui/DESIGN.md`](../ui/DESIGN.md) §书架主页 `export-book-dialog`；包结构与排版口径见 [`../design/110-docx-export.md`](../design/110-docx-export.md)）。

> **同 `/project/export`：响应为二进制 zip（`application/vnd.openxmlformats-officedocument.wordprocessingml.document`），不走 `{success, data}` 包裹**；`Content-Disposition: attachment; filename="book.docx"; filename*=UTF-8''<书名>.docx`（RFC 5987）。

```typescript
// Query
from_chapter_id?: string;  // 章区间（含）；省略 = 从首章起；范围语义见 /export-novel 「章区间范围」
 to_chapter_id?: string;    // 章区间（含）；省略 = 到末章止

// Res: 200 —— application/vnd.openxmlformats-officedocument.wordprocessingml.document
// Body: OPC 包（条目顺序固定；见设计文档 §2）
//   [Content_Types].xml
//   _rels/.rels
//   docProps/core.xml
//   docProps/app.xml
//   word/document.xml
//   word/styles.xml
//   word/footer1.xml
//   word/_rels/document.xml.rels
//
// 文档：卷标题 Heading 1 / 章标题 Heading 2；每章正文按非空行切段；A4；页脚 PAGE 域。

// Res: 409 NO_PROJECT_OPEN
// Res: 400 KIND_MISMATCH —— 练习工作区（服务端 assertWorkspaceKind）
// Res: 400 VALIDATION_ERROR —— 无可见章（不产空包）
```

**语义**：与 `/project/export-novel` 同——只读（不做 `wal_checkpoint`、不写项目目录任何文件）；仅小说工作区；无可见章 400。**有损**：内联样式 / 颜色 / 对齐 / 媒体在 `content_text` 投影里不存在；不写书名页 / 自动目录 / 页眉；正文按行切段、行首尾空白归一。**产物不可再导入**。

### POST /api/v1/project/import

导入备份 zip（校验 + 原子搬入；分流：**id 匹配书架已有项目 → 覆盖恢复，不匹配 → 导入为新书**）。

```typescript
// Req: multipart/form-data
//   file: zip 备份包（必填；大小上限 = 服务端常量 `MAX_IMPORT_SIZE`，超限 400 VALIDATION_ERROR）
//   name: 书名（**可选**）。留空/不传 → 用备份内 project.json 的 name（备份是权威；
//         备份文件名是 `<时间戳>-<自动|手动>-<设备>[-<标签>][-人物N-设定N-章N]`（后三段仅小说工作区），
//         拿它当书名会把元信息写进目录名）。显式传入时严格校验：禁路径分隔符 / \、
//         纯点 . / ..、控制字符——同 client 新建项目规则（非法 → 400）
//         目标目录为服务端决定的 创作根/<kind 目录>/<name>/（客户端不可指定路径，防越权）；
//         **新建导入**时 kind 取自**包内 project.json**（备份是权威）——练习工作区的备份导回 `practice/`
//         （覆盖恢复不改落目录，`kind` 归一为目录侧——见下方「分流逻辑」）
//   注：备份内书名若为空串/含非法字符（手工改坏的包）→ 兑底「导入的书籍」（同名自动去重）

// Res: 200
{
  imported: true;
  id: string;     // 项目 project_id（覆盖恢复 = 书架目标项目原 id；导入新书 = 沿用 zip 内 project.json 的 id）
  path: string;   // 工作区目录绝对路径（创作根/<kind 目录>/<name>/ 或去重名）
  name: string;   // 书名（新书目录名；project.json 内部 name 同此）
  mode: "restored" | "new";  // restored = id 匹配覆盖恢复；new = 导入为新书（前端按此提示 toast）
}
```

**分流逻辑（在校验通过后）**：
1. 解压校验完成后读取 zip 内 `project.json` 的 `id` 与 `kind`（缺省 `novel`）；
2. **id 与已有工作区匹配**（遍历各工作区目录的 `project.json` 比对）→ **覆盖恢复**：先做**工作区类型校验**——包内 `kind`（经 shared 兜底：缺失/未知 → `novel`）必须等于**目标工作区**的 `kind`，不等 → **400 `KIND_MISMATCH`**（不写任何文件）；通过后走 restore 同款管道（覆盖前自动快照当前状态 → 原子替换三文件 + 可选项目文件 → 返回 `mode: "restored"`）；覆盖目标按 id 定位目录（不是按 name）；**覆盖时 project.json 内 `name` 与 `kind` 都归一到目标目录**：`name` → 「目录名 = 书名」不变式（id 是身份、name 是展示名，恢复的是数据不是身份）；`kind` → 目标目录所在的工作区目录（**目录是事实**——包内 `kind` 只在「新建导入」时决定落哪个目录，见第 3 条）。两边同一原则：**覆盖恢复只在包内 `kind` 与目录侧相符时发生**（异 kind 的包已在写盘前被 400 `KIND_MISMATCH` 拒掉）⇒ 不会产出新的「目录与 `kind` 不符」工作区；存量错位工作区（手工改坏 `kind` 的旧产物）的自助收敛路径 = 用一份 `kind` 与目录侧相符的包覆盖恢复，或手工把 `kind` 改回目录侧值。改名需求走 `/project/rename`；覆盖目标是当前打开的书 → data.db 重连 + 定时器重启（同 restore 语义），未打开的书无连接无需重连；
3. **id 不匹配** → 导入为新工作区：目标 `<kind 目录>/<name>/` 冲突时**不再 409**——若前端已选择重命名（name 为新名）则无冲突；若保持原样（name 与已有工作区冲突）则**目录自动去重为 `<kind 目录>/<书名> (N)/`**（N 为最小正整数，project.json 内部 name 同步为去重名，维持「目录名 = 书名」不变式）。

**校验顺序**（任一步失败即拒绝，不触发删库重建逻辑）：
1. `content-length` 预检（> `MAX_IMPORT_SIZE` 快速拒绝，防超大请求先缓冲）+ `file.size` 复核
2. 书名校验（防路径逃逸）
3. zip 解压（fflate Unzip 流式 + **解压总字节预算 = `MAX_UNZIP_BUDGET`**——zip 炸弹防御；解析失败/零条目 → 400 `VALIDATION_ERROR`「不是有效的项目备份包」）
4. **条目白名单**：接受 `PROJECT_EXPORT_FILE_NAMES` 三文件名 + 可选 `AGENTS.md` / `prompts.json` + `sessions/` 前缀条目（前缀开头且不含 `..` 路径段才接受；**存量旧包含 `sessions/**`，读取时接受并在搬入时忽略**；未知条目严格拒绝——逐名比对天然防 zip 路径穿越）；**历史包内的 `references/` 条目按未知条目拒绝**（开发阶段无真实用户，不做兼容）
5. 三文件齐全（缺任一 → 400）；可选项目文件（`AGENTS.md` / `prompts.json`）存在则接受，不校验内容
6. `project.json`/`outline.json` 顶层契约（JSON 可解析 + id/name/schema_version；`{id:"root",type:"root",schema_version,children[]}`）
7. `data.db`：**文件大小 > 0 → 打开成功（非 SQLite/空文件 → 400 坏包）→ `user_version` === 当前版本，或 < 当前版本且有迁移路径**（搬入后首次 open 自动前向迁移）

**错误码**：
- 400 `VALIDATION_ERROR`：坏包/缺文件/未知条目/契约不符/书名非法/超大小上限
- **400 `KIND_MISMATCH`：包内工作区类型与目标工作区不符（仅 id 命中的覆盖恢复分支；新建导入不做此校验）**
- 409 `SCHEMA_VERSION_MISMATCH`：data.db `user_version` 与当前程序版本不匹配且**无迁移路径**（`v > 当前` → 「备份来自更高版本程序」，零触碰；`v < 当前` 但有迁移路径 → 放行，搬入后 open 自动前向迁移）；**一律不静默重建**

**原子搬入/覆盖**：校验在 `mkdtemp` 临时目录完成（无论成败清理）；通过后 `mkdir` + 复制三文件（+ 可选项目文件）到 `<kind 目录>/<name>/`（或覆盖目标目录，覆盖前先快照），任一失败清理半成品（不留下残缺书）。导入**不自动打开**（与 create 一致，前端刷新书架）。**覆盖恢复分支与 restore 同口径：只覆盖三文件与可选项目文件，不触碰本机 `sessions/`**（会话是纯本地目录；存量旧包内的 `sessions/**` 条目接受但搬入时忽略）。

---
