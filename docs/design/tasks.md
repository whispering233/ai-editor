# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

### T01 聊天状态与流收尾去重
- **目标**：`stores/chat.ts` 中重复的流消息收尾与 session reset 字段只保留一处实现，`ChatPanel` 两份同形 `resolveNames` effect 合为一处，现有状态复位与 SSE 行为不变
- **改动范围**：`packages/client/src/stores/chat.ts`、`packages/client/src/components/chat/ChatPanel.tsx`；不改测试文件与数据库结构
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 全绿，`stores/chat.test.ts` 与 `chat-panel.test.tsx` 全部通过
  2. 既有 SSE 流结束 / 超时 / 错误 / 停止路径对 `thinkingStreaming` 与 session 重置字段的复位行为不变
  3. 该卡文件 `git diff --numstat` 净减 > 0；≤0 回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md` §Components `save-status`、`docs/design/30-agent-loop.md`、`docs/api/80-api-chat.md`

### T02 rail 层配置与设定树局部去重
- **目标**：三份 `use-*-rail` 的重复配置收成工厂，`setting-rail.tsx` 局部空态 / `inlineInput` 重复段合并；全部导出名、常量、localStorage key 与默认宽度不变
- **改动范围**：`packages/client/src/hooks/use-persisted-rail.ts`、`packages/client/src/hooks/use-outline-rail.ts`、`packages/client/src/hooks/use-setting-rail.ts`、`packages/client/src/hooks/use-deduction-rail.ts`、对应 `*.test.ts`、`packages/client/src/components/entity/setting-rail.tsx`；不改数据库结构
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 全绿，四份 rail 测试通过
  2. 构建后整页重载浏览器核对大纲 / 设定页 rail 宽度、收起态与空态无视觉回归
  3. 该卡文件 `git diff --numstat` 净减 > 0；≤0 回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md` `outline-page` / `setting-page` / `deduction-page`、`docs/design/config.md`

### T03 大纲与设定四态详情壳收编
- **目标**：`Outline.tsx` / `SettingWorkbench.tsx` 中四段同形 `PanelHeader + section/div` 详情壳共用一处实现，页头几何与 `insetClassName` 不变
- **改动范围**：`packages/client/src/pages/Outline.tsx`、`packages/client/src/pages/SettingWorkbench.tsx`（必要时新增同目录局部组件）、相关 `*.test.tsx`；不改数据库结构
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 全绿
  2. 构建后整页重载浏览器核对大纲 / 设定详情及空态像素无回归（`PanelHeader` 选中与操作区不变）
  3. 该卡文件 `git diff --numstat` 净减 > 0；≤0 回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md` §Layout「工作台子栏页头」、`outline-page`、`setting-page`

### T04 db 行映射与测试装配收编
- **目标**：`db/queries/practice.ts` 与 `delta.ts` 的同形行映射段去重；db 测试中重复的 fixture / `tempDb + beforeEach` 样板收敛到既有 `src/test-support`，断言与数据不变
- **改动范围**：`packages/db/src/queries/practice.ts`、`packages/db/src/queries/delta.ts`、`packages/db/src/test-support/**`、`packages/db/src/**/*.test.ts` 中同形 fixture/setup 所在文件、`docs/design/build.md`（test-support 登记）；不改数据库结构
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-db test && pnpm lint` 全绿
  2. 新增 / 扩展的 test-support 导出满足每文件 ≤80 行、每导出 ≤2 参数、无布尔 / 枚举分流、不以 `use` 开头，且已登记 `docs/design/build.md`
  3. 该卡文件 `git diff --numstat` 净减 > 0；≤0 回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」

