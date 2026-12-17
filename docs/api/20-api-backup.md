# 备份管理

> 自动/手动备份、重命名、恢复、书名重命名。公共约定/命名/响应结构见 [api-public.md](./api-public.md)，错误码见 [error-code.md](./error-code.md)；
> 请求 schema 单一来源：`@whispering233/ai-editor-shared` `types/api.ts`；**备份条目响应形状**单源 = 同包 `types/backup.ts` 的 `BackupEntry`（本地列表 / 改名返回 / 云端列表与推送返回共用同一形状），投影唯一实现 = `utils/backup.ts` 的 `toBackupEntry`；接口索引见 [00-api-index.md](./00-api-index.md)。

> 自动备份由服务端定时器驱动（服务运行期间生效，频率 = project.json `backup_frequency_minutes`，缺省 10 分钟）。备份文件存项目目录内 `.backups/`，命名格式**按工作区 `kind` 分两种形态（写入 = 解析）**：
>
> ```
> 小说：  <YYYYMMDD-HHmmssSSS>-<自动|手动>-<设备>[-<标签>]-人物N-设定N-章N.zip
> 练习区：<YYYYMMDD-HHmmssSSS>-<自动|手动>-<设备>[-<标签>].zip
>
> 20260813-101530123-自动-苹果本-人物32-设定58-章120.zip
> 20260813-181200400-手动-苹果本-定稿-人物32-设定58-章120.zip
> 20260813-181200400-手动-苹果本-定稿.zip（末行是练习区形态：无统计段）
> ```
>
> 毫秒时间戳（本地时区；字典序 = 时间序）＋ **类型段**（`自动` = 定时器 / 覆盖前快照，`手动` = 立即备份）＋ **设备段**（必填：来源机器，缺省 = 简化 hostname，设置页可改名；禁 `-`）＋可选**用户标签**（1-30 字符）。**小说工作区**在标签后写**尾部固定三段统计**（人物/设定/章；固定尾部使解析可从尾部倒切，标签里出现类似字样也不歧义）；**练习工作区没有人物/设定/章，不写统计段**——设备段禁 `-`，故设备之后到 `.zip` 为止整段即标签。解析器先匹配小说形态、再匹配练习区形态，两种都参与列表 / 恢复 / 保留策略；存量练习区旧名里的 `-人物0-设定0-章0` 仍可解析（**不迁移、不重命名**），但 UI 按工作区类型不展示该段。早期三类旧命名（秒级 `<YYYYMMDD-HHmmss>.zip`、带名称无类型段 `<YYYYMMDD-HHmmssSSS>-<名称>.zip`、单字母 `-m`/`-a` 段）**不再解析**——文件留在磁盘但不出现在列表、不可恢复、不参与保留策略。**升级兜底**：打开项目时若 `.backups/` 有文件但无一可解析 → 立即生成一份新格式备份（不重命名旧份：旧份无设备/统计信息，硬补会谎报）。格式与导出 zip 完全一致（三文件 + wal_checkpoint；**不含 `sessions/**`**——会话是纯本地目录，不进任何 zip；**正文与参考资料已随 `data.db` 进包，不再有 `references/` 目录条目**），**每项目保留最近 `MAX_BACKUPS_PER_PROJECT` 份**（超出删除最旧，含覆盖前自动快照）。全部端点要求当前项目已打开（无项目 → 409 `NO_PROJECT_OPEN`，与 `/config` 一致）。
>
> **设备与统计**：设备名规则 = trim 后 1-16 字符，**禁 `-`**（文件名段分隔符）与路径分隔符/保留字符（`\ / : * ? " < > |`）/控制字符/纯点，非法 → 400 `VALIDATION_ERROR`；生效值 = **云端配置的 `webdav.device` 优先**（见 [100-api-cloud.md](./100-api-cloud.md)），未配置或配置非法 → 简化 hostname（去域名后缀、滤非法字符、**剥首尾空白与 `_`**、截 16 字符，恒合法）。**设备名与备份标签都不得等于 WebDAV 应用密码**（两者都会进文件名并上传云盘，见 [`../design/40-cloud-sync.md`](../design/40-cloud-sync.md) §7；相等 → 400，存量坏设备名按未配置处理）。统计三项 = 备份时点该项目的**未软删**存量（人物数 / 设定数 / `outline.json` 中未软删 `chapter` 数，**不含回收站**），由服务端在生成 zip 时顺便统计并写进文件名——**仅小说工作区**；练习区不统计、不写该段（存量旧名可能仍带 `0-0-0`，UI 不展示）。**UI 不自行解析文件名**（格式知识只活在 shared 纯函数里）。
>
> **与云端存档的关系**：云端存档推送的就是这里的一份备份文件（**逐字节拷贝、文件名原样**）；**删书**（本地 + 可选云端目录）走 `POST /project/delete`，具体见 [10-api-project.md](./10-api-project.md) 与 [100-api-cloud.md](./100-api-cloud.md)。
>
> **变更检测**：自动备份「有变更才备份」判定 = 三文件 + `data.db-wal` + 项目规则（`AGENTS.md`，存在才计）的 mtime；`data.db`/`-wal` 带 1s 容差，`project.json` / `outline.json` / `AGENTS.md` 严格比较。**`sessions/` 不参与**（会话不进备份，纯聊天不应触发备份或云端推送）。**正文/参考资料的编辑与删除不需要额外探测**——它们写在 `data.db`（WAL 追加）里，`-wal` 变更判定已覆盖。

