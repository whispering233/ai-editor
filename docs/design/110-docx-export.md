# Word（.docx）导出（小说工作区）

**职责**：把当前打开的**小说**工作区导出为可交给编辑 / 外包校对 / 排版工具的 `.docx`。只读、无迁移、无新增表；不引入新依赖（`fflate` 已在 server 使用）。端点契约见 [`../api/15-api-project-export-import.md`](../api/15-api-project-export-import.md)「GET /api/v1/project/export-novel-docx」。

## 1. 决策与边界

- **只导出正文**：`content_text` 投影（与 markdown / TXT / EPUB 同源）；参考资料 / 人物 / 设定 / 伏笔 / 时间轴 / 会话不进包。
- **投稿稿式固定排版**：A4、正文宋体小四（12pt）/ Times New Roman、1.5 倍行距、首行缩进 2 字符；卷 / 章标题用 Word 内置 Heading 1 / 2（黑体加粗）；页脚居中页码。
- **不做模板系统 / 可选排版**：导出框只有一个选项，不提供「包含卷标题 / 分页 / 缩进」等勾选。需要模板时再立项（先改本节 + 导出框契约）。
- **不写书名页、不插自动目录、不写页眉**：书名只进 `docProps/core.xml` 的标题元数据；Heading 样式让用户可在 Word 里一键生成目录。
- **卷 / 章结构**：卷标题与卷内第一章同页；后续章前分页；空章只有标题；空卷只有卷标题。卷 / 章标签与 TXT 同源（`第N卷 卷名` / `第M章 章名`，空名只留标签）。
- **有损**：内联样式 / 颜色 / 对齐 / 媒体在纯文本投影里不存在；正文按行切段、行首尾空白归一（首行缩进由样式承担，不再保留字符级缩进）；非段落块（列表 / 引用 / 代码围栏）不特殊排版，按普通段落输出。与 md / TXT / EPUB 同一损失面，不承诺「docx 比 TXT 保真」。
- **不可再导入**：导出产物只用于交付；导入仍只认 `/project/export` 的三文件包。
- **不引 `docx` 包**：手写最小 OOXML（见 §2）。理由：只覆盖标题 / 段落 / 分页 / 页码四类结构；EPUB 已有「shared 纯函数组装条目 → server `fflate` 打包」先例；新依赖要精确 pin + 无锁安装冒烟 + 升级复核，收益不抵。

## 2. 包结构（OPC）

| 条目 | 内容 |
| :--- | :--- |
| `[Content_Types].xml` | Defaults：`rels` / `xml`；Overrides：`/word/document.xml`、`/word/styles.xml`、`/word/footer1.xml`、`/docProps/core.xml`、`/docProps/app.xml`。**第一项**（OPC 不强制顺序，但与 EPUB 的 `mimetype` 同款防御） |
| `_rels/.rels` | `officeDocument` → `word/document.xml`；`core-properties` → `docProps/core.xml`；`extended-properties` → `docProps/app.xml` |
| `docProps/core.xml` | `dc:title` = 书名（trim；空 → 空元素，不编「未命名」）；`dcterms:created` / `dcterms:modified` = 项目 `updated_at`（秒级 UTC；不用 `Date.now()`，同 EPUB 的确定性口径）；不写 `dc:creator`（项目无作者字段） |
| `docProps/app.xml` | `Application` = `AI Editor`（固定串，不写版本，避免第二事实源） |
| `word/document.xml` | 正文（见 §4）；末尾 `sectPr` 引用页脚、A4 页面与页边距 |
| `word/styles.xml` | `docDefaults` + `BodyText` / `Heading1` / `Heading2`（见 §3） |
| `word/footer1.xml` | 居中 `PAGE` 域（见 §5） |
| `word/_rels/document.xml.rels` | `styles.xml` 与 `footer1.xml` 的关系 |

