# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 工具家族与报告契约（shared）

- **目标**：`toolFamilyOf` 对每个工具名给出**唯一**家族（由既有清单派生），报告常量与三个响应 schema 可从 shared 导入
- **改动范围**：`packages/shared/src/constants/tool.ts`、`packages/shared/src/constants/context-report.ts`（新）、`packages/shared/src/types/api.ts`、`packages/shared/src/constants/index.ts`；不改其它包
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-shared test` 全绿，新增用例断言：家族两两互斥、`TOOL_NAMES` 全覆盖、执行类工具归 `executor`、未知名归 `other`
  2. 源码守卫：`toolFamilyOf` 的函数体只引用既有清单常量（不得内联工具名字面量）
  3. `pnpm typecheck` 绿
- **回滚**：`git revert <sha>`；纯常量与类型，无数据迁移
- **参考**：`docs/design/20-context.md` §2.2、`docs/api/160-api-context.md`

### T02 会话报告与按会话类型读取（agent）

- **目标**：对给定会话返回报告（三层字数 / 按轮 / 压缩 / `lastRequest`）与四类全文；会话读写可按 `chat` / `deduction` 定位；会话清单字段与聊天路由共用同一实现
- **改动范围**：`packages/agent/src/runtime/sessions.ts`、`usage.ts`、`context-report.ts`（新）、`packages/server/src/routes/chat.ts`（只把私有投影换成 agent 的实现）；不新增路由
- **依赖**：T01
- **验收**：
  1. `pnpm -r build` 后 `pnpm --filter @whispering233/ai-editor-agent test` 与 `pnpm --filter @whispering233/ai-editor-server test` 全绿；`GET /chat/sessions` 行为不变
  2. 新增用例覆盖：压缩会话按压缩后计、`leading` 与 `other` 桶、「三层字符和 = 前缀 + Σ 各轮」、图片计张不计数、`system.available=false`、usage 不在投影时整项省略、`CONTEXT_REPORT_MAX_TURNS` 只截断行不改合计、四类全文与 `truncated`
  3. `grep` 确认 server 里没有第二份「input+cacheRead+cacheWrite」
- **回滚**：`git revert <sha>`；只读投影，无数据迁移
- **参考**：`docs/design/20-context.md` §2.2、`docs/api/160-api-context.md`

### T03 /context 路由组（server）

- **目标**：三个只读端点可用；`/:type` 只认 `chat` | `deduction`；无项目 409、未命中 404
- **改动范围**：`packages/server/src/routes/context.ts`（新）、`packages/server/src/routes/context.test.ts`（新）、`packages/server/src/mounts.ts`；不改客户端
- **依赖**：T02
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-server test` 全绿（`kind-guard` 探针自动覆盖新组）
  2. 用例覆盖：无项目 409、非法 type 400、未知 id 404、全文 key 未命中 404、推演会话从 `sessions/deduction` 读到、响应经 `okParsed` 校验
  3. 起服务后三个端点各返回一次 200（含一次推演会话）
- **回滚**：`git revert <sha>`；只读端点，无数据迁移
- **参考**：`docs/api/160-api-context.md`、`docs/design/20-context.md` §2.2

### T04 调试页「会话上下文」卡（client）

- **目标**：调试页出现该卡：选择器（两组）+ 摘要行 + 三段字符占比条 + 三个默认收起的折叠组 + 行内全文；无项目 / 无会话 / 失败三态正确
- **改动范围**：`packages/client/src/lib/api.ts`、`lib/context-report.ts`（新）、`components/debug/*`、`pages/Debug.tsx`、对应测试；不改服务端
- **依赖**：T03
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；新增 `renderToString` 用例覆盖：收起态、占比条分段、展开全文、`available=false` 一行、409 走空态、失败走 `ErrorBanner`
  2. `pnpm typecheck` / `pnpm lint` 绿；`design-discipline` 与 `antd-tokens` 用例不变红
  3. 浏览器实测（单个 ui-verifier 子代理）：选会话 → 展开工具全文 → 复制 → 切推演会话；无项目时是空态不是错误条
- **回滚**：`git revert <sha>`；纯客户端
- **参考**：`docs/ui/DESIGN.md` `context-inspector`、`docs/api/160-api-context.md`

### T05 收尾（CHANGELOG 与残留清理）

- **目标**：用户可见变更进 `CHANGELOG.md` 的 `### Added`；源码与 backlog 里没有「第二批」这类过程措辞
- **改动范围**：`CHANGELOG.md`、`docs/design/tasks.md`（清卡）；不改代码
- **依赖**：T04
- **验收**：
  1. `rg "第二批" packages docs/design/backlog.md` 无命中
  2. `pnpm -r build` / `pnpm typecheck` / `pnpm lint` / `pnpm -r test` 全绿（既有 Windows 红除外，见 `backlog.md`「开发环境」）
- **回滚**：`git revert <sha>`
- **参考**：`docs/design/backlog.md`「工具声明不可配」

下一批候选从 `docs/design/backlog.md` 取；排期时按 `AGENTS.md`「任务卡片规则」补全六字段（目标 / 改动范围 / 依赖 / 验收 / 回滚 / 参考）并分配编号（从 `T01` 起，已删编号不复用）。
