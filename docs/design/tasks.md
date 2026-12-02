# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

本轮口径 = **零对外契约变更的治理批**（不含用户体验修复与结构重构）。执行顺序按下方排列串行（`packages/client/src` 内多张卡改动范围有交集）。

### T02 注释守卫三条规则

- **目标**：`§三位数`、合同文档批次代号、错误面裸卡签名 三类回归会被测试拦下
- **改动范围**：`packages/client/src/comment-ledger.test.ts`、`packages/client/src/design-discipline.test.ts`；不改生产代码
- **依赖**：无（T01 已完成清零）
- **验收**：
  1. `comment-ledger.test.ts` 新规则能命中注入样本（自检用例），且现有仓库 0 命中
  2. 合同文档扫描规则只覆盖 `卡 N` / `S<n>.<m>` / `G<n>` / `F<n>`（`backlog.md` 除外），`H4` / `H22` / Amazon `S3` 不误伤
  3. 错误面裸卡规则钉 `rounded-md border border-border p-4 text-sm text-muted-foreground`（改完即 0，零白名单）
  4. `pnpm --filter @whispering233/ai-editor-client test` 绿
- **回滚**：`git revert <sha>`；纯测试改动，无数据迁移
- **参考**：`docs/ui/DESIGN.md` §Components `error-banner`、`AGENTS.md`「代码注释不写行号引用」

### T03 `field` 组件收口 22 处表单标签

- **目标**：「标签在上」的 22 处表单字段获得 `label`↔控件 的程序化关联（`htmlFor`/`id`），像素零变化
- **改动范围**：新建 `packages/client/src/components/ui/field.tsx`；`character-detail.tsx`、`create-character-dialog.tsx`、`pages/EntityDetail.tsx`、`pages/HookPanel.tsx`、`pages/OutlineDetail.tsx`、`pages/Timeline.tsx`、`pages/TimelineDetail.tsx`；`pages/Deduction.tsx` 两处局部常量；`docs/ui/DESIGN.md` §Components 新增 `field` 条目
- **依赖**：无
- **验收**：
  1. `grep -rc 'mb-1 text-sm font-medium text-foreground' packages/client/src` 只剩 **2**（「自定义字段」两个小标题，保留并在卡内说明为何不套 `field`）
  2. 每个 `<Field id>` 对应的控件带同值 `id`，且 `id` 在单页内唯一（循环内用 `f.key` 命名空间；档案 tab 与只读 tab 不得撞）
  3. 只读详情网格的「label 左置 64px」形态未被改动
  4. `DESIGN.md` 的 `field` 条目与组件**同一个 commit** 落地（不得文档先行指向不存在的文件）
  5. `pnpm -r build` + `pnpm typecheck` + `pnpm lint` + client test 绿；浏览器核「新建人物 / 伏笔新建 / 时间轴事件」三个弹窗像素
- **回滚**：`git revert <sha>`；纯 markup + 新组件，无数据迁移
- **参考**：`docs/ui/DESIGN.md` §Components `field-error` / `input` / `section-card`

### T04 六处裸卡收口

- **目标**：5 处错误面走 `ErrorBanner`、1 处状态预览走 `SectionCard`
- **改动范围**：`components/character/character-detail.tsx`、`components/entity/setting-rail.tsx`、`pages/EntityDetail.tsx`、`pages/Outline.tsx`、`pages/TimelineDetail.tsx`、`components/delta/compute-preview.tsx`
- **依赖**：T03（同改 `character-detail` / `EntityDetail` / `TimelineDetail` 三个文件）
- **验收**：
  1. `grep -rc 'rounded-md border border-border p-4 text-sm text-muted-foreground'` = 0
  2. 5 处的「网络不可用 / 通用失败」两分支文案与重试行为不变；外边距仍由调用点传
  3. `compute-preview.tsx:90` 换成 `<SectionCard title={…}>`，手写 `<h2>` 删除；同文件「状态冲突」警示块（`error-banner.tsx` 文件头登记的非成员）未被改动
  4. 像素核这 5 个页面 + 状态预览块；`pnpm typecheck` + client test 绿
- **回滚**：`git revert <sha>`
- **参考**：`components/ui/error-banner.tsx` 文件头（布局与「非成员」清单）

### T05 `hairline-soft` token 与 18 处分隔线

- **目标**：列表行分隔用 `{colors.hairline-soft}` 的真值，不再用 `/70` `/50` 手工近似
- **改动范围**：`packages/client/src/index.css`（`@theme inline` 加 `--color-hairline-soft: var(--ant-color-split)`）、18 处 `divide-y divide-border*`（9 裸 + 8 `/70` + 1 `/50`）、`docs/ui/DESIGN.md` §Colors 的 Hairline Soft 行
- **依赖**：T04（同改 `TimelineDetail` / `Trash` 等文件）
- **验收**：
  1. `grep -rc 'divide-border/70\|divide-border/50'` = 0；新类 `divide-hairline-soft` 有 18 处消费者
  2. token、18 处消费者、DESIGN 那句禁令**同一个 commit**（`dead-token` 守卫要求声明即有消费者，先加 token 会直接红）
  3. 「列表行 → soft / 结构分割 → border」的逐点判定写进 commit body
  4. `dead-token` 守卫绿；深浅两态核 3 个列表页像素
