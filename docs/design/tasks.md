# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 实体词典与匹配下沉 shared
- **目标**：`buildEntityDictionary` / `findEntityMatches` / `compareCodeUnit` 单源到 shared；server 的分析、人物提及、行内补全行为不变（既有测试全绿）。
- **改动范围**：`packages/shared/src/utils/entity-dictionary.ts`（新，含 `findEntityMatches`）、`packages/shared/src/utils/compare.ts`（新）、`packages/shared/src/utils/index.ts`、`packages/shared/src/constants/entity.ts`（`DICTIONARY_ENTITY_TYPES`）、`packages/server/src/analysis/dictionary.ts` / `order.ts`（删除或改 re-export）、`packages/server/src/analysis/{aggregate,tokenize}.ts`、`packages/server/src/{mentions,inline-completion}.ts`、`packages/server/src/routes/analysis.ts`、上述模块的测试。不改 client / UI / DB。
- **依赖**：无。
- **验收**：
  1. `pnpm -r build && pnpm typecheck` 绿；shared 新增测试覆盖最长优先、ASCII 边界、alias、空词典、`findEntityMatches` 连续两次结果相等且 `matcher.lastIndex === 0`。
  2. `pnpm --filter @whispering233/ai-editor-shared test` 与 `pnpm --filter @whispering233/ai-editor-server exec vitest run src/mentions.test.ts src/analysis/tokenize.test.ts src/analysis/aggregate.test.ts` 全绿（既有行为锁）。
  3. 变异探针：把 ASCII 边界判定改坏、把 `findEntityMatches` 改用 `exec` 循环，至少各红一次；恢复后绿。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/96-entity-highlight.md` §3、`docs/design/80-text-analysis.md` §3.2。

### T02 全量实体名录端点
- **目标**：`GET /api/v1/entity/directory` 返回未软删三类全量条目（无 200 上限），含 alias 与摘要（地点摘要补 `description`）；`/directory` 先于 `/:type` 注册。
- **改动范围**：`packages/db/src/queries/entity.ts` + 测试；`packages/shared/src/types/api.ts` / `types/entity.ts`（`EntityDirectoryItem` 与 schema 组合）；`packages/server/src/routes/entity.ts` + `entity.test.ts`；`packages/client/src/lib/api.ts`（`getEntityDirectory` + 类型）；`docs/api/30-api-entity.md` / `00-api-index.md` 仅在契约有偏差时同步。不改 UI。
- **依赖**：T01（shared `DICTIONARY_ENTITY_TYPES` / barrel）。
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-db test` 与 `pnpm --filter @whispering233/ai-editor-server exec vitest run src/routes/entity.test.ts` 全绿；新增用例：> `MAX_ENTITY_LIST_LIMIT` 仍返回全量、软删不出现、alias、地点 `summary.description`、`/entity/location` 仍返回列表形状（路由正反）。
  2. `pnpm -r build && pnpm typecheck` 绿；`getEntityDirectory` 返回类型与 shared schema 同形，`okParsed` 不因缺字段 500。
  3. 变异探针：把 `/directory` 路由移到 `/:type` 之后（或删掉）→ 路由测试红；恢复后绿。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/api/30-api-entity.md`「GET /api/v1/entity/directory」、`docs/design/96-entity-highlight.md` §2。

### T03 实体高亮装饰层与开关
- **目标**：写作页正文三类实体名显示点状下划线（不落文档、不计字数）；页头第三个「实体」开关可关（关闭不拉名录、不画装饰）；名录 hook 挂 `Writing.tsx` 页面层（挂载首拉 + 数据变更刷新）。
- **改动范围**：`packages/client/src/components/blocknote/entity-marks.ts`（新）、`document-editor.tsx`、`packages/client/src/hooks/use-entity-directory.ts`（新）、`packages/client/src/hooks/use-entity-highlight-prefs.ts`（新）、`packages/client/src/lib/entity-highlight.ts`（词 → 实体映射纯函数，新）、`pages/Writing.tsx`、`components/manuscript/chapter-editor.tsx`、`components/blocknote/blocknote.css`、相关测试。不改 shared / server / db。
- **依赖**：T01、T02。
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；新增测试覆盖：偏好读写（缺省开 / 坏值回落）、词 → 实体映射、名录 hook 挂载首拉 + 数据版本刷新、`Decoration.inline` / `data-entity-id` / 不写 `tr` 的源码断言、开关关闭时 `set([])` 且不发请求。
  2. `pnpm -r build && pnpm typecheck && pnpm lint` 绿（client dist 重建）。
  3. 变异探针：删掉 `data-entity-id`、把开关关闭分支改成仍拉名录，各红一次；恢复后绿。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/96-entity-highlight.md` §4 / §6 / §8、`docs/ui/DESIGN.md` `writing-page`。

### T04 实体悬停卡与浏览器核对
- **目标**：悬停实体名显示档案卡（类型 / 名字 / 别名 / 摘要 / 「查看档案」），位置由纯函数 clamp；链接到达对应详情页；浏览器核对通过。
- **改动范围**：`packages/client/src/components/manuscript/entity-hover-card.tsx`（新）、`packages/client/src/lib/entity-card.ts`（新，位置 + 摘要纯函数）、`components/manuscript/chapter-editor.tsx`（卡片状态 / 鼠标宽限 / 关闭时机）、相关测试。不改 shared / server / db / 名录端点。
- **依赖**：T03。
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；新增测试覆盖 `entityCardPosition` 下翻 / 上翻 / 左 clamp / 右 clamp、三类摘要派生、链接 = `entityDetailPath`、关闭时机（纯函数 / 源码）。
  2. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`ui-verifier` 在 1 本书 / 1 章（`ch-s01`，主会话临时插 3 条实体：温河清 / 符纹 / 无相塔）核对：三类点状下划线可见、悬停卡字段与链接、「查看档案」到达详情、关闭开关后下划线消失且悬停无卡、console 0 error、窄列页头不溢出（记录实测列宽 / actions 宽）；核对后清理夹具。
  3. 变异探针：把卡片位置 clamp 改坏、把开关关闭仍渲染卡片，测试或 UI 核对红一次。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/96-entity-highlight.md` §5 / §9、`docs/ui/DESIGN.md` `writing-page`。
