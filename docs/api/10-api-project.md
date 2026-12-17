# 项目管理

> **项目 = 工作区**：创作根下的顶层单位，类型由 `project.json` 的 `kind` 决定（缺省 `novel`；`practice` = 文风仿写练习工作区，目录 `practice/`）。工作区抽象见 [`../design/00-master-design.md`](../design/00-master-design.md)；练习端点见 [120-api-practice.md](./120-api-practice.md)。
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
    // prompt 字段不接受（strict schema 即 400 VALIDATION_ERROR）；
    // 项目规则由 PUT /api/v1/project/agents 写入 AGENTS.md
  };
}

// Res: 200
{
  id: string;            // project_id
  path: string;
  created: true;
}
```

**工作区类型语义**：`kind` 只影响后续能力面（工具集 / 内核提示词 / 路由守卫 / 导航）与**删除时的目录约束**（见 `/project/delete`）；create 仍只校验路径合法性（与既有行为一致），不强制 `path` 落在对应目录下。`kind` 不影响响应体。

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
  // 附加字段（与 shared projectOpenResSchema 一致，均为可选，仅在发生重建 / 迁移时出现）：
  //   rebuilt?: true    —— 删库重建发生（提示客户端「已重建」）
  //   migrated?: true   —— 前向迁移发生（低版本库经 runMigrations 自动升级；与 rebuilt 互斥）
  //   fromVersion?: number —— 重建/迁移前的版本号（备份/快照命名 v{n}）
}
```

**副作用**：open 成功后服务端把目标目录的绝对路径合并写入**创作根** `.ai-editor/config.json` 的 `lastProject`（原子写，保留同文件其他键）——下次启动自动打开这本书（见 `../design/build.md` §启动流程）。写入失败（只读目录等）静默，不影响 open 结果。

**路径校验（create/open 通用）**：
- 路径需规范化（`path.resolve`），拒绝相对路径逃逸与符号链接指向项目目录之外（防越权读写任意目录）。
- open 必须校验目标目录包含 `project.json`，否则拒绝。
- 校验失败返回 `{ code: "INVALID_PROJECT_PATH" }`（400）。