- **ContentType 字面值**：`document` = `application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml`；`styles` = `…wordprocessingml.styles+xml`；`footer` = `…wordprocessingml.footer+xml`；`core` = `application/vnd.openxmlformats-package.core-properties+xml`；`app` = `application/vnd.openxmlformats-officedocument.extended-properties+xml`；`rels` default = `application/vnd.openxmlformats-package.relationships+xml`；`xml` default = `application/xml`。这些是 Word 能否打开的硬契约，不要改成近似值。
- **压缩**：`fflate` `zipSync`，全部 deflate；不要求 `[Content_Types].xml` stored（与 EPUB 的 `mimetype` 不同，OPC 无此硬要求）。**不承诺 zip 逐字节一致**（`fflate` 写本地时间）；`document.xml` / `styles.xml` 的文本在同一状态 + 同一项目 `updated_at` 下一致。
- **条目顺序固定**；键全部为非整数字符串（避免 JS 对象整数键重排，同 EPUB 口径）。
- **不写** `word/theme` / `word/fontTable` / `word/settings`：Word 用默认值；不写图片 / 脚注 / 批注 / 页码以外的域。

## 3. 样式

| 样式 | 属性 |
| :--- | :--- |
| `Normal` | 显式定义（`w:default="1"`），作为其它样式的基准 |
| `docDefaults` | `rFonts`：`ascii` / `hAnsi` = Times New Roman，`eastAsia` = 宋体；`sz` = 24（12pt）；`spacing`：`line=360`、`lineRule=auto`、`before=0`、`after=0`（**不设 `ind`**——避免标题继承首行缩进） |
| `BodyText` | 基于 Normal；`qFormat`；`ind firstLineChars=200`；无额外加粗 / 颜色 |
| `Heading1`（卷） | 黑体；`sz=32`（16pt）；加粗；`spacing before=240 after=160`；`outlineLvl=0`；`ind firstLineChars=0`；`w:name="heading 1"` |
| `Heading2`（章） | 黑体；`sz=28`（14pt）；加粗；`spacing before=0 after=160`；`outlineLvl=1`；`ind firstLineChars=0`；`w:name="heading 2"` |

- **字体回退**：只写 `eastAsia` 字体名，不写 `w:hint`；缺字体时由 Word / WPS 回退，不做字体嵌入（体积与授权都不合适）。
- **首行缩进用 `firstLineChars`**（中文字符宽），不用固定 twips——用户换字号时缩进仍等于 2 字符；WPS 也认。
- **首行缩进只挂 BodyText**：Heading1/2 显式 `firstLineChars=0`，不依赖继承。
- **不加页眉 / 页脚文字**，页脚只有页码。

## 4. 正文

- **块序列：数据形状复用 TXT，遍历源不走 TXT 路由**：`NovelTxtBlock`（`volume` = 卷标签；`chapter` = 章标签 + 正文 + 可选 `firstOfVolume`）由 shared `buildNovelDocxBlocks` 按**大纲树先序**组装（同 EPUB `buildNavXhtml`；`numbering.volumes` 含空卷），**不复用** `/project/export-novel-txt` 的块循环（那个循环跳过无可见章的卷，与本节「空卷只有卷标题」不一致）。卷 / 章编号 = `numberVisibleOutline`，章序 = `orderVisibleChapters`；docx 不重算编号。`firstOfVolume` 由该 shared 函数按卷归属标记（卷内第一章 = `true`；直挂 root 的章不标记）——块序列本身无法区分「卷的第一章」与「空卷后的直挂章」，分页判定依赖它。
- **卷标题**：一个 `Heading1` 段落，文本 = 卷标签（trim 后空名 → 只留 `第N卷`）。每个可见卷都输出（空卷只有标题）。
- **章标题**：一个 `Heading2` 段落，文本 = 章标签（空名 → 只留 `第M章`）；有正文时紧跟正文段落。
- **正文**：按 `\r\n|\r|\n` 切行，`trim()` 后为空的行丢弃，其余一行一个普通段落（`BodyText`）；行首尾空白归一（见 §1）。空章只有标题。
- **分页 = 段落级 pPr，不写进 Heading 样式**（样式级无法逐段豁免）：
  - 文档第一个块不加 `w:pageBreakBefore`（避免 Word 开头多一页）。
  - `Heading1` 段落除首块外加（每卷另起一页）。
  - `Heading2` 段落加，**除非**它是该卷的第一章（与卷标题同页）。直挂 root 的章（存量）没有卷标题，按普通章处理（除文档首块）。
  - 空章仍有标题与分页。