### T05 server 大纲 fixture 收编
- **目标**：server 路由测试中逐字 / 同形的大纲 fixture 收敛到既有 `test-support/outline.ts`，断言顺序与数据不变；不合并 FakeDav
- **改动范围**：`packages/server/src/test-support/outline.ts`、`packages/server/src/test-support/index.ts`、`packages/server/src/routes/{relation,project,chat,annotation,deduction-drafts,diagnostics,delta,proposal}.test.ts` 中同形大纲 fixture、`docs/design/build.md`（test-support 登记）；不动 `cloud-remote-books.test.ts` / `project-delete.test.ts` 的 FakeDav；不改数据库结构
- **依赖**：T04（共用 `docs/design/build.md` 登记文件，串行）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-server test && pnpm lint` 全绿
  2. 每个改动测试的原始 `expect` 序列与语义等价；新 test-support 导出符合 `build.md` 约束并已登记
  3. 该卡文件 `git diff --numstat` 净减 > 0；≤0 回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」「度量」

### T06 tools 大纲种子 helper 收编
- **目标**：tools 测试中多份 `seedOutlineTree` / append 章同形副本收敛到 `test-support/outline.ts` 数据驱动构造器，保留各测试形状差异与断言
- **改动范围**：`packages/tools/src/test-support/outline.ts`、`packages/tools/src/**/*.test.ts` 中含 `seedOutlineTree` 本地副本的文件、`docs/design/build.md`（新增模块时登记）；不改数据库结构
- **依赖**：T05（共用 `docs/design/build.md` 登记文件，串行）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-tools test && pnpm lint` 全绿
  2. 每个被替换 fixture 的 id / children / deleted / updated_at 形状与原数据等价；新 test-support 符合 `build.md` 约束并已登记
  3. 该卡文件 `git diff --numstat` 净减 > 0；≤0 回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」「度量」

### T07 client 同文件测试 helper 收编
- **目标**：client 测试中同文件重复块提为局部 helper，不新建 client `test-support`，每个 `expect` 集合与语义不变
- **改动范围**：`packages/client/src/pages/writing.test.tsx`、`packages/client/src/lib/reference-source.test.ts`、`packages/client/src/stores/chat.test.ts`、`packages/client/src/hooks/use-sse.test.ts`、`packages/client/src/lib/back-guard.test.ts`、`packages/client/src/stores/project.test.ts`、`packages/client/src/lib/deduction.test.ts`、`packages/client/src/lib/writing.test.ts`；不改其他文件
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 全绿
  2. 同一 `it` 的 `expect` 序列等价，未新增注释与 test-support 文件
  3. 该卡文件 `git diff --numstat` 净减 > 0；≤0 回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「度量」「测试装配（test-support）」

### T08 client 参数化表化
- **目标**：client 测试中净收益为正的同文件参数化簇改为数据表，保留每行标题与期望值列
- **改动范围**：`packages/client/src/**/*.test.ts(x)` 中建卡前复测净≥8 的同文件簇；排除 free / practice、setting-rail / EntityDetail / TimelineDetail、`lib/manuscript.test.ts` 相关测试；不改其他文件
- **依赖**：T07（同 test 文件，串行）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 全绿
  2. 逐块独立 oracle 核对原 `it` 标题派生、输入与期望序列等价；DAMP 数据（断言本体）留在用例内
  3. 该卡文件 `git diff --numstat` 净减 > 0；≤0 回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「度量」

