# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T03 server 注释去重（117 块）

- **目标**：`packages/server/src` 的 117 个 ≥5 行注释块（1,069 行）按「红线 > ② > ③ > ① > ④」重写；该包 `packages/*/src` 扣空行净减 **≥600 行**（三份审计预测 739–779）；② 的事实搬进事实所属的契约文档后源码留指针
- **改动范围**：下表 117 块所在的 `packages/server/src/**` 生产文件 + `docs/{api,design,db}/*.md` 的 `> 实现：…` 增补 + `packages/client/src/comment-ledger.test.ts`（仅在需要补指针自检时）；**不改任何 `*.test.ts(x)`、不改代码逻辑、不删 `expect`**
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 全 0；`pnpm --filter @whispering233/ai-editor-server test` 只允许 `cloud/webdav.integration.test.ts` 的 12 条已知 Windows 基线红（其余全绿）
  2. `git diff --numstat` 扣空行：`packages/server/src` 净减 ≥600；117 块逐块落位——块内 ≤2 行、文件头 ≤5 行且带 1 行指针
  3. ② 的搬运与删除在同一 commit 内完成（先写 docs、再删注释）；新增指针全部可解析（`docs/xx.md` 与 `§<小节标题>` 均存在，按 `§9.3` 用变异测试证明守卫会红）
  4. 红线零丢失：被删行含「不得 / 必须 / 唯一 / 单源 / 禁止」的，新行或搬进 docs 的那句必须仍含同一约束词；跨文件指针一律保留
  5. 只动注释：除守卫文件外，剥掉注释后的代码与 `HEAD~1` 逐字相同
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §9.1（判据与优先级）、§9.2（批次 1 校准：文件头偏乐观、② 不凑数）、§9.3（指针格式与已知缺口）

**117 块清单**（`①②③④` = 审计判定的条数；锚点列是该块 ① 的 docs 出处，**删除前须重新 grep 确认**，落指针时按章节名不按行号）：

