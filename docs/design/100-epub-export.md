# EPUB 3 导出（小说工作区）

**职责**：把当前打开的**小说**工作区导出为可分发的 EPUB 3 电子书。只读、无迁移、无新增表；不引入新依赖（`fflate` 已在 server 使用）。端点契约见 `docs/api/15-api-project-export-import.md`「GET /api/v1/project/export-novel-epub」。

## 1. 决策与边界

- **只导出正文**：`content_text` 投影（与 markdown / TXT 同源）；参考资料 / 人物 / 设定 / 伏笔 / 时间轴 / 会话不进包。
- **卷只在目录里表达**：TOC 两级（卷 → 章），spine 只有章；**不插卷标题页**（不造作者没写的页面），空卷保留在 TOC（与 markdown 导出「空卷占号」一致）。
- **不产 `toc.ncx`**：EPUB 3 只要求 nav 文档；现代阅读器（Calibre / Apple Books / 微信读书 / KOReader）都认 nav。
- **不做封面、不写作者**：项目没有封面资产（不带占位图）；`author_id` 按契约**仅练习工作区有值**（`types/project.ts`），本端点只服务小说 ⇒ 恒不写 `dc:creator`（不猜、不写空标签）。
- **有损**：内联样式 / 颜色 / 对齐 / 媒体在纯文本投影里不存在（与 md / txt 同一损失面）；不承诺「EPUB 比 md 保真」。
- **不拆分超长章**：一章一个 XHTML（与 md 一章一文件一致）。
- **不可再导入**：导出产物只用于阅读；导入仍只认 `/project/export` 的三文件包。

## 2. 包结构（条目顺序固定）

| 条目 | 内容 | 压缩 |
| :--- | :--- | :--- |
| `mimetype` | `application/epub+zip`（无换行、无 BOM） | **stored（level 0）、必须是 zip 第一项** |
| `META-INF/container.xml` | `full-path="OEBPS/content.opf"` | deflate |
| `OEBPS/content.opf` | 元数据 / manifest / spine | deflate |
| `OEBPS/nav.xhtml` | 两级 TOC（`epub:type="toc"`） | deflate |
| `OEBPS/styles/book.css` | 极简阅读样式 | deflate |
| `OEBPS/text/chapter-001.xhtml` … | 每可见章一个，编号 = 全书连续章序（补零位数见 §3） | deflate |

- `mimetype` 的 stored + 第一项是 OCF 的硬要求：`zipSync` 的条目属性 `level: 0` 提供压缩方式（**逐条目 tuple**，不得改用全局 `level` 覆盖），顺序由条目对象的插入序保证。
- **插入序的可靠前提**：条目键必须是非整数字符串（现有键全部满足；纯数字键会被 JS 排到最前）。同一路径重复会被静默覆盖——条目组装只遍历一次树，不产出重复路径。
- **不承诺 zip 逐字节一致**：`fflate` 把当前时间写进每条 local / central header；「同状态导出内容一致」只约束 OPF / XHTML / CSS 的文本，不约束 zip 字节。

## 3. 编号 / 命名（复用 shared，不重算）

- 卷号 / 章号 / 卷归属 = `numberVisibleOutline`（与大纲徽标、markdown 导出同一口径）；章序 = `orderVisibleChapters`（跨卷连续、软删过滤）。
- 章文件路径 = `OEBPS/text/chapter-{章序补零}.xhtml`：**不用章名做文件名**——EPUB 内部路径不进用户视野，序号稳定、无 sanitize 歧义。补零位数 = 3（`chapter-001`），超过 3 位自然增长，阅读序由 spine 决定、不受字典序影响。
- 下载文件名 = `{sanitizeDocumentFileName(书名)}.epub`。
- 存量直挂 root 的章（`volumeId === ""`，不是 `null`）照常参与章序，TOC 里挂在顶层（无卷分组）。

## 4. 章节 XHTML

```xml
<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh">
<head><meta charset="utf-8"/><title>第3章 初入宗门</title><link rel="stylesheet" href="../styles/book.css"/></head>
<body><section epub:type="chapter"><h1>第3章 初入宗门</h1><p>…</p><p>…</p></section></body>
</html>
```

- `xml:lang` = 项目 `language`（不硬编码）。
- 标题 = `第M章 章名`（章名 trim；为空 → 只留 `第M章`；标题不走 sanitize——标题不是文件名）。
- 正文 = `content_text` 按行切段：换行先归一（`\r\n` / `\r` → `\n`），**`trim()` 后为空的行丢弃**（与 md / txt 的「空正文」判据同源），其余一行一个 `<p>`；空章只有 `<h1>`。
- **XML 1.0 非法控制字符**（`U+0000–U+0008` / `U+000B` / `U+000C` / `U+000E–U+001F`）无论怎么转义都不能出现：先剔除（或替换为 `U+FFFD`）**再**做实体转义；`content_text` 可能经文本导入带入。
- 实体转义覆盖 `& < > " '`；不解析 HTML、不存在注入面。

