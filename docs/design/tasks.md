# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 行右键菜单迁到 antd Dropdown
- **目标**：删除自绘 ContextMenu 浮层，7 处行右键菜单改走 antd `Dropdown` + `Menu` 的默认菜单样式，保持现有菜单项与回调不变；同步收缩 `error-text-shell` 白名单。
- **改动范围**：`packages/client/src/components/ui/context-menu.tsx`（删除）、`packages/client/src/components/entity/row-context-menu.tsx`、`packages/client/src/pages/Outline.tsx`、`packages/client/src/components/ui/context-menu.test.tsx`（替换为 RowContextMenu 等价测试）、`packages/client/src/design-discipline.test.ts`；不改其他页面行为、不改 `docs/ui/DESIGN.md`（契约已更新）。
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 全绿；7 处行右键菜单均可打开并显示「注入会话上下文 / 建立关联」，大纲树附加项（推演边界标记、设为阅读进度）行为不变，Esc/外部点击关闭菜单。
  2. 整页重载后浏览器核像素（至少覆盖大纲树与一个设定/地点列表）：菜单采用 antd 默认样式；并确认 Esc 只关菜单、不误关其他层（antd 不满足时在实现内补齐或回滚）。
  3. `git diff --numstat` 净减 > 0（预估 80–130 行）；净减 ≤ 0 或视觉/交互回归则回滚。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §12、`docs/ui/DESIGN.md` §Components `row-context-menu`

### T02 Dashboard 打开/创建 handler 收敛
- **目标**：合并 `Dashboard.tsx` 中新建/打开/浏览路径的重复 `setSubmitting / try / catch / finally` 结构，行为与文案不变，不弱化现有源码守卫。
- **改动范围**：`packages/client/src/pages/Dashboard.tsx`；不改 `packages/client/src/pages/dashboard-partitions.test.ts`。
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 全绿（含 `dashboard-partitions.test.ts` 原有字面量与顺序断言）。
  2. 新建小说/开始练习/打开路径/浏览目录四个入口的行为、错误文案与在途禁用不变。
  3. `git diff --numstat` 净减 > 0（预估 15–30 行）；净减 ≤ 0 或行为回归则回滚。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §12、`packages/client/src/pages/dashboard-partitions.test.ts`

### T03 practice sample/piece 镜像收编
- **目标**：减少 `db/queries/practice.ts` 与 `server/routes/practice.ts` 中 sample/piece 成对同形实现，保持端点行为、响应字段与落库语义不变。
- **改动范围**：`packages/db/src/queries/practice.ts`、`packages/server/src/routes/practice.ts`；不改数据库结构。
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-db test && pnpm --filter @whispering233/ai-editor-server test && pnpm lint` 全绿。
  2. `/practice` 的 sample 与 free piece 创建/读取/保存/删除与现有响应字段等价（由现有测试断言）。
  3. `git diff --numstat` 净减 > 0（预估 15–25 行）；泛型化吃掉收益或净减 ≤ 0 则回滚。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §12、`docs/api/120-api-practice.md`

### T04 server 大测试文件同文件 helper
- **目标**：在 `routes/chat.test.ts`、`routes/project.test.ts` 内抽取重复的环境搭建/错误响应构造 helper，保持每个用例的 `expect` 集合、顺序与字面量等价。
- **改动范围**：`packages/server/src/routes/chat.test.ts`、`packages/server/src/routes/project.test.ts`。
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-server test && pnpm lint` 全绿。
  2. 独立 oracle 抽查被改 helper：每个 `it` 的断言序列与状态/错误字段字面量保留，无测试被合并删除。
  3. `git diff --numstat` 净减 > 0（预估 60–100 行）；净减 ≤ 0 或断言语义变化则回滚。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §12、`docs/design/build.md`「测试装配」