| 文件:行号 | 块行数 | ①②③④ | ① 的 docs 锚点（节选） |
| :--- | ---: | :--- | :--- |
| analysis/aggregate.ts:1-5 | 5 | 4 / 0 / 0 / 1 | 80-text-analysis.md:100（词频排序轴）、:121（覆盖率主序）、:126（不得章级 TF-IDF， |
| analysis/constants.ts:1-5 | 5 | 3 / 0 / 0 / 0 | 80-text-analysis.md:130（§5.1 不可配置常量分布）、:147（缺省值唯一定义处 = share |
| analysis/stopwords.ts:1-13 | 13 | 6 / 0 / 0 / 0 | 80-text-analysis.md:78-81（百度表/自建三表/白名单/自定义两表）、:83（为什么两张都要）、: |
| analysis/tokenize.ts:1-6 | 6 | 3 / 0 / 0 / 0 | 80-text-analysis.md:60-71（L1–L7 管线表）、:62-63（用户两表压过内置、同词保留词赢） |
| backup.ts:1-5 | 5 | 4 / 0 / 0 / 1 | docs/api/20-api-backup.md:23（变更检测口径）、10-data-model.md:139（不  |
| backup.ts:106-113 | 8 | 3 / 0 / 1† / 1 | 10-data-model.md:146（两种形态 + 毫秒时间戳）、20-api-backup.md:17（统计段仅小 |
| backup.ts:128-141 | 14 | 7 / 0 / 0 / 3 | 20-api-backup.md:82（手动备份同款管道 + 写盘失败 500）、:32（name 规则 400）、:8 |
| backup.ts:171-181 | 11 | 4 / 0 / 2† / 1 | 40-cloud-sync.md:365,372（§10 为什么 3：zip 原样落 .backups/）、100-ap |
| backup.ts:190-202 | 13 | 6 / 0 / 2† / 0 | 10-data-model.md:147（升级兜底 + 不重命名旧份 + 理由）、20-api-backup.md:17 |
| backup.ts:545-557 | 13 | 7 / 0 / 1 / 1 | 10-data-model.md:143（变更判定 + wal 缺失视为无变更）、20-api-backup.md:23 |
| backup.ts:610-621 | 12 | 6 / 0 / 0 / 2 | 10-data-model.md:143（null/0 = 关闭、仅枚举、无变更跳过、不产生垃圾备份）、:144（保留策 |
| backup.ts:63-70 | 8 | 4 / 0 / 1 / 2 | 20-api-backup.md:135（fileName 白名单校验防 .. 穿越）、:122（404/400 错误码 |
| backup.ts:754-770 | 17 | 8 / 1 / 1† / 2 | 20-api-backup.md:139-147（恢复流程 5–7 步：原子替换 + name/kind 归一 + 保留 |
| backup.ts:903-907 | 5 | 4 / 0 / 0 / 1 | 20-api-backup.md:144（name = 当前目录名、kind = 当前工作区、id 保留）、10-dat |
| block-content.ts:1-5 | 5 | 3 / 1 / 0 / 1 | docs/api/110-api-manuscript.md §载荷（"浅校验：JSON.parse 后必须是数组"）； |
| chat-context.ts:1-5 | 5 | 1 / 0 / 1† / 1 | docs/design/20-context.md §上下文分层「聚焦上下文」一行（focus 段 = 本轮 user  |
| chat-runtime.ts:1-17 | 17 | 3 / 0 / 2† / 3 | docs/api/80-api-chat.md §并发约束（409 CHAT_BUSY、补全不占名额）；docs/api |
| cloud/auto-push.ts:1-5 | 5 | 4 / 0 / 0 / 1 | 40-cloud-sync.md:178（三条路径共用 + 失败不抛 + 手动备份那条不受守卫）、:204（节流基准仅自 |
| cloud/auto-push.ts:48-57 | 10 | 5 / 0 / 1† / 1 | 40-cloud-sync.md:204（lastAutoPushAt 仅自动路径推进）、:284（成功即清 lastA |
| cloud/auto-push.ts:76-85 | 10 | 4 / 0 / 2† / 1 | 40-cloud-sync.md:182-200（三条条件 + 排程口径）、100-api-cloud.md:24（无同 |
| cloud/state.ts:1-15 | 15 | 6 / 2 / 2† / 1 | 40-cloud-sync.md:270（唯一载体）、:292（为什么独立文件，逐条同义）、100-api-cloud. |
| cloud/state.ts:173-181 | 9 | 3 / 1 / 2† / 1 | 100-api-cloud.md:97-99（凭据三件套要么齐要么全无）、:103（设备名 = 应用密码 → 400）、 |
| cloud/sync.ts:1-10 | 10 | 7 / 0 / 0 / 0 | 20-api-backup.md:21（逐字节拷贝、文件名原样）、40-cloud-sync.md:251-256（临时 |
| cloud/sync.ts:118-127 | 10 | 5 / 0 / 1† / 1 | 40-cloud-sync.md:239（目录名回退链 + 坚果云 400 IllegalArgument + 都以 i |
| cloud/sync.ts:243-252 | 10 | 7 / 0 / 1 / 0 | 40-cloud-sync.md:69（集合判定不看时间戳）、:100（不含 .backups/ 因 force 会写入 |
| cloud/webdav.ts:1-18 | 18 | 8 / 0 / 2† / 3 | 40-cloud-sync.md:30-42（只四个动词、不引依赖）、:44-49（云盘硬限制）、:333-336（失败 |
| consistency.ts:16-30 | 15 | 2 / 0 / 2 / 2 | docs/design/30-agent-loop.md §4「启动一致性校验」（以大纲软删为准单向补标）；docs/d |
| debug.ts:1-16 | 16 | 6 / 2 / 2 / 1 | config.md:30（debug 段结构 + 四类别 + enabled/categories 缺省 + 坏文件全关 |
| debug.ts:36-42 | 7 | 4 / 0 / 0 / 2 | config.md:30（坏值/结构不符 → 全关、categories 缺失 = 全部） |
| debug.ts:76-83 | 8 | 4 / 0 / 1 / 1 | config.md:30（唯一来源 = 配置文件、失败全关不阻断启动）、build.md:89 |
| debug.ts:90-94 | 5 | 1 / 0 / 0 / 2 | config.md:30（categories 缺失 = 全部类别） |
| diagnostics/health.ts:1-11 | 11 | 4 / 0 / 1 / 1 | docs/design/85-diagnostics.md:99（severity 归属）、§2.3/§2.4；docs |
| fetch.ts:1-8 | 8 | 3 / 0 / 2† / 1 | docs/api/tool-calling.md:240,251（凭据唯一来源 + 不复用模型凭据）；docs/desi |
| http-dispatcher.ts:1-14 | 14 | 1 / 2 / 1 / 1 | docs/design/architecture.md:145（undici 与 pi CLI 同款） |
| index.ts:105-110 | 6 | 1 / 0 / 1† / 0 | docs/design/build.md:73（lastProject 恢复；损坏 / 移动 → 静默回待命，「宁回书架 |
| index.ts:134-141 | 8 | 2 / 0 / 0 / 2 | docs/design/build.md §启动流程（三步：detectProject → 装配 Hono → 端口监听 |
| index.ts:2-13 | 12 | 2 / 0 / 0 / 3 | docs/design/build.md §启动流程 / §端口策略（PORT_RANGES 分段、dev 被占直接报错 |
| index.ts:84-92 | 9 | 2 / 0 / 1 / 1 | docs/design/build.md:87（resolveClientDist 双路径）+ build.md:243 |
| inline-completion.ts:1-8 | 8 | 3 / 0 / 1† / 0 | docs/design/90-inline-completion.md:36（不送光标之后正文）、:46（实体名录复用分 |
| json-column.ts:1-5 | 5 | 0 / 2 / 0 / 1 | —（损坏（非 JSON 对象） / requireJsonColumn 在 docs/ 零命中） |
| json-column.ts:8-14 | 7 | 0 / 2 / 0 / 1 | —（同上；500 文案形状未进 docs） |
| last-project.ts:1-5 | 5 | 3 / 0 / 0 / 1 | docs/design/config.md:30,52（config.json 的 lastProject；合并写先读整 |
| mentions.ts:1-7 | 7 | 3 / 0 / 1 / 0 | docs/api/30-api-entity.md:162,209（端点契约；MIN_ENTITY_WORD_LENGT |
| middleware/error.ts:37-43 | 7 | 0 / 2 / 0 / 1 | —（docs 只提到"经 okParsed 自检"，未记「ZodError 冒泡会变 400」这一代价） |
| middleware/kind.ts:1-16 | 16 | 4 / 0 / 2† / 2 | docs/design/architecture.md:202（ROUTE_MOUNTS 的 kind 列 = 唯一组清 |
| model-runtime.ts:1-5 | 5 | 2 / 0 / 1 / 1 | docs/api/90-api-settings.md:6（配置所有权在 pi，本仓不维护第二份） |
| mounts.ts:1-11 | 11 | 2 / 0 / 2† / 1 | docs/design/architecture.md:202（同一行：唯一组清单 + 含注册顺序 + 探针由同一张表派 |
| origin-check.ts:1-5 | 5 | 3 / 0 / 0 / 0 | docs/api/api-public.md:44-45（Origin/Host host 白名单三值、缺失退化 Hos |
| pi-agent-dir.ts:1-11 | 11 | 4 / 0 / 2† / 0 | docs/design/config.md:9,20（agentDir 来源与缺省；env 是输出不是输入、单点落地、无 |
| pi-agent-dir.ts:115-123 | 9 | 2 / 0 / 1 / 1 | docs/api/90-api-settings.md:113（四份文件各自校验口径表：search.json stri |
| project-context.ts:1-13 | 13 | 2 / 0 / 2† / 2 | docs/design/build.md:73（同一开放管道 / 三态一致）；单例与生命周期归属见 architectu |
| project-context.ts:141-152 | 12 | 0 / 1 / 2 / 2 | —（initProject 的建库步骤与「brand-new 库立即写版本号」理由 docs 未记） |
| project-context.ts:87-100 | 14 | 4 / 0 / 1† / 1 | docs/design/10-data-model.md §7「Schema 演进：user_version 三态分流」 |
| prompts-config.ts:1-14 | 14 | 5 / 0 / 1 / 1 | docs/design/20-context.md §1.1（:31 只影响 system prompt 文本、不影响工 |
| root-config.ts:1-5 | 5 | 2 / 0 / 1† / 1 | docs/design/config.md:30,52（同一文件两个键、合并写、未知键忽略） |
| routes/analysis.ts:1-5 | 5 | 5 / 0 / 0 / 1 | api/150-api-analysis.md:8（只读/无副作用/无分页/无写入口 + POST 只因数组入参）、:6 |
| routes/annotation.ts:1-13 | 13 | 5 / 0 / 0 / 1 | api/190-api-annotations.md:85（没有 POST / 只能 submit_annotation |
| routes/chat.ts:1-16 | 16 | 6 / 1 / 1 / 2 | api/80-api-chat.md:107（409 NO_PROJECT_OPEN）、:98/:105（400 VAL |
| routes/chat.ts:125-132 | 8 | 1 / 0 / 4 / 1 | design/config.md:30（创作根 config.json 的 debug 段 + 四类别 chat/req |
| routes/chat.ts:259-267 | 9 | 2 / 2 / 1 / 0 | api/140-api-deduction.md:103（404 DEDUCTION_SESSION_NOT_FOUND |
| routes/cloud.ts:1-5 | 5 | 4 / 0 / 0 / 1 | api/100-api-cloud.md:7（/status /config /test 不要求项目打开，/push / |
| routes/context.ts:1-7 | 7 | 5 / 0 / 0 / 1 | api/160-api-context.md:6（三端点全只读、不调 LLM、不落库、不缓存）、:9（类型进路径 + 不 |
| routes/deduction-drafts.ts:1-16 | 16 | 5 / 1 / 1 / 1 | api/140-api-deduction.md:228（四个推演错误码）、:189/:214/:220（id 不可改  |
| routes/deduction-drafts.ts:164-170 | 7 | 4 / 0 / 0 / 1 | api/140-api-deduction.md:188（未知 id → 400）、:189（只能编辑生成章）、:190 |
| routes/deduction-drafts.ts:196-205 | 10 | 3 / 0 / 2 / 0 | api/140-api-deduction.md:167（起点之前的只读上下文、服务端现读、draft 不存内容）、:1 |
| routes/deduction-drafts.ts:272-282 | 11 | 3 / 0 / 2 / 0 | design/70-deduction.md:144-147（§5.3 沿 anchor 向上解析、卷起点无上游 dra |
| routes/deduction-drafts.ts:313-317 | 5 | 2 / 0 / 0 / 0 | api/error-code.md:19（DEDUCTION_ANCHOR_BROKEN = 落点无法确定，含起点章不属 |
| routes/deduction.ts:1-16 | 16 | 6 / 1 / 2 / 1 | api/140-api-deduction.md:6（整组 requireKind("novel") + handler |
| routes/deduction.ts:101-110 | 10 | 5 / 0 / 0 / 0 | api/140-api-deduction.md:69-74（三种 anchor 形状与存在理由）、:83（400 OU |
| routes/delta.ts:1-5 | 5 | 4 / 1 / 0 / 0 | api/50-api-delta.md:13（触发节点仅章，卷/场景 400）、:15/:45（target_type  |
| routes/entity.ts:1-5 | 5 | 4 / 0 / 0 / 0 | api/30-api-entity.md:12（reference 特例）、:118（列表摘要读 content_tex |
| routes/entity.ts:398-411 | 14 | 6 / 0 / 1 / 1 | api/30-api-entity.md:429（跨组拖拽复合端点、事务原子、替代两步分调）、:456（物理删旧 occ |
| routes/entity.ts:68-75 | 8 | 3 / 0 / 1 / 0 | api/30-api-entity.md:279-282（data.content 拆写 document_record |
| routes/hook.ts:1-5 | 5 | 5 / 0 / 0 / 0 | api/30-api-entity.md:464（为什么不走泛型 filters）、:486（命中口径）、:497/:5 |
| routes/manuscript.ts:1-18 | 18 | 9 / 0 / 0 / 0 | api/110-api-manuscript.md:9（content_text 服务端派生）、:74（base_upd |
| routes/manuscript.ts:57-63 | 7 | 3 / 1 / 0 / 0 | api/110-api-manuscript.md:196（恢复复用保存核心）、:114（快照 best-effort  |
| routes/names.ts:1-5 | 5 | 4 / 0 / 0 / 1 | api/80-api-chat.md:323-340（批量解析、解析收敛服务端单点、label/name 形状、未知前缀 |
| routes/outline.ts:1-5 | 5 | 3 / 1 / 1 / 0 | api/error-code.md:12（OUTLINE_NODE_NOT_FOUND 404 及 400 例外登记）、 |
| routes/outline.ts:79-89 | 11 | 5 / 0 / 0 / 0 | api/60-api-outline.md:33-38（metadata 五项字段定义）、:45（textLength  |
| routes/practice.ts:1-17 | 17 | 6 / 2 / 1 / 0 | api/120-api-practice.md:7（kind = "practice" + author_id 解析 + |
| routes/project.ts:1-5 | 5 | 1 / 1 / 0 / 1 | api/10-api-project.md:67（校验失败 400 INVALID_PROJECT_PATH） |
| routes/project.ts:425-430 | 6 | 7 / 0 / 0 / 0 | api/10-api-project.md:544（content-length 预检 + file.size 复核）、 |
| routes/project.ts:670-677 | 8 | 4 / 0 / 0 / 0 | api/10-api-project.md:231（唯一事实源）、:246（不存在不报错，exists:false +  |
| routes/project.ts:688-695 | 8 | 5 / 0 / 0 / 0 | api/10-api-project.md:255（409 NO_PROJECT_OPEN）、:269（整体替换 / 空 |
| routes/project.ts:806-812 | 7 | 6 / 0 / 0 / 0 | api/20-api-backup.md:86（只改名称段，时间戳/kind 保持）、:92/:99（name 规则、空 |
| routes/project.ts:820-826 | 7 | 6 / 0 / 0 / 0 | api/20-api-backup.md:133-148（restore 流程 0–7：在途 409 → fileNam |
| routes/project.ts:853-871 | 19 | 5 / 1 / 1 / 1 | api/20-api-backup.md:157-178（重命名当前书籍、原子移动 + 更新 name、失败回滚、.ba |
| routes/project.ts:940-949 | 10 | 4 / 0 / 0 / 0 | api/10-api-project.md:118（删除前推送、未打开的书临时开 data.db、同覆盖前快照管道）、: |
| routes/proposal.ts:1-5 | 5 | 4 / 0 / 0 / 0 | api/80-api-chat.md:363-365（409 PROPOSAL_STALE / 404 PROPOSAL |
| routes/proposal.ts:28-46 | 19 | 4 / 0 / 2 / 1 | design/30-agent-loop.md:34（实体/关系/Delta 用自身 updated_at、大纲节点用节 |
| routes/relation.ts:1-5 | 5 | 4 / 0 / 0 / 0 | api/40-api-relation.md:79（伏笔锚点仅章 + 卷/场景 400）、:6（occurs_at 1: |
| routes/relation.ts:31-40 | 10 | 3 / 0 / 2 / 0 | api/40-api-relation.md:79（源端必须 chapter；**AI 提案通道 propose_add |
| routes/settings.ts:1-16 | 16 | 5 / 0 / 0 / 1 | api/90-api-settings.md:6（配置所有权在 pi 目录、不维护第二份、凭据解析顺序 = auth.j |
| routes/settings.ts:101-106 | 6 | 2 / 0 / 1 / 0 | api/90-api-settings.md:44（model 必须 ∈ 该 provider 目录，不符 → 400） |
| routes/settings.ts:160-166 | 7 | 3 / 0 / 0 / 0 | api/90-api-settings.md:52-57（非空 key → 写该家凭据；空串 → 删除存量、回到 env |
| routes/settings.ts:258-266 | 9 | 3 / 0 / 0 / 1 | api/90-api-settings.md:91（CONFIG_FILE_NAMES 白名单 → 绝对路径、绝不拼接客 |
| routes/trash.ts:1-5 | 5 | 5 / 0 / 0 / 0 | api/70-api-trash.md:53（409 OUTLINE_ANCESTOR_DELETED）、:59/:72 |
| routes/writing-stats.ts:1-7 | 7 | 6 / 0 / 0 / 0 | api/130-api-writing-stats.md:11（无查询参数、无分页、只返回有正增量的日期）、:16-22 |
| search-config.ts:1-8 | 8 | 4 / 0 / 1 / 0 | docs/design/config.md:14,49（唯一来源 / 不复用模型凭据 / 坏 JSON 整份忽略 / 不 |
| search-http.ts:1-5 | 5 | 0 / 0 / 2 / 1 | — |
| search.ts:1-5 | 5 | 2 / 0 / 1 / 0 | docs/api/170-api-search.md:19,91（只读无副作用；实现单源 = 复用 tools + me |
| test-support/app.ts:1-5 | 5 | 2 / 1 / 0 / 1 | build.md:56（bootTestServer = startServer，守卫挂载/SPA 兜底/启动流程用它） |
| test-support/book.ts:1-13 | 13 | 8 / 0 / 1† / 0 | build.md:54（createTestBook 走 openProjectDatabase；**不要**手掰 op |
| test-support/cloud.ts:1-10 | 10 | 1 / 0 / 3 / 3 | build.md:63（变体传数据不传开关 —— 硬规则） |
| test-support/http-error-table.ts:1-10 | 10 | 5 / 0 / 1 / 1 | build.md:58（四字段必填、fields 三态、CASE_DIR 占位）、:62（DAMP 边界） |
| test-support/http.ts:1-5 | 5 | 3 / 0 / 1 / 0 | api-public.md:44（host ∈ {127.0.0.1, localhost, ::1}、不校验端口）、b |
| test-support/index.ts:1-7 | 7 | 6 / 0 / 0 / 1 | build.md:62（边界 DAMP + 硬规则：≤2 参数、use 前缀禁令）、:56（teardown 顺序） |
| test-support/lifecycle.ts:1-6 | 6 | 1 / 1 / 2† / 0 | build.md:56（teardown 顺序错 → 隔一个文件才红）、:30（Windows EPERM 口径） |
| test-support/project-cycle.ts:1-7 | 7 | 5 / 1 / 1† / 0 | build.md:55（projectCycle = 模块级单例重置的唯一实现，含 defaultProposalSto |
| test-support/requests.ts:1-6 | 6 | 4 / 0 / 1 / 0 | build.md:62（只搬装配不变量；键集/文案期望值留用例）、:57（来源头恒带） |
| test-support/sandbox.ts:1-6 | 6 | 4 / 0 / 0 / 0 | build.md:52（HOME + USERPROFILE 双写、expect(homedir()) 守卫、HOME  |
| test-support/server.ts:1-5 | 5 | 2 / 0 / 1 / 0 | build.md:56（bootTestServer 用途）、:75-81（端口分段隔离） |
| test-support/temp.ts:1-5 | 5 | 3 / 0 / 0 / 0 | build.md:30（force 只吞 ENOENT、EPERM「本机红 CI 绿」、统一带 maxRetries+r |
| web-search.ts:1-9 | 9 | 3 / 0 / 2† / 1 | docs/api/tool-calling.md:240（凭据唯一来源 + 与 fetch_content 同源）；do |
| workspace-dirs.ts:1-5 | 5 | 1 / 0 / 2† / 1 | docs/design/architecture.md:198（目录映射 books/ ↔ practice/ = sh |
| workspace.ts:1-5 | 5 | 0 / 0 / 2 / 1 | —（route→route 依赖的搬迁史，docs 无） |
| workspace.ts:43-60 | 18 | 3 / 0 / 2 / 2 | docs/api/10-api-project.md:65（路径需 path.resolve 规范化、拒绝相对路径逃逸与 |

