# 项目导出与导入

> 项目管理端点（创建 / 打开 / 关闭 / 删除 / 列表 / 配置 / 规则 / 提示词）见 [10-api-project.md](./10-api-project.md)。

### GET /api/v1/project/export

导出当前项目完整数据为 zip 备份包（产品承诺「数据主权归用户」的载体，见 `../design/00-master-design.md`）。

> **响应为二进制 zip（`application/zip`），不走 `{success, data}` 包裹**——「通用约定」成功响应的显式例外（条目名契约见 `@whispering233/ai-editor-shared` 的 `PROJECT_EXPORT_FILE_NAMES`）。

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
// （不再有 references/** 条目——参考资料正文已进 data.db；**也不再含 `sessions/**`**
//   ——会话是纯本地目录，不进任何 zip。包内条目数 = 3–5：两个可选项目文件都在时为 5）
```

> **`Content-Disposition` 统一出口**：新增 / 触碰的下载端点一律经 shared `attachmentDisposition(fileName, asciiFallback)` 生成（该函数，存量五处手拼随之收敛；RFC 5987 的 `filename*` 必须额外转义 `'` `(` `)` `*`——`encodeURIComponent` 不转义它们，而书名里合法会出现）。**不得**在各路由手拼头；客户端解析器只是宽容，不代表头合法。

**语义**：
- 导出**当前打开项目**（无项目 → 409 `NO_PROJECT_OPEN`，与 `/config` 一致）。
- zip 天然不含 DeepSeek key（key 存 pi 配置目录的 `auth.json`，不入项目文件；目录口径见 `../design/config.md`）。
- 三文件缺失任一 → 500 `INTERNAL_ERROR`（打开的项目三文件必然齐全，缺失即损坏，不导出半成品包）。
- 包内条目 = 三文件 + **可选**项目文件（`AGENTS.md` 项目规则 / `prompts.json` 书级提示词，均存在才含；旧包无这些条目照常可导入）。
- **`sessions/` 目录不在包内**：会话是纯本地目录，不进导出 zip（也不进备份/云端）——导出包只剩三文件（+ 可选项目文件）；正文与参考资料随 `data.db` 走，无额外目录。

### GET /api/v1/project/export-novel

导出当前项目**正文**为 markdown 小说文档包（卷/章目录树；用户侧入口与 `/project/export` 并列，见 [`../ui/DESIGN-pages.md`](../ui/DESIGN-pages.md) §书架主页 `export-book-dialog`）。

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

- **有损**：颜色 / 对齐 / 块嵌套 / 媒体**以及内联样式（粗体 / 斜体 / 下划线 / 高亮）**在 md 中无表达——投影不看 inline styles。
- **空章仍产出文件**（从未写正文 / 投影为空 ⇒ 只有标题行）——保证编号连续、结构完整。

**语义**：
- 导出**当前打开项目**（无项目 → 409 `NO_PROJECT_OPEN`，与 `/config` 一致）。
- **仅小说工作区**（`kind = "novel"`）：练习工作区无大纲/正文概念 → 400 `KIND_MISMATCH`（客户端据此在根首页按 kind 隐藏该导出项）。
- **无可见章 → 400 `VALIDATION_ERROR`**（不产出空包）。
- 只读项目数据（`outline.json` 派生编号 + `data.db` 批量取 `content_text` 投影，不读块 JSON），**不做 wal_checkpoint**、不写项目目录任何文件。
- 只含**正文**：参考资料 / 人物 / 设定 / 伏笔 / 时间轴 / 对话历史都不进包（`sessions/` 从不进任何 zip）。
- **产物不可再导入**：`POST /project/import` 只认 `/project/export` 的三文件 + 可选项目文件包。
- 客户端落盘 = 与 `/project/export` 同一条 `<a download>` 管道（默认下载目录；**zip 内才是目录树**，不解压不是磁盘目录树）。

**章区间范围（四条正文出口共用 md / TXT / EPUB / DOCX）**：

- 过滤只发生在**导出取数层**（对 `numberVisibleOutline` 的可见章序列按章序切片，唯一实现 = shared 纯函数），四个端点共用同一判据；**项目包（`/project/export`）不接受范围**（它是全量备份，不是出版面）。
- **编号不重编**：范围内章的章号仍是**全书章号**（`第7章` 就是第 7 章），卷号同样是全书卷号——导出的是「这本书的一部分」，不是一本新书。
- **卷的呈现（带范围时，覆盖上面「无可见章的卷」那条规则）**：按全书树分组，**区间内至少命中一章的卷照常输出卷目录 / 卷标题**（哪怕只有部分章落在区间内，否则 `第7章` 会失去卷上下文）；**区间内一章都没命中的卷整体不输出**（连同它原有的空目录条目一起省略）。TXT / DOCX / EPUB 同口径：卷标题照出，DOCX 的 `firstOfVolume` = **区间内该卷的第一章**（仍决定卷首章同页）。
- 范围解析失败（id 不存在 / 已软删 / 不可见 / 不是章 / `to` 早于 `from`）→ 400 `VALIDATION_ERROR`；**范围内无可见章** → 400 `VALIDATION_ERROR`，文案区分「所选范围内没有正文章节」。
- 文件名不因范围而变（仍是 `{书名}-小说文档.zip` / `{书名}.txt` / `{书名}.epub` / `{书名}.docx`）——范围是「取哪几章」，不是新书名。

