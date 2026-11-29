# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡，完成后清卡（历史见 `CHANGELOG.md`）；未排期项进 `backlog.md`；执行纪律见 `AGENTS.md`「协作流程」。

## 当前

小说分析（纯本地文本统计）：设计 `docs/design/80-text-analysis.md`、端点 `docs/api/150-api-analysis.md`、页面 `docs/ui/DESIGN.md` `text-analysis-page`、调研 `docs/research/10-novel-analysis.md`。五张卡**串行**执行（后一张依赖前一张的产物），一卡一 commit。

**硬完成判据（五张卡共同）**：`git log` 含本卡的新 commit + `git status` 干净；下列验证命令全绿；不允许"跑一半就报 PASS"。改 shared / db 的 `src` 后先 `pnpm -r build` 再 typecheck 与下游测试。

1. **`analysis-core`** — 服务端统计内核（无 HTTP）
   - 文件：`packages/server/src/analysis/{constants,stopwords,dictionary,tokenize,aggregate}.ts`（+ 同名 `.test.ts`）；`packages/db` 增加「按 `owner_kind` 全量取 `content_text`」查询（现有 `getDocumentTexts` 收 id 数组的 `inArray`，千级 id 不可用）。
   - **章集合与交集（唯一口径）**：`readOutlineFile` 先序遍历出**未软删章**的 id 集合；DB 侧取全量 `owner_kind='chapter'` 行后与该集合**取交**（`document_records` 无 `deleted_at`，已软删章的行仍在表里）；`summary.chapters` / `summary.chars` 只按交集算。
   - 分词与覆盖：`Intl.Segmenter("zh-CN")` + 实体词典最长匹配（`entities` 中 `character` / `setting` / `location` 且 **`deleted_at IS NULL`** 的 `name` + `character.data.alias`；长度 ≥ 2；去重；最长优先；正则元字符转义）。
   - 清洗：按设计文档 §3.3 的 L1 → L2 → **L2.5 保留词白名单** → L3 → L4 → L5 → L6 → L7 顺序实现（白名单必须早于 L6，否则 `地牢 / 得手 / 着火 / 过道` 会被首尾功能字规则误杀）。
   - 停用词数据：`stopwords.ts` 内**以常量数组嵌入**（不做运行时读文件、不进 `docs/`）；百度表取自 `https://cdn.jsdelivr.net/gh/goto456/stopwords@master/baidu_stopwords.txt`（抓取日期 2026-11-29），过滤口径 = 只留含 CJK → 去长度 ≥ 5 → 去重（1,395 → 842）；叠加自建三表（虚词 / 小说套话 / 语气拟声）；文件头注释记 provenance 与"不声称词条授权"。
   - 聚合：全书次数、章级 `df`；词频排序（次数降序 + 码元序）；主题词（覆盖率主序 + `min(N, …)` 门槛 + 实体豁免）；全部上限 / 门槛集中在 `constants.ts`（数值只此一处）。
   - 测试：保留词 11 个存活；构造 token 验证首尾功能字规则（不拿 ICU 当前切片当锚点）；实体名整词且 `kind=entity`；单字实体名不入典；主题词门槛与实体豁免；短书（N < 最小覆盖章数）不清空榜单；同分排序为码元序；空库不抛错；**已软删章的正文字符不计入**。
   - 验证：`pnpm -r build` + `pnpm typecheck` + `pnpm lint` + `pnpm --filter @whispering233/ai-editor-db test` + `pnpm --filter @whispering233/ai-editor-server test`。

2. **`analysis-api`** — 端点与契约
   - shared `types/api.ts` 增加 `textAnalysisResSchema` / `TextAnalysisRes`（**命名带 `Text` 前缀**，避开 `packages/tools/src/analysis/` 的 AI 分析工具命名）；`packages/server/src/routes/analysis.ts` 实现 `GET /api/v1/analysis/text`；`index.ts` 先 `app.use(.../analysis/*, requireKind("novel"))` 再 `app.route`；`middleware/kind.ts` 头注释的小说语义组清单补上 `analysis`（与 `writing-stats` / `deduction` 一并）。
   - 测试：200 形状与字段约束（`chapters ≤ summary.chapters`、数组上限、`kind` 取值）；空库 → 0 与空数组；练习工作区 → 400 `KIND_MISMATCH`；无项目 → 409；`outline.json` 坏 JSON → 500（既有口径，不做额外兜底）。
   - 验证：同卡拉齐 + 路由测试。

3. **`analysis-page`** — 页面壳（两个 tab）、词频、关键词
   - 左栏第 13 项「小说分析」（`AreaChartOutlined`，码字统计之后）+ `KNOWN_ROUTE_SEGMENTS` 加 `analysis` + `main.tsx` 渲染分支；`nav-items.test.ts` 断言同步；`use-route.ts` 头注释的路由表清单同步。
   - 页面壳：`PageHeader`（description = `全书 N 章 · M 字 · 纯本地统计`，`divider={false}`）+ antd `Tabs` **两个 tab**（`词频` / `关键词`，本卡默认 `词频`）+ 一次加载 + 加载/错误/空态；**切 tab 不重新请求**（在壳内加载一次，断言靠请求计数或源码守卫）。
   - 词频：真 `<table>`（`thead` = `EntityList` 同款）+ 搜索 + `Segmented`（全部/专有词/普通词）+ `TypeChip`；无命中文案说明"只在已收录的词内搜索"。
   - 关键词：两组卡片（专有词 / 普通词），行 = 词 + 覆盖率 + 次数，卡内一行口径说明。
   - 客户端纯函数（`lib/analysis.ts`）：字号映射、筛选、百分比格式化（**`chapters === 0` 返回 `—`，不得出现 `0/0` 或 `NaN`**）、码元排序，全部有单测；SSR 字符串断言页面结构。
   - 验证：`pnpm -r build` + `pnpm typecheck` + `pnpm lint` + `pnpm --filter @whispering233/ai-editor-client test`。