### T05 client 大测试文件同文件 helper
- **目标**：在 `stores/chat.test.ts`、`chat-panel.test.tsx` 内抽取重复的 store 预置/消息构造/render 包装 helper，保持每个用例的断言集合、顺序与字面量等价。
- **改动范围**：`packages/client/src/stores/chat.test.ts`、`packages/client/src/components/chat/chat-panel.test.tsx`。
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 全绿。
  2. 独立 oracle 抽查被改 helper：每个 `it` 的断言序列与消息/提案字面量保留，无测试被合并删除。
  3. `git diff --numstat` 净减 > 0（预估 60–100 行）；净减 ≤ 0 或断言语义变化则回滚。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §12、`docs/design/build.md`「测试装配」

### T06 client api.test.ts 请求形态表化
- **目标**：只把 `lib/api.test.ts` 中同形的「调用 → 断言请求 url/method/body + 标量解析」用例收成数据表，响应字段映射与错误路径用例保持显式。
- **改动范围**：`packages/client/src/lib/api.test.ts`。
- **依赖**：无
- **验收**：
  1. 先记录合格行数与预计净减，只表化合格行；请求/响应对象与断言字面量不省略字段。
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 全绿。
  3. `git diff --numstat` 净减 > 0（预估 100–180 行）；合格行不足或净减 ≤ 0 则回滚并报告。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §12

### T07 server 残留协议 it 块表化
- **目标**：对块均 ≥12 行、仅断言 HTTP 错误信封的协议块做端点表化，每个字段（`status` / `code` / `msg` / `fields`）一行完整保留，用例名由原标题派生；不删状态/DB/文件断言。
- **改动范围**：`packages/server/src/routes/project-delete.test.ts`、`packages/server/src/routes/manuscript.test.ts`、`packages/server/src/routes/cloud-remote-books.test.ts`、`packages/server/src/routes/practice.test.ts`、`packages/server/src/routes/deduction-drafts.test.ts`、`packages/server/src/routes/deduction.test.ts`、`packages/server/src/backup.test.ts`。
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-server test && pnpm lint` 全绿。
  2. 独立 oracle 按 ≥20% 抽查逐块对照：原 `status/code/msg/fields` 与应用状态断言完整保留，无非协议块误入表。
  3. `git diff --numstat` 净减 > 0（预估 80–150 行）；净减 ≤ 0 或覆盖弱化则回滚。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §8、§12

### T08 tools 测试同形 helper 收编
- **目标**：将 `tools/src/query/manuscript.test.ts` 与 `tools/src/query/deduction.test.ts` 中逐字同形的 `seedChapterText` 收编到 `packages/tools/src/test-support/**`，遵循测试装配约束；其他同名但不同形的 helper 不合并。
- **改动范围**：`packages/tools/src/query/manuscript.test.ts`、`packages/tools/src/query/deduction.test.ts`、`packages/tools/src/test-support/**`、`docs/design/build.md`（仅当新增 test-support 模块时登记）。
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-tools test && pnpm lint` 全绿；新增模块符合 `docs/design/build.md`「测试装配」约束。
  2. 未合并 agent `makeUsage` / `assistantEntry`、server `stubDav` / `makeProject` 等同名不同形 helper。
  3. `git diff --numstat` 净减 > 0（预估 0–40 行）；若净减 ≤ 0 或需新增模块后为负则回滚不合并。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §12、`docs/design/build.md`「测试装配」

### T09 收口与实测登记
- **目标**：完成本轮全量验证并按文件清单汇总实际净减，把结果登记到 `docs/research/21-code-metrics.md` §12；若未达 837 行则停止并报告缺口、请求单独审批 P3 项。
- **改动范围**：`docs/research/21-code-metrics.md`；不改代码。
- **依赖**：T01、T02、T03、T04、T05、T06、T07、T08
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm -r --workspace-concurrency=1 test && pnpm lint` 完成；Windows 既有基线红（`webdav.integration` 12 条、`index.test` 端口 1 条）与新增红逐项记录。
  2. `git diff --numstat` 按本轮文件清单汇总净减，并在 §12 登记实际值、对比 837 行缺口与是否达标。
  3. 未达 837 时仅汇报缺口并请求审批单个 P3 项，不自行改动 P3 项。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §11、§12、`docs/design/build.md`「度量」

