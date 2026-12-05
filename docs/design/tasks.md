# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

并行：T01 / T03 / T04 可并行；T02 依赖 T01。

### T01 章级历史按年龄分桶保留

- **目标**：保存后历史覆盖「最近 `SNAPSHOT_RECENT_KEEP` 份 + 近 `SNAPSHOT_DAILY_BUCKETS` 天每日 1 份 + 近 `SNAPSHOT_WEEKLY_BUCKETS` 周每周 1 份」；旧快照按滚动年龄桶裁剪，表结构不变。
- **改动范围**：`packages/shared/src/constants/snapshot.ts`、`packages/shared/src/constants/constants.test.ts`、`packages/db/src/queries/document-snapshots.ts` 及其测试、`packages/server/src/routes/manuscript.ts`；不改表结构，不改 `packages/shared/src/constants/index.ts`（barrel 已导出 snapshot）。
- **依赖**：无
- **验收**：
  1. 改 shared `src` 后先 `pnpm -r build`；`pnpm --filter @whispering233/ai-editor-shared test`、`pnpm --filter @whispering233/ai-editor-db test` 全绿；server 只跑受影响文件 `pnpm --filter @whispering233/ai-editor-server exec vitest run src/routes/manuscript.test.ts`（全量 server 在 Windows 本机有已登记的 14 条既有红，不作为本卡基线）。
  2. 用例覆盖：最近 4 份无条件保留；7 个 24h 桶各 1 份；4 个 7d 桶各 1 份；更旧丢弃；同刻 10 份只留 4 份；桶内留最新；`created_at` 坏值 / 未来时间在份数小于上限时保留；坏值份数超上限时仍按 `seq` 从旧裁；全局预算仍从最旧删；60s 节流 / 去重 / force 不变。
  3. `MAX_SNAPSHOTS_PER_DOCUMENT === SNAPSHOT_RECENT_KEEP + SNAPSHOT_DAILY_BUCKETS + SNAPSHOT_WEEKLY_BUCKETS` 与 `MAX_SNAPSHOTS_PER_DOCUMENT === SNAPSHOT_BUDGET_MULTIPLIER` 两条断言同时存在；`constants.test.ts` 现有 `toBe(4)` 字面量同步改为 15。
  4. 千章样本记录保存 p50 前后对照、快照表行数与 `data.db` 体积；p50 回退 >20% 或 >10ms 时停卡分析（优先复用 `statsDelta` 维护正文累计量），不在卡内静默接受。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/api/110-api-manuscript.md#章级历史快照--恢复`、`docs/db/10-db-novel.md#document_snapshots-章正文历史快照表`、`AGENTS.md`「章级正文历史」。

### T02 通用 TextDiff + 历史对比

- **目标**：历史抽屉里能把任一快照与当前正文做 unified diff；diff 渲染只有一份实现，调试页提示词对比改为薄壳复用。
- **改动范围**：`packages/client/src/lib/prompt-diff.ts` → `text-diff.ts`、`packages/client/src/components/ui/text-diff.tsx`、`packages/client/src/components/debug/prompt-diff.tsx`、`packages/client/src/components/manuscript/chapter-history-drawer.tsx`、`packages/client/src/components/manuscript/chapter-editor.tsx`、`packages/client/src/lib/chapter-history.ts`、`packages/client/src/lib/document-io.ts` 及对应测试。
- **依赖**：T01（保留说明使用新常量）
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test`、`pnpm typecheck`、`pnpm lint` 全绿。
  2. SSR：抽屉默认「对比」、可切「原文」；快照与当前一致时显示一致文案；超过 `maxChars` / `maxRows` 只显示上限提示；调试页 `PromptDiff` 输出不变。
  3. 列表「比当前少/多 N 字」与 diff 使用同一份 `currentContent`；构造未保存改动样本时两者不矛盾。
  4. 浏览器像素：写作页历史 → 选版本 → diff 浅 / 深两态可读；恢复链不变。
- **回滚**：`git revert <sha>`；纯客户端改动。
- **参考**：`docs/ui/DESIGN.md` §Components「`text-diff`」、`docs/ui/DESIGN.md`「页头「历史」抽屉」、`docs/api/110-api-manuscript.md`「章级历史」。

### T03 人物正文提及端点 + 第五 tab

- **目标**：人物详情能看到该人物在章正文里的出现章、次数、摘录与首次出场；端点按需扫描，不建索引表。
- **改动范围**：`packages/shared/src/constants/mentions.ts` + `constants/index.ts` + 独立测试、`packages/shared/src/types/api.ts`（query + res schema 与推断类型，单处）、`packages/server/src/analysis/dictionary.ts`（导出 `MIN_ENTITY_WORD_LENGTH`）、`packages/server/src/mentions.ts` 及测试、`packages/server/src/routes/entity.ts` 及测试、`packages/client/src/lib/api.ts`、`packages/client/src/lib/character-detail.ts`、`packages/client/src/components/character/character-detail.tsx`、`packages/client/src/components/character/character-mentions.tsx` 及测试。
- **依赖**：无（与 T01 / T04 并行；不碰 `snapshot.ts`）
- **验收**：
  1. `pnpm -r build` 后 server 受影响文件（`src/routes/entity.test.ts`、`src/mentions.test.ts`）与 client 相关测试全绿；`pnpm typecheck`、`pnpm lint` 全绿。
  2. 端点用例：人物 + alias 命中；「顾明」不误命中「顾明远」；ASCII 边界（Ann / Anna）；名称和别名都短于 `MIN_ENTITY_WORD_LENGTH` → `indexable:false`（一个够长即 true）；分页 `hasMore`；软删章不出现；非人物 / 软删人物 404；400 带 `VALIDATION_ERROR`。
  3. 千章 / 约 300 万字样本上单次请求 p50 ≤ 250ms、单次 ≤ 500ms（3 次取样）；超阈值停卡回主会话改契约（进程内 LRU / 派生索引），不在卡内静默加缓存。
  4. 客户端只发一次请求：挂载取第一页，页头与第五 tab 共用，加载更多才追加；页头元信息未加载 / 失败不显示；`indexable:false` 在 tab 内给说明。
  5. SSR：第五 tab 标签与顺序；页头「出场 N 章 · 首次 第X章」；空态 / 错误 / 加载；点行跳写作页；人物表单 dirty 时先弹离开确认。
- **回滚**：`git revert <sha>`；无迁移、无新表。
- **参考**：`docs/api/30-api-entity.md#get-apiv1entitycharacteridmentions`、`docs/api/00-api-index.md`、`docs/ui/DESIGN.md`「`character-workbench`」。

### T04 工程基线：Windows dev + react-hooks

- **目标**：Windows 上 `pnpm dev` 可用；ESLint 能拦住条件调用 hook。
- **改动范围**：`packages/server/package.json`（cross-env devDependency + dev script）、根 `package.json`、`pnpm-lock.yaml`、`eslint.config.js`；不改生产代码，不新增 CI。
- **依赖**：无
- **验收**：
  1. Windows 本机 `pnpm --filter @whispering233/ai-editor-server dev` 能启动（短时运行，日志见 dev 端口；不残留进程）。
  2. `pnpm lint` 全绿；临时在早退后加一个 `useState`，规则报错后还原（不提交）。
  3. `pnpm typecheck` 全绿。
  4. 存量违例先跑一次 `pnpm lint`：≤5 处机械修；>5 处且需重构则停卡拆独立卡。
- **回滚**：`git revert <sha>`；只动开发依赖与配置。
- **参考**：`docs/design/build.md`「开发态」、`AGENTS.md`「测试与验证」。