- **标题层级与目录**：Heading1/2 设 `outlineLvl` + `qFormat`，Word「引用 → 目录」可一键生成；不在包内生成 TOC 域。
- **XML 安全**：文本先剔除 XML 1.0 非法控制字符（`U+0000–U+0008` / `U+000B` / `U+000C` / `U+000E–U+001F`），再做 `& < > " '` 实体转义；与 EPUB 共用同一实现（唯一实现点 = shared 的 XML 工具，EPUB 改为引用它）。
- **空书**：无可见章 → 端点 400（不产空包）。

## 5. 页脚页码

- `word/footer1.xml`：一个居中段落，含 `PAGE` 域（`fldChar begin` → `instrText " PAGE "` → `separate` → 占位 `1` → `end`）。
- `document.xml` 的 `sectPr` 通过 `footerReference w:type="default" r:id="…"` 引用；关系在 `word/_rels/document.xml.rels`。
- 页码从 1 开始（不设 `pgNumType start`）；第一页也编号。
- **不做**「第 N 页 / 共 M 页」、页眉书名、奇偶页不同。

## 6. 页面与页边距

- A4：`w:pgSz w:w="11906" w:h="16838"`（twips；210×297mm）。
- 页边距：上下左右 `1440` twips（1 英寸 / 2.54cm）；`header=720`、`footer=720`（页脚不压正文）。
- 不写分节（`sectPr` 只有一个，在文末）。

## 7. 端点与命名

- 端点 = `GET /api/v1/project/export-novel-docx`（契约见 [`../api/15-api-project-export-import.md`](../api/15-api-project-export-import.md)）。
- 只读：不做 `wal_checkpoint`、不写项目目录任何文件；仅小说工作区；无可见章 400。
- 下载文件名 = `{sanitizeDocumentFileName(书名)}.docx`（与 EPUB 同款；空书名 → `未命名.docx`）。
- Content-Type = `application/vnd.openxmlformats-officedocument.wordprocessingml.document`。
- 客户端入口 = 导出框第 5 项；选中即导出，无额外勾选。

## 8. 实现边界

- **shared 纯函数**：`buildNovelDocxBlocks` 组装 `NovelTxtBlock[]` 并标记 `firstOfVolume`；`buildNovelDocxEntries(bookName, blocks, updatedAt)` 返回 `{ path, content }[]`；不 import `fflate`、不 import Node 内置；经 shared 根入口导出。XML 转义 / 控制字符剔除走 shared XML 工具（新建 `utils/xml.ts`；EPUB 与其测试改从新位置 import）。
- **server**：读 outline + `getDocumentTexts` → `buildNovelDocxBlocks` → `buildNovelDocxEntries` → `zipSync` → 响应；不新增表 / 文件 / 缓存。
- **时间戳**：EPUB 的 `epubModifiedStamp` 与 docx 的 `dcterms:created/modified` 共用同一「ISO → 秒级 UTC」实现；若现有函数名带 EPUB 语义，抽成通用函数并保留 EPUB 调用点，不复制格式化逻辑。
- **client**：`lib/api.ts` 的下载管道**不得复用** `ARCHIVE_CONTENT_TYPE`（只匹配 zip / octet-stream）；docx 走独立 MIME 白名单（`application/vnd.openxmlformats-officedocument.wordprocessingml.document`）；`export-book-dialog.tsx` 第 5 项；`Dashboard` 的分派加一支。
- **测试**：
  - shared：条目集与顺序、Content Types / rels、Heading 1/2、段落、分页规则、空章 / 空卷、XML 转义与非法控制字符、页脚 PAGE 域、A4 / 字体 / 行距 / 缩进、无书名页 / TOC。
  - **测试迁移**：EPUB 的 `epub-export.test.ts` 若直接 import `escapeXml`，改到新建的 `utils/xml.js`；不保留重复实现。
  - server：解压条目、Content-Type、409 / 400、只读（前后项目文件不变）。
  - client：小说 5 项 / 练习 1 项、toast、URL 与 Content-Type。
  - 人工：Word / WPS 打开一次，确认字体、分页、页码、Heading 目录；长书（千章）打开不崩。
- **无新增依赖**：`fflate` 已在 server；shared 只产出字符串。

## 9. 明确不做

- 书名页 / 作者页 / 自动目录域 / 页眉 / 分节 / 奇偶页。
- 模板系统、可配置排版、导出选项。
- 图片 / 表格 / 内联样式保真（`content_text` 不承载）。
- 导入 `.docx`、PDF 导出（浏览器打印另议）。
