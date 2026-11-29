# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成后清卡，不保留任何实现记录（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

设计依据：[`80-text-analysis.md`](./80-text-analysis.md) §3.3 / §5.2–5.3、[`../api/150-api-analysis.md`](../api/150-api-analysis.md)、[`../ui/DESIGN.md`](../ui/DESIGN.md)「小说分析页」、[`config.md`](./config.md)。

**硬完成判据（每卡都适用）**：`git log` 出现本卡新 commit、`git status` 干净、`pnpm -r build` + `pnpm typecheck` + `pnpm lint` 全绿、本卡涉及的测试全绿（Windows 本机 server 既有平台红见 `backlog.md`「开发环境」，不算本卡失败）。未满足任一条不得报 PASS；汇报须附 commit hash 与命令输出。

## 当前

### 卡 1 `analysis-options-api` — 统计口径参数化 + 端点改只读 POST

- [ ] shared：`constants/analysis.ts`（`ANALYSIS_DEFAULTS` / `ANALYSIS_LIMITS`，含 `keywords` 三门槛、`entityExempt`、两张词表上限）+ **`constants/index.ts` 补 `export * from "./analysis.js"`**（漏了客户端从包根 import 直接失败）。
- [ ] shared `types/api.ts`：新增 `textAnalysisReqSchema` / `TextAnalysisReq`（键 **snake_case**：`keywords.min_doc_freq` / `min_doc_ratio` / `min_count`、`entity_exempt`、`stopwords`、`keep_words`；**`.strict()`**；词表 `z.array(z.string().trim().min(1).max(20)).max(200)`）；同步 :1048「无参数」与 :1060「GET」两处注释。
- [ ] server `analysis/constants.ts`：三个门槛常量（`ANALYSIS_TOPIC_MIN_*`）**删除**，缺省改由 shared 提供；本文件只留 `ANALYSIS_TABLE_WORDS` / `ANALYSIS_KEYWORD_LIMIT`。
- [ ] `analysis/tokenize.ts`：options **参数必须有缺省**（`isDroppedPlainWord(word, options = {})`、`tokenizeText(text, dict, options = {})`——5 处既有单测保持不变即可编译）；顺序 L2.1 保留词 → L2.2 停用词 → L2.3 实体（开关关时继续走普通词路径）→ L2.4 内置白名单 → L3–L7；**实体 token 也要过用户两表**。
- [ ] `analysis/aggregate.ts`：`analyzeChapterTexts(texts, dict, options = {})`；`topicChapterGate(chapterCount, limits = ANALYSIS_DEFAULTS.keywords)`；**两组榜单 filter 同一判据**（`entity_exempt` 关时专有词榜不再无条件豁免门槛）。
- [ ] `routes/analysis.ts`：`GET` → `POST`，`parseJsonBody({ emptyAs: "object" })` + zod 校验（**只校验不夹逼**，越界 400 `VALIDATION_ERROR` 带 fields）；头注释 / `okParsed` 标签里的 GET 字样一并改。
- [ ] 随路径同改：`routes/kind-guard.test.ts` 的 `method: "GET"` → `POST`；`src/index.ts:266` 挂载注释。
- [ ] 测试：空 body ≡ 历史结果（逐字段相等）；越界 / 多余键 / 旧 camelCase 键 → 400；自定义停用词杀掉实体词与白名单词；保留词救回内置停用词；`entity_exempt` 关时实体词从主题榜消失但 `kind = entity` 不变；短书 `min(N, …)` 保护不变；`routes/analysis.test.ts` 4 处请求改 POST、`aggregate.test.ts` 7 处调用与 `topicChapterGate` 断言随签名更新。
- [ ] 实测：`curl -X POST`（空 body / 带 snake_case 参数 / 非法参数）各一次，与 api 文档一致。

### 卡 2 `analysis-config-store` — 客户端配置存储与取值

