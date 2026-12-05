# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

T01 / T02 已完成。当前：T03 / T04 可并行。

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