### GET /api/v1/project/backups

当前项目的自动备份列表。

```typescript
// Query: (none)

// Res: 200
{
  backups: Array<{
    fileName: string;   // 备份文件名（两种形态之一：小说含尾部统计段，练习区到标签为止；restore 用此引用）
    size: number;       // 字节数
    createdAt: string;  // 备份时间（ISO 8601，由文件名时间戳解析）
    kind: "auto" | "manual";  // 备份类型标签（必填；由文件名解析——
                              //   自动/手动 段）
    name?: string;      // 用户标签（由文件名解析——自动备份/快照无此字段）
    device: string;     // 来源设备（必填：两种形态恒有此段）
    stats?: {          // 尾部三段统计（仅小说工作区；练习区无此字段）
      characters: number;  // 人物数（未软删）
      settings: number;    // 设定数（未软删）
      chapters: number;    // 章数（outline.json 未软删 chapter）
    };
  }>;
}
```

**语义**：按时间倒序（最新在前）；`.backups/` 不存在返回空数组（不报错）。

### POST /api/v1/project/backup

立即备份当前项目（手动触发；入口 = 设置页「立即备份」按钮与左栏底部「立即备份」；`Ctrl/Cmd + S` **不**调用本端点——快捷键只保存，见 [`../ui/DESIGN-pages.md`](../ui/DESIGN-pages.md) §设置页「快捷键」区）。**kind 恒为 manual**。

```typescript
// Req（请求体可选；缺省 = 纯时间戳文件名）
{
  name?: string;  // 手动备份自定义名称：trim 后 1-30 字符（MAX_BACKUP_NAME_LENGTH）；
                  // 禁路径分隔符/保留字符（: * ? " < > |）/控制字符/纯点（. ..）；
                  // 自动剥离尾部 .zip；非法 → 400 VALIDATION_ERROR
                  // **不得等于已保存的 WebDAV 应用密码** → 400 VALIDATION_ERROR（标签会进文件名并上传云盘）
}

// Res: 200
{
  backup: {
    fileName: string;   // 小说 <时间戳>-手动-<设备>[-<标签>]-人物N-设定N-章N.zip；
                        // 练习区到标签为止（无统计段）
    size: number;
    createdAt: string;
    kind: "manual";     // 备份类型标签
    name?: string;      // 带标签时返回规范化后的标签
    device: string;     // 来源设备（新格式必填；= 云端配置的设备名，未配置则 hostname 派生：去域名后缀、
                       //   滤非法字符、剥首尾空白与 `_`、截 16 字符——配置入口见 100-api-cloud.md）
    stats?: { characters: number; settings: number; chapters: number };  // 仅小说：生成时点的未软删存量；练习区无此字段
  };
}
```

**语义**：与自动备份同款管道（三文件 + 可选项目文件 `AGENTS.md` / `prompts.json` + wal_checkpoint → `.backups/<时间戳>-手动…>.zip` → 触发保留策略清理）；统计三项在生成 zip 时顺便算出并写进文件名（仅小说工作区；练习区不写该段）。文件写入失败 → 500 `INTERNAL_ERROR`。**启用云存档且开自动推送时**：手动备份成功后自动推送这一份（见 [100-api-cloud.md](./100-api-cloud.md)）。

### POST /api/v1/project/backup/rename

重命名备份（设置页备份列表行内编辑）。**只改名称段，时间戳与 kind 保持**——重命名不改变备份来源标签。

```typescript
// Req
{
  fileName: string;  // 备份文件名（须匹配 .backups/ 内命名格式，防路径穿越；不存在 → 404 VALIDATION_ERROR「备份不存在」）
  name?: string;     // 新标签（规则同手动备份：trim 后 1-30 字符/禁路径分隔符与保留字符/禁纯点/自动剥 .zip；
                     //   非法或**等于已保存的 WebDAV 应用密码** → 400 VALIDATION_ERROR）。空串或缺省 = 清除标签段
}

// Res: 200
{
  backup: {
    fileName: string;   // 新文件名（时间戳/类型/设备不变，只动标签段；小说沿用原统计段，练习区去掉存量旧名的统计段）
    size: number;
    createdAt: string;
    kind: "auto" | "manual";
    name?: string;      // 新标签（清除后无此字段）
    device: string;     // 来源设备（必填：重命名只改标签段，设备沿用原份）
    stats?: { characters: number; settings: number; chapters: number };  // 仅小说：尾部三段统计（沿用原份）
  };
}
```