### T09 非 client 参数化表化
- **目标**：tools / agent / server / desktop 测试中净≥8 的同形参数化簇改为数据表，保留断言完整性
- **改动范围**：`packages/tools/src/**/*.test.ts`、`packages/agent/src/**/*.test.ts`、`packages/server/src/**/*.test.ts`、`packages/desktop/src/**/*.test.ts` 中建卡前复测净≥8 的簇；不改其他文件
- **依赖**：T05、T06（同测试文件与 fixture 范围，串行）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-tools test && pnpm --filter @whispering233/ai-editor-agent test && pnpm --filter @whispering233/ai-editor-server test && pnpm --filter ai-editor-desktop test && pnpm lint` 全绿
  2. 逐块独立 oracle 核对每个 `it` 的标题派生、输入与期望序列等价；不把用例内断言数据搬进共享 harness
  3. 该卡文件 `git diff --numstat` 净减 > 0；≤0 回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「度量」「测试装配（test-support）」

### T10 server 纯协议 it 块条件表化
- **目标**：仅对同端点聚簇且扣表壳 / import 后净减为正的纯协议 `it` 块合表，`status` / `code` / `msg` / `fields` 断言一字段一行完整保留
- **改动范围**：`packages/server/src/routes/{chat,chat-completion,outline,webdav,settings}.test.ts` 中建卡前复测≥12 行的纯协议块（以复测为准）；不改生产代码
- **依赖**：T09（同 server 路由测试文件，串行）
- **验收**：
  1. 改前按文件实测净行；仅净 > 0 且同端点聚簇的块合并，否则该文件不动并在汇报中说明
  2. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-server test && pnpm lint` 全绿；独立 oracle 逐块核对四字段断言完整
  3. 该卡文件 `git diff --numstat` 净减 > 0；≤0 回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「度量」

### T11 Popover 与可搜索下拉迁 antd
- **目标**：删除自绘 `searchable-select.tsx` / `parent-setting-select.tsx`，`popover.tsx` 改为 antd `Popover` 薄包装并补 Esc 关闭；`setting-rail` / `EntityDetail` / `TimelineDetail` 调用点改用 antd `Select` / `Popover`，保留 Esc 关闭、空值 /「全部」语义、防抖、失败重试与在途保护
- **改动范围**：`packages/client/src/components/ui/popover.tsx`、`packages/client/src/components/ui/searchable-select.tsx`（及 `.test.ts`）、`packages/client/src/components/entity/parent-setting-select.tsx`、`packages/client/src/components/entity/setting-rail.tsx`、`packages/client/src/pages/EntityDetail.tsx`、`packages/client/src/pages/TimelineDetail.tsx`、`packages/client/src/lib/manuscript.ts`（`OVERLAY_SELECTOR` 补 `.ant-select-dropdown`）、`packages/client/src/lib/manuscript.test.ts`、相关测试；如需同步 `docs/ui/DESIGN.md`
- **依赖**：T02（同改 `setting-rail.tsx`，串行）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 全绿；涉及的 antd 6.6.2 prop 以安装类型为准（`notFoundContent` / `popupRender` 等）
  2. 构建后整页重载浏览器核对：迁移的 Popover / Select 打开与 Esc 关闭、空值 /「全部」清除、异步搜索防抖与失败重试可用；弹窗 + 迁移 Popover 同开时按一次 Esc 只关最顶层
  3. 该卡文件 `git diff --numstat` 净减 > 0；≤0 回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md` §Components「分层原则」与 `dialog` 的 Esc 口径、`deduction-page`

### T12 FreeDetail 与 PracticeDetail 共享实现
- **目标**：`FreeDetail` / `PracticeDetail` 共用同一实现骨架，保持 `#/practice/:sampleId` 与 `#/free/:pieceId` 两条路由、导航入口、文案与各自状态语义不变
- **改动范围**：`packages/client/src/pages/FreeDetail.tsx`、`packages/client/src/pages/PracticeDetail.tsx`（必要时新增同目录共享实现文件）、`pages/free*.test.tsx` / `pages/practice*.test.tsx`、`pages/practice-pages.test.tsx`；不改 `main.tsx` 与路由守卫常量
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 全绿；断言集合与语义等价（含 practice-pages 守卫）
  2. 构建后整页重载浏览器核对两页标题、字段、保存 / 点评与删除确认交互无回归
  3. 该卡文件 `git diff --numstat` 净减 > 0；≤0 回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/60-practice.md`、`docs/ui/DESIGN.md` §文风练习区（练习工作区）

### T13 练习创建对话框收敛
- **目标**：`create-piece-dialog` / `create-sample-dialog` 共用字段与提交壳，保留各自字段 schema、校验、文案与在途不可关
- **改动范围**：`packages/client/src/components/practice/create-piece-dialog.tsx`、`packages/client/src/components/practice/create-sample-dialog.tsx`、对应 `*.test.tsx`；不改数据库结构
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 全绿
  2. 构建后整页重载浏览器核对两创建弹窗字段、提交态与关闭行为无视觉回归
  3. 该卡文件 `git diff --numstat` 净减 > 0；≤0 回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/60-practice.md`、`docs/ui/DESIGN.md` §文风练习区