- [ ] `client/src/lib/analysis-config.ts`：两组 key（`ai-editor:analysis-display` / `ai-editor:analysis:{projectId}`）、`load` / `save` / `reset`、`sanitize`（坏 JSON / 类型错逐字段回落缺省、连续值夹逼、`maxBox` 离散取最近档、`maxFont ≥ minFont + 2`、词表 trim / 去重 / 单条 ≤ 20 字 / ≤ 200 条）、**`toAnalysisRequestBody`（camelCase → snake_case 唯一转换点，且只带非缺省项）**。
- [ ] `client/src/lib/ui-timing.ts`：新增 `ANALYSIS_RECOMPUTE_DEBOUNCE_MS`（口径重算防抖窗口，单源）。
- [ ] `client/src/hooks/use-analysis-config.ts`：读写 + 变更立即回写本机（无保存按钮、无脏守卫）。
- [ ] 测试：坏值回落、越界夹逼、离散档取最近、字号冲突抬高、按书 key 隔离（换 `projectId` 不串味）、请求体键名 / 省略缺省项。
- 依赖：无（可与卡 1 并行，但先合入卡 1）。

### 卡 3 `analysis-config-panel` — 「配置」tab + 参数接线

- [ ] `components/analysis/analysis-config-panel.tsx`：两区 `SectionCard`（按 DESIGN「配置」行）、每区「恢复默认」（`button-default` + `size="small"`）+ 页尾「全部恢复默认」、字段说明 `caption-text`、`%` 与小数互转只在表单层。
- [ ] `lib/analysis.ts`：`selectCloudWords` / `wordCloudBoxHeight` / `wordCloudFontSize` 收参数；**删除 `WORD_CLOUD_WORDS` / `WORD_CLOUD_MAX_BOX_PX`** 两个常量（缺省改由 shared 提供）；`analysis.test.ts` 的导入与 60 / 480 断言随改。
- [ ] `components/analysis/word-cloud.tsx`：候选数 / 字号档 / 画布高改 props（缺省 = `ANALYSIS_DEFAULTS`），头注释同步。
- [ ] `pages/TextAnalysis.tsx`：tab 四项（`配置` 末位）；**`Tabs` 恒渲染**（空态 / 骨架只落三个数据 tab 内，配置 tab 任何状态可进）；重算**不清空** `data`（现在 `setData(null)` 每次重载清空，与「保留上一份数据」冲突）；显示参数变更只重排、不发请求；口径变更经 `ANALYSIS_RECOMPUTE_DEBOUNCE_MS` 防抖后发一次 POST；头注释里的 GET 字样改掉。
- [ ] `lib/api.ts`：`getTextAnalysis` 加可选 body、注释从「无参数 / GET」更新。
- [ ] 测试：tab 顺序与默认 tab；空书仍可切到配置 tab；显示变更 0 请求、口径连续变更只 1 请求；重算失败保留旧数据。
- [ ] 浏览器实测（`ui-verifier`，≤8 条断言）：配置 tab 在末位且控件齐全；候选数调大后词云词数增加；字号下限调大后最小字号变化；覆盖章数调高后关键词条数减少；「恢复默认」回缺省；重算中不闪骨架；320 视口无横向溢出。
- 依赖：卡 1（端点）+ 卡 2（配置模块）。

### 卡 4 `analysis-config-closeout` — 收口

- [ ] `CHANGELOG.md` `## [Unreleased]`：`### Added` 配置页（用户语言）、`### Changed`（词云缺省候选数提高、分析端点改只读 POST 对用户无可感知影响则不写内部细节）。
- [ ] 文档回写：实现值与 `80-text-analysis.md` §5.2 对账；`DESIGN.md`「配置」行与实现对齐；`config.md` key 形状；`backlog.md` 触发条件。
- [ ] 清空本清单，跑全量验证（`pnpm -r build` / `typecheck` / `lint` / 各包 `test`）并汇报。
- 依赖：卡 1–3 全部合入。

未排期项与有意不做的能力项见 `backlog.md`。
