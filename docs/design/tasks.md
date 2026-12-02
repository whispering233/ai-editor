# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 antd 属性守卫扩到 InputNumber 并修复 7 处宽度
- **目标**：小说分析「配置」tab 的 6 个数字输入框 = 卡片内容宽；码字统计页「每日目标」框 = 128px；同类回退由测试拦住
- **改动范围**：`packages/client/src/design-discipline.test.ts`、`components/analysis/analysis-config-panel.tsx`、`components/stats/goal-card.tsx`、`AGENTS.md`（追加守卫路径）；不改服务端、不改 `docs/`
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test design-discipline` 绿，自检含**不对称**断言：`<InputNumber className="w-full">` 命中、`<Input className="w-full">` 放过
  2. `pnpm -r build` 后浏览器**整页重载**：`#/analysis` → 配置 tab 六个框铺满卡片内容宽；`#/stats` 每日目标框 128px
  3. `pnpm typecheck` 绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md` §Known Gaps「`InputNumber` 的宽度只能走 `style`」

### T02 响应自检守卫 + 7 处改用 okParsed
- **目标**：`packages/server/src` 内不存在绕过 `okParsed` 的响应构造；响应契约不符一律 500
- **改动范围**：`packages/server/src/routes/project.ts`、`packages/server/src/routes/settings.ts`、新增 `packages/server/src/response-contract.test.ts`、`AGENTS.md`（追加守卫路径）；不改 `shared`
- **依赖**：T01（同改 `AGENTS.md`）
- **验收**：
  1. 守卫扫 `server/src`（排除 `*.test.ts`）：`ResSchema.(parse|safeParse)` 零命中（唯一允许 = `middleware/error.ts` 的 `okParsed` 内部）
  2. `pnpm --filter @whispering233/ai-editor-server test` 绿
  3. 7 处响应体字段与改前逐字一致（四个端点：`/project/agents` GET+PUT、`/settings/llm`、`/settings/pi/dir` GET+PUT、`/settings/config-file` GET+PUT）
- **回滚**：`git revert <sha>`；唯一行为变化 = 契约不符时 400 → 500
- **参考**：`AGENTS.md`「响应自检唯一实现 = `okParsed`」、`middleware/error.ts`

### T03 注释禁行号守卫（代码侧）+ 10 处清理
- **目标**：`packages/**/src` 非测试文件的注释零行号引用，指向已删除 `doc/api/endpoints.md` 的 9 条死引用消失
- **改动范围**：新增 `packages/client/src/comment-ledger.test.ts`；`client/src/lib/api.ts`（9 处）、`client/src/components/AntdProvider.tsx`（1 处）、`AGENTS.md`（追加守卫路径）
- **依赖**：T02
- **验收**：
  1. 守卫绿：扫描面 = `packages/**/src` 且排除 `*.test.ts(x)`，守卫自身注释白名单
  2. `grep -rn '第 *[0-9]\+ *行\|\.ts:[0-9]\+' packages/*/src --include='*.ts' --include='*.tsx' | grep -v '\.test\.'` 为 0
  3. `AntdProvider.tsx` 那处改成上游符号名（保留 provenance，不删 upstream 指路）
- **回滚**：`git revert <sha>`
- **参考**：`AGENTS.md`「代码注释不写行号引用」

### T04 backlog 行号引用清理 + 守卫扩到该文件
- **目标**：`docs/design/backlog.md` 零 `file:line`（24 行 / 66 处），守卫**只对该文件**生效
- **改动范围**：`docs/design/backlog.md`、`packages/client/src/comment-ledger.test.ts`
- **依赖**：T03（同文件）
- **验收**：
  1. 守卫绿；`grep -c '\.\(ts\|tsx\|cts\|mjs\|css\):[0-9]\+' docs/design/backlog.md` 为 0
  2. 抽 10 处确认语义未丢；其中 4 类必须**改写成语义描述**而非空删：行号本身作论据的（已清死映射的漂移实录，按「docs 不留历史实现记录」整句删）、无名 JSX 分支（改成区块描述）、扫描面外的字面量（改成「`index.css` 的 FOUC 兜底色」）
- **回滚**：`git revert <sha>`
- **参考**：同上

### T05 knip 一次性扫描 + 清死码
- **目标**：knip 首扫清单里「报警 + 人工确认 + build/typecheck/测试通过」三者同时成立的死导出清零；配置与脚本落地但不进 CI
- **改动范围**：根 `package.json`、`knip.json`、`packages/{shared,client,server,tools,agent}/src/**`、`docs/design/backlog.md`（删已完成的 knip 条目）；**保留** `shared/src/utils/mapping.ts` 的 4 个活映射（`mapRowToEntity` / `mapRowToDelta` / `mapOutlineFileToTree` / `mapProjectFileToConfig`）及其断言，只删 test-only 的 6 个导出：`snakeToCamelKey` / `camelToSnakeKey` / `mapEntityToRow` / `mapRowToRelation` / `mapTreeToOutlineFile` / `mapConfigToProjectFile`
- **依赖**：T04
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint && pnpm -r test` 全绿
  2. knip 剩余告警每条有白名单或「判定保留」记录（不留无解释的剩余）；`shared/utils/index.ts` 是 `export *` 桶，按首扫真实清单定删除项
  3. `git status` 干净，无 `.bak` / 临时脚本
- **回滚**：`git revert <sha>`（纯删码，无数据迁移）
- **参考**：`DESIGN.md` §Rejected 的 `knip` 行、`backlog.md`「引入 knip」条目