**重命名只改标签段**（时间戳 / 类型 / 设备保持原值——它们描述该备份的来源，不能拿当前状态凑）。小说沿用原统计段（它描述该备份的内容）；练习区重命名会把存量旧名的统计段去掉，收敛到无统计段形态。

> 实现：目标名冲突检查在 `renameSync` 之前（POSIX rename 目标存在时会静默替换）；改名后统一 `stat` 取 `size`（改名瞬间被删等竞态 → 404「备份不存在」）。

**语义**：同目录 renameSync 原子改名；新标签与原有相同（幂等）→ 直接返回当前条目不报错；**改名前检查目标文件名是否已存在**——已存在 → 409 `BACKUP_TARGET_EXISTS`（防 rename 静默覆盖丢失备份）；改名不触碰 zip 内容（标签只进文件名）。**注意**：为**已推送到云端的同一份**改名不会自动重命名云端文件——下次推送把改好名的那一份推上去，云端旧那份由保留策略老化（带标签的份永不清理，包括已被改名的历史份）。

**错误码**：400 `VALIDATION_ERROR`（文件名格式非法/新名称非法/新名称等于应用密码）、404 `VALIDATION_ERROR`（备份不存在）、409 `BACKUP_TARGET_EXISTS`（目标文件名已存在）。

### POST /api/v1/project/backup/restore

从备份列表恢复当前项目（覆盖恢复）。

```typescript
// Req
{
  fileName: string;  // 备份文件名（须匹配 .backups/ 内时间戳格式，防路径穿越；不存在 → 404 VALIDATION_ERROR「备份不存在」）
}

// Res: 200
{
  restored: true;
  snapshot: {
    fileName: string;  // 覆盖前自动生成的当前状态快照文件名（后悔药，已计入保留策略）
    createdAt: string;
  };
}
```

**恢复流程**：
0. **在途对话 → 409 `CHAT_BUSY`**（覆盖会释放当前项目运行时、中止在途流；先拦一次，不让一轮回复被静默掐断）
1. fileName 白名单校验（仅允许 `.backups/` 下的**两种命名形态**——小说含尾部统计段、练习区到标签为止；时间戳部分 ^$ 锚定纯数字 + 名称部分拒绝路径分隔符，防 `..` 穿越）
2. **覆盖前自动快照**：将当前三文件 + 可选项目文件（若有）打包为快照存入 `.backups/`（复用备份管道）
3. 备份包校验（同 import 校验顺序 3-7：zip 解析/白名单（三文件 + 可选 `AGENTS.md` / `prompts.json`）/三文件齐全/顶层契约/data.db user_version 三态分流——绝不静默重建）
4. **工作区类型校验**：包内 `kind`（经 shared 兜底：**缺失/未知 → `novel`**）必须等于**当前工作区**的 `kind`（`project.config.kind`，与端点/`requireKind` 同一来源）；不等 → **400 `KIND_MISMATCH`**（文案：「备份包的工作区类型（X）与当前工作区（Y）不符」，X/Y = shared `WORKSPACE_KIND_LABELS` 的中文名，**不是** `novel` / `practice`），**不动项目文件（三文件与可选项目文件）**。口径与理由：旧包（`kind` 引入前的版本只存在小说工作区）⇒ 缺字段即小说包；异类型包的数据形状在本工作区**没有消费面**（整库替换后数据不可见），而「静默成功」比「明确报错」更糟。
5. **原子替换**：临时目录解压校验通过后，三文件 + 可选项目文件覆盖写入项目目录（原子写；**包内无 `AGENTS.md` / `prompts.json` → 删本机对应文件**，严格镜像）；**project.json 内 `name` 与 `kind` 都归一为目标工作区**（`name` = 当前目录名；`kind` = 当前工作区的值——即使恢复的是一份**旧包**，盘上也会被**补上** `kind: "novel"`）；`id` 保留当前项目 id
6. **会话目录不触碰**：`sessions/` 是纯本地目录（不进任何 zip）——恢复不写、不删、不覆盖它（存量旧包内的 `sessions/**` 条目接受并忽略）
7. 服务端当前项目引用不变（id 保留）；前端刷新 config/outline/会话数据；覆盖的是当前项目 → **释放该项目运行时**（否则复用中的旧提示词 / 旧项目规则会继续生效，见 `../design/20-context.md` §1.1）