## 5. `content.opf`

```xml
<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="zh">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>书名</dc:title>
    <dc:language>zh</dc:language>
    <dc:identifier id="bookid">urn:ai-editor:proj-…</dc:identifier>
    <meta property="dcterms:modified">2026-12-05T09:41:22Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="styles/book.css" media-type="text/css"/>
    <item id="chapter-001" href="text/chapter-001.xhtml" media-type="application/xhtml+xml"/>
    …
  </manifest>
  <spine><itemref idref="chapter-001"/>…</spine>
</package>
```

- EPUB 3 的修改时间是 **`<meta property="dcterms:modified">`**（`dc:modified` 不存在），且有且仅有一次；值**必须秒级 UTC** `CCYY-MM-DDThh:mm:ssZ`——项目 `updated_at` 带毫秒，唯一实现 = shared `epubModifiedStamp()`（截掉毫秒、统一 `Z`）。
- 值来源 = 项目 `updated_at`（**不用** `Date.now()`）：项目配置未变更时重复导出的 OPF 文本一致；章节保存只动 `document_records.updated_at`，不影响该值。
- `dc:identifier` = `urn:ai-editor:<projectId>`（`proj-` + nanoid，URI 合法、稳定唯一）；`dc:title` / `dc:language` / `dc:identifier` 三项必填。
- manifest：`nav` 带 `properties="nav"`；章条目 id 与 spine `idref` 一一对应；`nav` 不进 spine。

## 6. `nav.xhtml`

```xml
<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh">
<head><meta charset="utf-8"/><title>目录</title></head>
<body><nav epub:type="toc" id="toc"><h1>目录</h1><ol>…</ol></nav></body>
</html>
```

- 卷 = `<li><span>第N卷 卷名</span><ol>…章…</ol></li>`；空卷 = 只有 `<span>`、不带 `<ol>`。
- 直挂 root 的章 = 顶层 `<li><a href="text/chapter-001.xhtml">第M章 章名</a></li>`。
- 顺序 = 大纲树序阅读序（卷按树位置、卷内章按章号）。卷名 / 章名按 §4 同一 trim 规则拼标签。
- `<ol>` 不得为空：无可见章已在端点层 400，不会产出空目录。

## 7. 实现边界与改动点

- 条目组装**唯一实现** = `packages/shared/src/utils/epub-export.ts`（纯函数，返回 `{path, content, store?}`，**不 import fflate**——shared 进客户端包，zip 只在 server；同 barrel 登记）。
- 路由 = `GET /api/v1/project/export-novel-epub`（`routes/project.ts`），流程与 `export-novel` 同构：`requireCurrentProject` → `assertWorkspaceKind(novel)` → 读 outline → 无可见章 400 → `getDocumentTexts` → `buildEpubEntries` → `zipSync`（`mimetype` 条目 `[bytes, {level: 0}]`）。
- 客户端改动点：`lib/api.ts` 新 `exportNovelEpubZip()`（`fetchDownload`，`ARCHIVE_CONTENT_TYPE` 已能匹配 `application/epub+zip`）；`export-book-dialog.tsx` 的 `ExportBookKind` 加 `"epub"` + `EXPORT_BOOK_OPTIONS` 第 4 项 + `exportBookToast` 分支；`Dashboard` 的导出三分支加第 4 支；`exportBookOptions` 只需按 kind 放行（现有 `workspaceKind === "novel" || kind === "project"` 单表达式自动覆盖）。
- 关联守卫测试：`components/shelf/export-book-dialog.test.tsx` 的选项与 toast 断言、`pages/page-wiring-guards.test.ts` 的当前书条导出入口与五分支分派断言。
- **失败面**：无项目 409 `NO_PROJECT_OPEN` / 练习工作区 400 `KIND_MISMATCH` / 无可见章 400 `VALIDATION_ERROR`；其余异常 500。

## 8. 测试

- shared：`epubModifiedStamp` 秒级 + 正则 `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$`；XML 转义 + 非法控制字符剔除；`\r\n` / `\r` 归一；全空白行不产 `<p>`；空章、空卷、直挂章；manifest/spine 对齐；TOC 嵌套；`mimetype` 条目 `store: true` 且排第一；不写 `dc:creator`。
- server：解压后条目集与顺序、`mimetype` 内容与 **stored**（local header 压缩方法 = 0）、章序连续、409 / 400、只读（导出前后项目文件不变）。
- 客户端：选项按 kind 收窄（novel 四项 / practice 一项）+ caption + toast；`exportBookOptions`、`exportBookToast`、Dashboard 分派由 `export-book-dialog.test.tsx` / `page-wiring-guards.test.ts` 覆盖。
- 浏览器：小说书导出框出现 4 项；选 EPUB 点导出触发 `GET /project/export-novel-epub` 且响应 `application/epub+zip`（页面内 `fetch` + 魔数 `PK` 校验，不落盘）。