### GET /api/v1/project/export-novel-txt

导出当前项目**正文**为单个纯文本文件（`.txt`；用户侧入口与 `/project/export-novel` 并列，见 [`../ui/DESIGN-pages.md`](../ui/DESIGN-pages.md) §书架主页 `export-book-dialog`）。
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
- 非段落块（标题 / 列表 / 引用 / 代码 / 表格 / 图片 / 分隔线）按 `content_text` 原样保留、不缩进，并与前后内容空一行；v1 以「段首标记」判定（`#` / `- ` / `1. ` / `> ` / `|` / 代码围栏 / `![` / `---`），代码围栏内的行不缩进，不做块级精确判定。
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

导出当前项目**正文**为 **EPUB 3 电子书**（用户侧入口与 `/project/export-novel` 并列，见 [`../ui/DESIGN-pages.md`](../ui/DESIGN-pages.md) §书架主页 `export-book-dialog`；包结构与会话口径见 [`../design/100-epub-export.md`](../design/100-epub-export.md)）。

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
//   OEBPS/text/chapter-001.xhtml …            // 每可见章一个；文件名用全书连续章序（补零口径见 `docs/design/100-epub-export.md` §3）
//
// 章 XHTML：<h1>第M章 章名</h1> + 每个非空行一个 <p>（content_text 投影，XML 转义）；空章只有标题行。

// Res: 409 NO_PROJECT_OPEN
// Res: 400 KIND_MISMATCH —— 练习工作区（服务端 assertWorkspaceKind）
// Res: 400 VALIDATION_ERROR —— 无可见章（不产空包）
```

**语义**：与 `/project/export-novel` 同——只读（不做 `wal_checkpoint`、不写项目目录任何文件）；仅小说工作区；无可见章 400。**有损**：内联样式 / 颜色 / 对齐 / 媒体在 `content_text` 投影里不存在；无封面、无卷标题页（卷只在 TOC 表达）、无 `toc.ncx`（EPUB 3 nav 即可）。**产物不可再导入**。

### GET /api/v1/project/export-novel-docx

导出当前项目**正文**为 Word（`.docx`）投稿稿（用户侧入口与 `/project/export-novel` 并列，见 [`../ui/DESIGN-pages.md`](../ui/DESIGN-pages.md) §书架主页 `export-book-dialog`；包结构与排版口径见 [`../design/110-docx-export.md`](../design/110-docx-export.md)）。

> **同 `/project/export`：响应为二进制 zip（`application/vnd.openxmlformats-officedocument.wordprocessingml.document`），不走 `{success, data}` 包裹**；`Content-Disposition: attachment; filename="book.docx"; filename*=UTF-8''<书名>.docx`（RFC 5987）。

```typescript
// Query
from_chapter_id?: string;  // 章区间（含）；省略 = 从首章起；范围语义见 /export-novel 「章区间范围」
 to_chapter_id?: string;    // 章区间（含）；省略 = 到末章止

// Res: 200 —— application/vnd.openxmlformats-officedocument.wordprocessingml.document
// Body: OPC 包（条目顺序固定；见 `docs/design/110-docx-export.md` §2）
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
- 409 `CHAT_BUSY`：覆盖恢复目标是当前打开项目且存在在途对话（仅 id 命中的覆盖恢复分支；新建导入不触发）
- 409 `SCHEMA_VERSION_MISMATCH`：data.db `user_version` 与当前程序版本不匹配且**无迁移路径**（`v > 当前` → 「备份来自更高版本程序」，零触碰；`v < 当前` 但有迁移路径 → 放行，搬入后 open 自动前向迁移）；**一律不静默重建**

**原子搬入/覆盖**：校验在 `mkdtemp` 临时目录完成（无论成败清理）；通过后 `mkdir` + 复制三文件（+ 可选项目文件）到 `<kind 目录>/<name>/`（或覆盖目标目录，覆盖前先快照），任一失败清理半成品（不留下残缺书）。导入**不自动打开**（与 create 一致，前端刷新书架）。**覆盖恢复分支与 restore 同口径：只覆盖三文件与可选项目文件，不触碰本机 `sessions/`**（会话是纯本地目录；存量旧包内的 `sessions/**` 条目接受但搬入时忽略）。

---
