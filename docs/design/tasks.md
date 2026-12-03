# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 提示词键与端点 schema（shared）

- **目标**：shared 导出 `PROMPT_KEYS` / `PromptKey` / `PROMPT_KEY_LABELS` / `MAX_PROMPT_OVERRIDE_CHARS` 与 `settingsPromptsResSchema` / `settingsPromptsPutReqSchema`；client 与 server 构建后能 import 同一份
- **改动范围**：`packages/shared/src/constants/prompt.ts`（新）、`constants/index.ts`、`types/api.ts`、`packages/shared/src/**/*.test.ts`；不改其它包
- **依赖**：无
- **验收**：
  1. `pnpm -r build` 后 `pnpm --filter @whispering233/ai-editor-shared test` 全绿
  2. 单测：三键与标签一一对应；res schema 允许 `prompts` 缺键；put schema 拒绝未知键、超长值、`enabled` 非布尔
  3. `pnpm typecheck` 全绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/20-context.md` §1.1、`docs/api/90-api-settings.md`「GET/PUT /api/v1/settings/prompts」

### T02 装配注入覆盖与提示词零插值（agent）

- **目标**：`createProjectRuntime` 接受 `promptOverrides`，装配出的 `session.systemPrompt` 在有覆盖时用覆盖文本、缺键回落内置；`DEDUCTION_KERNEL_PROMPT` 不再含数值插值，候选条数由本轮注入段给出
- **改动范围**：`packages/agent/src/runtime/{system-prompt.ts,resources.ts,project-runtime.ts}`、`packages/agent/src/index.ts`、`packages/server/src/chat-context.ts`（仅 `deductionParamsText` 补「候选条数」一行）、对应测试；不改 db / tools / client
- **依赖**：T01
- **验收**：
  1. `pnpm -r build` 后 `pnpm --filter @whispering233/ai-editor-agent test` 全绿
  2. 新单测：`promptOverrides = { novel: "OVERRIDE_TOKEN" }` 时 `session.systemPrompt` 含该 token；不传时含内置首句（`创作顾问`）；`deduction` 键只在 `purpose = "deduction"` 时生效
  3. `packages/server/src/chat-context.test.ts` 断言推演本轮参数段含 `DEDUCTION_CANDIDATES_PER_ROUND`（由常量插值）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/20-context.md` §1.1、`docs/design/70-deduction.md` §3.2/§3.4

### T03 提示词覆盖文件单源（server）

- **目标**：新增 `src/prompts-config.ts`，唯一负责路径（复用 `PI_HOME_DIR`）、宽容读（坏 JSON / `version≠1` / 类型错 → 整份回落内置并报告 invalid）、归一写（空串 / 与内置逐字相同 → 不写该键）、上限校验与原子写；读取路径可注入
- **改动范围**：`packages/server/src/prompts-config.ts`（新）+ 其测试；`packages/server/src/pi-agent-dir.ts` 仅改过时注释（「本项目唯一的本机级配置文件」）；不改路由
- **依赖**：T01
- **验收**：
  1. `pnpm -r build` 后 `pnpm --filter @whispering233/ai-editor-server test -- prompts-config` 全绿
  2. 单测覆盖：文件缺失 / 坏 JSON / `version: 2` / `enabled` 非布尔 / 某项非字符串 → 全部内置且 `fileStatus = "invalid"`（缺失为 `"missing"`）；空串与逐字相同 → 不写该键
  3. 传临时路径时不读真实 `~/.ai-editor/prompts.json`（断言 `homedir()` 无关）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/20-context.md` §1.1、`docs/design/config.md` §1

### T04 提示词端点与即时生效（server）

- **目标**：`GET /api/v1/settings/prompts` 无需打开项目即可读（内置 + 覆盖 + 来源 + `fileStatus`）；`PUT` 写盘 → 释放项目运行时，下一轮装配生效；有在途对话时 409
- **改动范围**：`packages/server/src/routes/settings.ts`、`packages/server/src/chat-runtime.ts`（`defaultRuntimeFactory` 装配前解析覆盖并传入）、`packages/server/src/prompts-config.ts`（如需导出）、对应测试；不改 client
- **依赖**：T02、T03
- **验收**：
  1. `pnpm -r build` 后 `pnpm --filter @whispering233/ai-editor-server test -- settings` 全绿
  2. 端到端单测（复用 `routes/chat.test.ts` 的 faux provider）：同一会话先发一轮并捕获请求的 `getCurrentSystemPrompt`，`PUT` 新覆盖后再发一轮，第二轮请求的 system prompt 含新覆盖文本（**若 pi 不把 sections 补丁落盘 ⇒ 改验收为「新会话生效」并把调试页文案改成「下次新会话生效」**）；无项目时 `GET` 200；在途对话 `PUT` → 409 `CHAT_BUSY`
  3. 源码守卫：`prompts-config.ts` 不 import `@whispering233/ai-editor-tools`（覆盖不得影响工具注册）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/api/90-api-settings.md`「GET/PUT /api/v1/settings/prompts」、`docs/design/20-context.md` §1.1

### T05 调试页与提示词卡（client）

- **目标**：`#/debug` 渲染「提示词」卡：`Segmented` 三项、只读态（内置 / 覆盖）与编辑态、「自定义 / 编辑 / 恢复默认 / 查看内置原文」、来源徽标与字数、超限就地报错、保存 toast「下一轮对话生效」；草稿脏态注册离开守卫
- **改动范围**：`packages/client/src/pages/Debug.tsx`（新）、`packages/client/src/components/debug/prompt-override-card.tsx`（新）、`packages/client/src/lib/api.ts`、相关测试；不改导航与路由
- **依赖**：T01、T04
- **验收**：
  1. `pnpm -r build` 后 `pnpm --filter @whispering233/ai-editor-client test -- debug` 全绿
  2. 组件测试：未覆盖时只读且「自定义」可点；进编辑态后未改动时「保存」禁用；超限显示 `FieldError` 且不清空输入；「恢复默认」只在只读态出现
  3. 源码/行为断言：注册 `useUnsavedGuard`（dirty 时离开页面先确认）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md` `debug-page`、`docs/design/20-context.md` §1.1

### T06 导航入口与路由登记（client）

- **目标**：左栏底部区出现「调试模式」（顺序：立即备份 → 同步云端 → 设置 → 调试模式 → 主题），点击进 `#/debug`；小说与练习工作区都可达，无项目时按钮不禁用
- **改动范围**：`packages/client/src/components/nav/NavRail.tsx`、`packages/client/src/main.tsx`、`packages/client/src/hooks/use-route.ts`、`packages/client/src/lib/workspace-route-guard.ts` 与其测试；不改页面内容
- **依赖**：T05
- **验收**：
  1. `pnpm -r build` 后 `pnpm --filter @whispering233/ai-editor-client test` 全绿（含更新后的 `PRACTICE_ALLOWED_SEGMENTS` 断言）
  2. `parseHashRoute("#/debug")` 不回退；`workspaceRedirectPath("practice", route)` 对 `#/debug` 返回 `null`
  3. 导航按钮走 `leaveTo()`（源码断言）且无项目时 `disabled` 不为真
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md` `debug-page` / `sidebar`、`docs/design/60-practice.md` §9「路由守卫」