### T14 详情页加载与保存骨架收编
- **目标**：`EntityDetail` / `TimelineDetail` / `character-detail` 的加载、404、保存、报错骨架共用实现，字段语义与 dirty 判定不变
- **改动范围**：`packages/client/src/pages/EntityDetail.tsx`、`packages/client/src/pages/TimelineDetail.tsx`、`packages/client/src/components/character/character-detail.tsx`、相关测试；不改数据库结构
- **依赖**：T11（同改 `EntityDetail.tsx` / `TimelineDetail.tsx`，串行）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 全绿
  2. 构建后整页重载浏览器核对三类详情页加载 / 404 / 保存 / 报错与未保存守卫无回归
  3. 该卡文件 `git diff --numstat` 净减 > 0；≤0 回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md` §Components `save-status` / `error-banner` / `skeleton-block`

### T15 HookPanel 与时间轴表单状态收编
- **目标**：`HookPanel` / `Timeline` / `TimelineDetail` 创建·编辑对话框状态与提交同形段合并，重复失败 toast / reset 收一处，文案与守卫不变
- **改动范围**：`packages/client/src/pages/HookPanel.tsx`、`packages/client/src/pages/Timeline.tsx`、`packages/client/src/pages/TimelineDetail.tsx`、`packages/client/src/pages/hook-panel.test.tsx`、时间轴相关测试；不改数据库结构
- **依赖**：T14（同改 `TimelineDetail.tsx`，串行）
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 全绿
  2. 构建后整页重载浏览器核对伏笔 / 时间点 / 时间轴详情编辑保存与失败恢复无回归
  3. 该卡文件 `git diff --numstat` 净减 > 0；≤0 回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md` §Components `save-status` / `error-banner` / `dialog`

### T16 设置页配置文件卡片状态收编
- **目标**：设置页三张配置文件卡片的 loading / load-failed / parse-failed 状态与读取 / 保存骨架合并，错误文案与 config 快照比对、未保存登记不变
- **改动范围**：`packages/client/src/components/settings/models-providers-panel.tsx`、`packages/client/src/components/settings/runtime-params-panel.tsx`、`packages/client/src/components/settings/search-key-panel.tsx`、对应 `*.test.tsx`；不改数据库结构
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm --filter @whispering233/ai-editor-client test && pnpm lint` 全绿
  2. 构建后整页重载浏览器核对三张卡片加载 / 错误态与未保存守卫无回归
  3. 该卡文件 `git diff --numstat` 净减 > 0；≤0 回滚
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md` §设置页、`docs/design/config.md`

### T17 收口验证与测试装配登记
- **目标**：全量串行验证通过、test-support 登记与源码一致，并汇总本轮净减（临时任务卡收口；不改生产逻辑）
- **改动范围**：`docs/design/build.md`（仅在 test-support 模块 / 导出登记需校订时）；不改 `packages/*/src` 逻辑、不改数据库结构
- **依赖**：T01–T16
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 全绿；`pnpm -r --workspace-concurrency=1 test` 通过（Windows 既有平台基线红逐项记录，不新增失败）
  2. 已完成的 UI 卡均按 `build.md` 要求 `pnpm -r build` 后整页重载浏览器核对；`docs/design/build.md` 与实际 `test-support` 导出一致
  3. 汇总 `git diff --numstat <起始 sha>..HEAD -- 'packages/*/src/**'` 净减并与各卡汇报一致
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「测试装配（test-support）」「度量」「本地开发」