4. **`analysis-wordcloud`** — 词云（第三 tab，默认视图）
   - `packages/client` 增加 `d3-cloud@2.0.1`（**精确 pin**，不进其他包）。
   - `components/analysis/word-cloud.tsx`：**布局必须在 effect 内跑**（SSR / node 环境无 `document`，渲染期调布局会抛；SSR 只出空壳）；框高 `clamp(WORD_CLOUD_MIN_BOX_PX, 容器宽, WORD_CLOUD_MAX_BOX_PX)`、`overflow(false)`、固定种子、精灵图缓存、`ResizeObserver` 重排、字体串单源（精灵图与渲染共用）。
   - tab 编排：把 `词云` 插到**第一位**并把默认 tab 从 `词频` 改为 `词云`（本卡是唯一改默认值的地方）。
   - 交互与 a11y：hover `词 · 出现 N 次`；点击 = 切到词频 tab 并填搜索；底部披露「已展示 K / 共 N 个候选词」；`sr-only` 有序列表 + 每词 `<title>`。
   - 验证：`pnpm -r build` + `pnpm typecheck` + `pnpm lint` + client 测试 + **浏览器实测**（≤6 条断言：词云渲染出现、hover 数、点击跳词频并命中搜索、320px 窄栏的放词数与披露文案、切 tab 不重新请求、深浅两态无压字）。

5. **`analysis-closeout`** — 收口
   - `CHANGELOG.md` 的 `## [Unreleased]` 补 `### Added` 条目（用户语言；不写测试计数与取证过程）。
   - 清 `docs/design/tasks.md` 的本轮卡片；`DESIGN.md` / `80-text-analysis.md` 若实现期微调了常量或观感口径，按实际值回写（**常量值只在设计文档 §5 出现**）。
   - `docs/design/backlog.md` 复核：实现期发现的新遗留补登记。
   - 验证：`pnpm -r build` + `pnpm typecheck` + `pnpm lint` + `pnpm -r test`（Windows 本机既有红见 `backlog.md`「开发环境」）。

## 上一轮

桌面版「帮助 → 关于」与版本更新说明（6 张卡，逐卡 commit + 独立 oracle 验证后合入本分支）：

1. **shared**：`extractReleaseNotes`（裸 semver 口径、跳过 `Unreleased`、缺 `### Highlights` 给空数组、容忍 v0.0.58 的历史坏样本）+ `releaseTagUrl` / `releaseNotesPageUrl` / `isCurrentVersion` + 项目常量（`REPO_URL` / `RELEASES_PAGE_URL` / `ABOUT_RELEASE_NOTE_LIMIT`）。
2. **desktop 关于能力**：`about-info.ts` 纯函数（零 electron 依赖）+ 菜单「关于」→ `desktop:open-about` 推送（`isDestroyed` 守卫）+ `desktop:get-about-info`（注册在 `openWindow` 内、`loadURL` 之前）+ preload 两能力。
3. **desktop 更新提示**：三枚按钮（安装 / 查看说明 / 稍后，默认与 Esc = 稍后，越界不自动安装）+ 外链走 `main.ts` 同一条 `openExternal`。
4. **client 构建内联**：vite 读仓库根 `CHANGELOG.md` → `define __RELEASE_NOTES__`（缺文件即构建红）+ `initiallyExpandedVersion`（当前版本优先，匹配不到展开第一条）。
5. **client UI**：`about-dialog.tsx`（`AboutBody` 内容体 + 弹窗外壳两半，手风琴单开、占位、环境块、外链）+ `use-about-request` + `AppShell` 挂载 + `DesktopBridge` 两能力类型。
6. **收口**：CHANGELOG（头部 `### Highlights` 约定 + 本批条目 + 回填最近 5 个已发布版本的要点）、AGENTS preload 能力面与「关于只构建期抽取」硬约束、DESIGN 的 `about-dialog` 条目、backlog 验证残留（打包态 / 真机三按钮 / 200% 缩放）、清卡。

**验证口径**：`pnpm -r build` + `pnpm typecheck` + `pnpm lint` + 受影响包 `test` 全绿；关于页像素核对走「浏览器形态 + 注入假 preload 桥」路径（真实组件与 token，真实菜单点击待下次 Windows 真机验收，已登记 `backlog.md`）；「新版本已下载」三按钮只有纯函数单测（需 win32 安装态，已登记）。

再上一轮：工具阻塞项治理（4 张卡，已全部合入）：`relation.ts` 三处无投影断言补 `SAFETY:`；`migration.ts` / `consistency.ts` / `consistency.test.ts` 四处 SQL 插值注明来源并抑制误报；`http-dispatcher.ts` 两处 `object` 参数注明与 undici `factory` / `clientFactory` 签名对齐。