- **回滚**：`git revert <sha>`
- **参考**：`docs/ui/DESIGN.md` §Colors 描边三层、§Components `data-row`

### T06 `Select` 最小宽内联改类

- **目标**：8 处 `style={{ minWidth }}` 改 `min-w-*`（`Select` 根不注入宽度，类可用）
- **改动范围**：`pages/EntityList.tsx`、`components/entity/relations-view.tsx`、`components/settings/auto-backup-panel.tsx`、`components/settings/runtime-params-panel.tsx`
- **依赖**：T05（同改 `relations-view` / `auto-backup-panel`）
- **验收**：
  1. 8 处 `style` 消失、`min-w-36` / `min-w-[140px]` 就位
  2. `antd-root-override` 守卫绿（`Select` 不在禁项表）；像素核 3 处
  3. `pnpm typecheck` + client test 绿
- **回滚**：`git revert <sha>`
- **参考**：`docs/ui/DESIGN.md` §Known Gaps（`Input` / `InputNumber` / `Select` 的注入差异）

### T07 `cascadeSoftDeleteRelations` 下沉

- **目标**：软删级联唯一实现进 `db/queries/trash.ts`，路由与启动补标共用
- **改动范围**：`packages/db/src/queries/trash.ts`、`packages/server/src/routes/outline.ts`、`packages/server/src/consistency.ts` + 对应测试
- **依赖**：无
- **验收**：
  1. `grep -n 'db.prepare' packages/server/src/routes/outline.ts packages/server/src/consistency.ts` = 0
  2. 两处调用同一导出（与 `cascadeRestore` / `cascadePurge` 同文件）
  3. `pnpm --filter @whispering233/ai-editor-db test` + `--filter @whispering233/ai-editor-server test` 绿；软删→恢复→清空端到端断言不变
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`AGENTS.md`「查询层统一经 `queryDb`」、`packages/db/src/queries/trash.ts`

### T08 路由挂载与 kind 探针同源

- **目标**：挂载表与守卫探针表不再手抄，`hook` / `proposal` / `deduction` 三组补齐
- **改动范围**：新建 `packages/server/src/mounts.ts`、`packages/server/src/index.ts`、`packages/server/src/routes/kind-guard.test.ts`（`smoke.test.ts` 若也镜像则同改）
- **依赖**：无
- **验收**：
  1. `mounts.ts` **只**声明 `{ path, routes, kind }`（探针数据留在测试里，生产模块不带夹具）
  2. 测试断言「每个 `kind` 组都有对应探针」→ 12/12（含 `practice` 的反向守卫）
  3. `pnpm --filter @whispering233/ai-editor-server test` 绿
- **回滚**：`git revert <sha>`
- **参考**：`docs/design/backlog.md` §服务端工程「路由挂载 + kind 守卫清单被手抄 3 份」

### T09 `requireJson` 单源

- **目标**：两份 JSON 列 500 兜底合成一份，文案统一
- **改动范围**：`packages/server/src/json-body.ts`、`routes/deduction.ts`、`routes/deduction-drafts.ts`
- **依赖**：无
- **验收**：
  1. 两文件各删本地实现、改 import（不引入 route→route 依赖）
  2. 500 文案统一为 `` `${label} 损坏（非 JSON 对象）: ${id}` ``（含空格）
  3. `pnpm --filter @whispering233/ai-editor-server test` 绿
- **回滚**：`git revert <sha>`；唯一可见变化 = 内部 500 文案多一个空格
- **参考**：`packages/server/src/json-body.ts` 文件头（请求解析唯一入口）

### T10 `workspace.ts` 抽取

- **目标**：书架 / 工作区目录能力有归属模块，`cloud.ts` 不再从 `project.ts` 借
- **改动范围**：新建 `packages/server/src/workspace.ts`、`routes/project.ts`、`routes/cloud.ts`
- **依赖**：无
- **验收**：
  1. `grep -n 'from "./project.js"' packages/server/src/routes/cloud.ts` = 0
  2. `project.ts` 行数下降且 `GET /project/list` 行为不变（含坏 `project.json` 的现有语义）
  3. `pnpm --filter @whispering233/ai-editor-server test` 全绿（含 `project-delete` / `cloud`）
- **回滚**：`git revert <sha>`
- **参考**：`docs/design/backlog.md` §服务端工程「书架 / 工作区目录能力没有归属模块」