**schema 版本检测（open 时）**：
- 以 data.db 的 `user_version` 为准判定，三分支：
  - **同版本**（`user_version` === 当前）→ 正常打开。
  - **低版本库**（`user_version` < 当前）：
    - **有迁移路径**（`MIGRATIONS` 存在从当前版本到目标版本的连续迁移链，见 `../design/10-data-model.md` §7）→ **前向迁移**（`runMigrations`：整批迁移前自动快照 `data.db.v{n}.{时间戳}.bak` + 每迁移一个事务原子提交）；响应附加 `migrated: true` + `fromVersion`；数据保全完整。
    - **无迁移路径** → **删库重建兜底**（备份 `data.db.v{n}.bak` + `outline.json.v{n}.bak`、重置 outline 空树、清空回收站）；响应附加 `rebuilt: true` + `fromVersion`。
  - **未来版本**（`user_version` > 当前——堵「装新版后回退到低版本程序 → 降级重建清零」的降级数据丢失路径）：**拒绝打开**，返回 409 `PROJECT_VERSION_NEWER`（message 提示「项目 data.db 版本高于当前程序版本，请升级程序后打开」）；**不触发任何重建/备份/写操作**，数据文件原封不动。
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
  books: Array<{      // 字段名 books：内容 = **全部工作区**，按 kind 区分
    id: string;        // project.json 的 id（**项目身份**：当前工作区高亮/打开判定一律按它，不按 name）
    name: string;      // 目录名（书名 / 练习区名）
    path: string;      // 工作区目录绝对路径（创作根/<kind 目录>/<名字>/）
    kind: "novel" | "practice";  // 工作区类型（缺 kind 的既有文件 → 服务端兜底 novel 后输出）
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
- 单项目部署兼容：创作根自身若有 `project.json` 仍按 `detectProject` 打开，`list` 只列工作区子目录（根自身不是工作区）。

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
                               //   既有 project.json 缺 kind / 未知值 → "novel"（客户端不二次兜底）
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
  premise: string;           // **故事前提**（project.json 的可选键 premise，缺键 / 非字符串 → ""）；
                             //   注入 system prompt 的 preamble 段、排在 logline 之后（见 ../design/20-context.md §4），练习工作区恒 ""
  storyConcept: string;      // **故事构思**（project.json 的 story_concept，缺键 / 坏值 → ""）；**不进系统提示**；练习工作区恒 ""
  logline: string;           // **一句话主线**（project.json 的 logline，缺键 / 坏值 → ""）；注入 preamble 段、排在最前；练习工作区恒 ""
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
  // prompt 字段不接受（strict schema 即 400 VALIDATION_ERROR）；
  // 项目规则由 PUT /api/v1/project/agents 写入 AGENTS.md
  current_position?: string | null;  // 更新「阅读进度」（UI 文案）：须指向存在的非软删 **chapter** 节点；null = 清除
                                    // 错误码分两类：不存在/已软删 → 400 OUTLINE_NODE_NOT_FOUND（既有语义，
                                    //   project 路由用 400 而非 404——参数语义错误）；
                                    //   非章（volume/scene）→ 400 VALIDATION_ERROR
  backup_frequency_minutes?: number | null;  // 自动备份频率；null = 关闭；仅接受枚举值 1/5/10/15/30/60（BACKUP_FREQUENCIES），其他（含 0）→ 400 VALIDATION_ERROR——0 仅读侧兼容存量数据，写侧不接受
  deduction_nodes?: string[];  // **推演边界标记**（讨论阶段；**全量替换**）：服务端去重 + 按可见章先序归一后写入；
                               //   每个 id 须**可见**（自身与祖先链均未软删）+ 是 chapter——不存在/已软删/不可见 → 400 OUTLINE_NODE_NOT_FOUND（同 current_position 口径），
                               //   非章 → 400 VALIDATION_ERROR；[] = 清空全部标记；省略 = 不动
  premise?: string;            // **故事前提**：整段替换，空串 = 清空；长度 ≤ shared MAX_PROJECT_PREMISE_CHARS，越界 400
                                //   （只校验不夹逼）；**仅小说工作区**——练习工作区写入（含空串）→ 400 KIND_MISMATCH
                                //   （练习区没有「项目概览页」，也没有要注入的前提）；**值与已存不同**且命中在途对话 → 409（改前缀），值变化后释放运行时
  story_concept?: string;       // **故事构思**：整段替换，空串 = 清空；长度 ≤ shared MAX_PROJECT_STORY_CONCEPT_CHARS，越界 400；
                                //   **不进系统提示**，因此永不触发「在途对话 409」与运行时释放；仅小说工作区可写（同 premise）
  logline?: string;            // **一句话主线**：整段替换，空串 = 清空；长度 ≤ shared MAX_PROJECT_LOGLINE_CHARS，越界 400；
                                //   注入 preamble 段、排在最前——与 premise 同权：**值与已存不同**且在途 → 409，值变化后释放运行时；仅小说工作区可写
}

// Res: 200
{
  updated: true;
}
```

**工作区类型约束**：`current_position`、`deduction_nodes`、`premise`、`story_concept`、`logline` 是**小说工作区**语义——练习工作区（`kind = "practice"`）上写入任一项 → 400 `KIND_MISMATCH`（`current_position` / `deduction_nodes` 的 **`null` / `[]` 也算写入**：两者都是全量替换语义的显式写；读侧不特殊处理：字段仍在响应中，未写入即自然为 `null` / `[]`；三个故事字段任意值含空串同样算写入）；`name` / `language` / `backup_frequency_minutes` 对所有工作区通用。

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
  legacy?: { prompts: { ... } }; // 本机 `~/.ai-editor/prompts.json` 中**本书适用**的键；无可用内容时省略（只读、不生效，仅供一次性导入）
}
```

**语义**：
- 无当前项目 → 409 `NO_PROJECT_OPEN`（与 `/config` 一致）——提示词属于书，没书就没有可编辑对象。
- 无该文件不报错：是可选文件，返回 `fileStatus: "missing"` + 空 `prompts`（等同全内置）。
- 读取为**每次实时读文件**（不缓存）；**坏文件不影响开书**——整份忽略并在卡片顶部报警，实际生效的仍是内置文本。
- `legacy` 只服务一次性导入：文本来自 `~/.ai-editor/prompts.json`（不参与装配），导入 = 客户端把它填进编辑草稿，落盘仍走 `PUT`。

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

> 导出与导入端点（`/project/export*`、`/project/import`）见 [15-api-project-export-import.md](./15-api-project-export-import.md)。