**② 的处置规则**（不逐条列表，避免把审计口径抄成死清单）：凡是上表 `②n > 0` 的块，逐条判断该事实是否**改变服务端对外行为或约束跨文件**——是则搬进事实所属的契约文档（`docs/api` / `docs/design` / `docs/db`，格式 `> 实现：…`），源码留 1 行指针；若该事实本身带红线（不得 / 唯一入口 / 单源）或无处可落，**留在源码**（§9.2「② 不设凑数目标」）。

审计里已经明确给出的落点（可直接采用，仍须自行 grep 确认）：
- SSE 事件投影单源 = agent `runtime/events.ts`（chat 路由只做取帧 → 写帧）→ `docs/api/80-api-chat.md`
- 推演 draft 的库读写唯一入口 = db `queries/deduction.ts`（路由层不碰表）→ `docs/api/140-api-deduction.md`
- 章正文保存核心 `saveChapterContent` 是 PUT 与 restore 的唯一写路径 → `docs/api/110-api-manuscript.md`
- 回收站级联还原 / 物理清除的唯一实现在 db `queries/trash.ts`（路由只管「先 DB 后 JSON」的写序）→ `docs/api/70-api-trash.md`
- 移动目录前后必须 `closeProject` → 只能经 `openProjectDatabase` 重开（Windows 句柄锁）→ `docs/api/10-api-project.md`
- `cloud.json` 缺失 / 非法 / 顶层非对象 ⇒ 一律视为未配置，不抛错不阻断启动 → `docs/design/config.md`
- 清除凭据时保留 `device` 段（设备不是凭据）→ `docs/api/100-api-cloud.md`
- 调试关闭时零开销；调试快照启动时读一次、运行中改不生效 → `docs/design/config.md`
- 测试装配两入口的适用边界（`createTestApp` 只测单路由组；挂载点 / SPA / 启动流程必须 `bootTestServer`）→ `docs/design/build.md`
- teardown 唯一注册点 + LIFO（先关句柄再删目录）→ `docs/design/build.md`
- `json-column` 坏值必须显式 500、文案含 label / id 两个占位符；与 `json-body` 的 400 是两件事 → `docs/api/api-public.md`
- `okParsed` 是响应自检唯一实现，`ZodError` 必须转 500（不能冒泡成 400）→ `docs/api/api-public.md`
- 与 pi `core/http-dispatcher.ts` 的已知差异只有一处（不跟踪 `installedGlobalFetch`）+ `autoSelectFamilyAttemptTimeout` 是必需值 → `docs/design/architecture.md`
- 新建库必须立即写 `SCHEMA_VERSION`，否则后续 open 触发无意义重建 → `docs/design/10-data-model.md` §7