**错误码**：400 `VALIDATION_ERROR`（坏包/文件名非法）、**400 `KIND_MISMATCH`（包内工作区类型与当前工作区不符）**、404 `VALIDATION_ERROR`（备份不存在）、409 `SCHEMA_VERSION_MISMATCH`（同上）、409 `CHAT_BUSY`（当前项目有在途对话，流程第 0 步）。

> 实现：恢复后**重启备份定时器**（频率可能随备份里的 `project.json` 变化）；客户端侧因 `config.id` 不变（会话列表订阅不触发）需手动重载会话。包校验在 `mkdtemp` 临时目录完成（finally 清理），解压有总字节预算（zip 炸弹防御）。

> 实现：覆盖管道 = `backup.ts` 的 `overwriteProjectFiles`（restore 与 `POST /project/import` 的覆盖分支持共用）：释放连接 → 原子替换三文件与可选项目文件（保留当前 id，`name` / `kind` 按需归一）→ 重连 + 版本对齐 → 同步内存 config → 重启定时器。**调用方职责** = 覆盖前自动快照 + `validateBackupPackage` 包校验。失败时先把连接接回原库（原库可能未被替换或已替换为校验过的有效库），保证后续请求不因悬挂连接报 500 `connection not open`；**重连也失败时连接悬挂**——由路由层在 catch 里检查 `project.db.open` 并清空 `currentProject` 单例（`backup.ts` 不依赖 middleware / cloud，避免运行时循环依赖）。

> **顺序说明**：类型校验在**覆盖前自动快照之后**（与既有「校验失败也留快照」顺序一致）⇒ 被拒的恢复会在 `.backups/` 留下一份覆盖前快照（只增一份文件，不动项目文件内容）。
> **未来版本**：「未知 `kind` 值」（未来的第三种工作区）由更早的 `data.db` 版本三态先拦（409 `SCHEMA_VERSION_MISMATCH`），不为此再加判断。

**与云端拉取的区别（不可混用语义）**：本端点是「回到那个时间点」= **三文件 + 可选项目文件整体覆盖**（本地残留不混入）；云端 `POST /cloud/pull` 是「把另一台机器的东西拿过来」= 同款覆盖——**两者都只覆盖三文件与可选项目文件，都不碰 `sessions/`**（见 [100-api-cloud.md](./100-api-cloud.md)）。

### POST /api/v1/project/rename

重命名当前书籍（同名并存场景的区分配套）。

```typescript
// Req
{
  name: string;  // 新书名（校验同创建规则：禁路径分隔符/纯点/控制字符）
}

// Res: 200
{
  renamed: true;
  path: string;  // 新工作区目录绝对路径（创作根/<kind 目录>/<新名>/）
  name: string;  // 新书名
}
```

**语义**：
- 校验新名 → 目标目录 `<kind 目录>/<新名>/` 已存在（且不是当前工作区自身目录）→ 409 `PROJECT_ALREADY_EXISTS`；
- **仅支持重命名工作区目录下的工作区**（小说 → `books/`、练习 → `practice/`）：创作根自身是项目（旧单项目部署兼容语义）时 → 400 `VALIDATION_ERROR`（移动创作根会破坏书架结构）；
- **原子移动**：`<kind 目录>/<旧名>/` → `<kind 目录>/<新名>/` + 更新 project.json 内 name（任一失败回滚，不留下半成品）；`.backups/` 随目录移动自然携带；移动前**先释放该项目的 `data.db` 连接**、移动后重新打开（Windows 上 sqlite 句柄会锁住目录，不关库则移动必失败；回滚分支同样把连接接回原目录）；
- 当前打开的书改名：服务端**同步更新内部项目路径引用**（会话/历史按 id 不受影响）；前端刷新书架与 config（`GET /project/config` 的 name 变化）。**启用云存档时额外 `MOVE` 云端书目录**（`<旧名>-<projectId>` → `<新名>-<projectId>`，WebDAV `MOVE` 原子改名、目录内备份随之）；`MOVE` 失败不阻塞本地改名（下一轮同步按 id 回退扫描自动修正缓存）。
- **`lastProject` 跟随改名**：改名成功后把 `<创作根>/.ai-editor/config.json` 的 `lastProject` 指向新目录（与 open 同一口径：当前打开的项目即「上次打开」；写入失败静默，不影响改名结果）。
- 未打开项目时 → 409 `NO_PROJECT_OPEN`。

> 实现：**移动项目目录前必须先 `closeProject`**（Windows 上 sqlite 句柄锁目录 ⇒ `renameSync` 报 EPERM；POSIX 不报，CI 永远绿），移动后统一经 `reopenDatabaseAt` 用 `openProjectDatabase` 同一管道重开（不开第二条打开路径）；回滚分支同样把连接接回原目录。重开失败时连接已悬挂，由 `rethrowGuardingDanglingProject` 清空单例——后续请求 409 `NO_PROJECT_OPEN`，而不是落到 500。

---
