# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

本批 = **章正文行内补全**（设计见 `docs/design/90-inline-completion.md`）。串行拆分，T01 是硬前提（运行时池单槽会让补全掐掉在途聊天）。

### T01 运行时池多槽与在途流分层登记
- **目标**：同一项目内聊天流与补全流可同时在途；新建一路不中止另一路、不清空未确认提案；切项目仍一次性释放全部槽。附一份「两个 AgentSession 并发 `prompt()` 可行」的实测记录。
- **改动范围**：`packages/server/src/chat-runtime.ts`、`packages/server/src/routes/settings.ts`（守卫口径）、对应 `*.test.ts`、`docs/research/11-inline-completion.md`（新建，T08 追加到同一文件）；不改 `routes/chat.ts`、不改 `packages/agent/**`
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-server test` 绿，新增用例覆盖：两路在途各自完整、互不中止；一路在途时新建另一路不 `clear()` 提案仓
  2. 切项目后无残留槽（断言所有槽均已释放）
  3. `docs/research/11-inline-completion.md` 有真凭据手工冒烟记录：两路并发文本不交叉、`disposeProjectRuntime()` 行为可预期
- **回滚**：`git revert <sha>`；无数据迁移。若验收 3 证明并发不安全，则本卡结论改为「回退单锁」并同步改 `90-inline-completion.md` §7
- **参考**：`docs/design/90-inline-completion.md#7-与聊天流的关系锁拆两层`

### T02 shared：常量、补全上下文 schema、第 4 份提示词键、会话类型
- **目标**：`context.completion` 可被 shared schema 校验；六个常量单源就位；`completion` 成为第 4 个提示词键与第 3 种上下文会话类型。
- **改动范围**：`packages/shared/src/constants/{inline-suggestion,prompt,context-report}.ts`、`packages/shared/src/types/api.ts`、对应 `*.test.ts`；不改其它包
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-shared test` 绿；`PROMPT_KEYS` / `CONTEXT_SESSION_TYPES` 的键集断言已含 `completion`
  2. 六个常量各有断言锁定字面值（改值必须同时改设计文档）
  3. `chatSendReqSchema` 用例：`completion` 带 `chapter_id` + 空串 `before_cursor` 通过；超 `INLINE_SUGGESTION_BEFORE_CHARS` 被拒（400 语义）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/90-inline-completion.md#8-常量数值单源--shared-constantsinline-suggestionts`、`docs/api/80-api-chat.md`

### T03 agent：第 4 份内核提示词、零工具白名单、补全会话目录
- **目标**：`purpose = "completion"` 能装配出「COMPLETION_KERNEL_PROMPT + 空工具列表 + `sessions/completion/`」的运行时；前缀逐字节稳定（同一项目两次装配完全相同）。
- **改动范围**：`packages/agent/src/runtime/{system-prompt,tools,paths,sessions,project-runtime}.ts`、`packages/agent/src/index.ts`、对应 `*.test.ts`；不改 server / client
- **依赖**：T02
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-agent test` 绿；新增用例：`createCustomTools({ includeTools: [] })` 返回空数组，且不传 `includeTools` 时工具集合与本次改动前**逐项相同**（白名单与既有三层过滤正交）
  2. 装配快照：`purpose = "completion"` 的 system prompt 与工具声明两次装配逐字节相同；且**不含**「不生成正文」那句（断言「不得复用小说版」）
  3. `sessionDirOf(root, "completion")` 落在 `<root>/sessions/completion/`，且 `listProjectSessions(root, "chat")` 不包含它
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/90-inline-completion.md#3-提示词与装配`、`docs/design/20-context.md#1-提示词三层注入`

### T04 server：`context.completion` 端点分支与注入段
- **目标**：`POST /chat` 带 `context.completion` 时走一次性补全会话并下发合规文本；注入段按文档口径拼装（含本章出场实体名录）；调试页能按 `completion` 类型读到该会话报告。
- **改动范围**：`packages/server/src/routes/chat.ts`、`packages/server/src/routes/context.ts`、`packages/server/src/inline-completion.ts`（新建）、对应 `*.test.ts`；不改 `chat-runtime.ts`（T01 已改）、不改 client
- **依赖**：T01、T03
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-server test` 绿；新增用例覆盖：注入段包含章摘要 / 上章结尾 / 实体名录，且**不含**光标之后的正文
  2. 下行文本恒合规：输入一段含换行 / 超长的模型输出，响应文本不跨段且 ≤ `MAX_INLINE_SUGGESTION_CHARS`
  3. `GET /api/v1/context/sessions` 的 `completion` 组返回本次会话；`GET /context/sessions/completion/:id` 200
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/90-inline-completion.md#2-上下文送什么不送什么`、`docs/api/160-api-context.md`

### T05 编辑器灰字能力（假数据，不接模型）
- **目标**：光标处能出现灰字、`Tab` 插入、`Esc` 丢弃、IME 组合态不抢键、灰字不进文档；一次接受 = 一个 undo step。全部用写死的假文本验证。
- **改动范围**：`packages/client/package.json`（新增 prosemirror 两个精确版本依赖）、`packages/client/src/components/blocknote/{inline-suggestion.ts（新建）,document-editor.tsx,blocknote.css}`、`packages/client/src/index.css`、对应 `*.test.ts(x)`
- **依赖**：T02（读常量）
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` + `pnpm typecheck` 绿；`pnpm -r build` 后浏览器实测（子代理）：灰字只在有假数据时抢占 `Tab`，无假数据时 `Tab` 仍是缩进；`Esc` 丢弃；`Ctrl+Z` 一次撤销整段
  2. 中文输入法组合态（`isComposing`）期间灰字不出现、`Tab` 不被抢
  3. 灰度对比：灰字与正文在默认 / 米黄 / 暖灰三种纸底上肉眼可分；保存后刷新页面灰字不残留（说明未进文档）
- **回滚**：`git revert <sha>`；无数据迁移（新增依赖随 revert 一并移除）
- **参考**：`docs/design/90-inline-completion.md#6-编辑器装饰层`、`docs/ui/DESIGN.md#components`（`inline-suggestion`）

### T06 手动链路端到端
- **目标**：`Ctrl/Cmd + Enter` 在章正文里发起补全，灰字流式增长，`Tab` 落笔并走既有自动保存 / 冲突 / 字数链路；失败可见但不打断输入。
- **改动范围**：`packages/client/src/lib/inline-suggestion.ts`（新建）、`packages/client/src/components/manuscript/chapter-editor.tsx`、对应 `*.test.ts`
- **依赖**：T04、T05
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 绿；纯函数用例：段落截断（含换行 / 超长 / 空串）、尾部重叠去重、格式清洗
  2. 浏览器实测（子代理，最多 3 个章 × 每次 2 次触发）：有模型凭据时出灰字并可 Tab 接受；无凭据时一次 toast 且开关不被关掉；切章后旧灰字不残留
  3. 接受后：章字数增加、`Ctrl+S` 保存成功、当日码字增量**不含**这次插入
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/90-inline-completion.md#4-输出与止损`、`#5-触发与节流`

### T07 自动触发与两个开关
- **目标**：页头两个滑动开关（补全 / 自动，默认关、后者依赖前者）生效；自动模式在光标停顿时按阈值出现、按冷却与位置规则节流；专注模式下自动暂停、手动可用。
- **改动范围**：`packages/client/src/hooks/use-inline-suggestion-prefs.ts`（新建）、`packages/client/src/lib/inline-suggestion-trigger.ts`（新建）、`packages/client/src/components/manuscript/chapter-editor.tsx`、`packages/client/src/components/blocknote/command-help.tsx`、对应 `*.test.ts(x)`（与 T06 同文件，**必须串行**）
- **依赖**：T06
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 绿；触发判据用例矩阵：开关组合 / 专注模式 / 选区非折叠 / IME / 同一位置第二次 / 冷却未到 / Esc 后位置未变 —— 逐一断言
  2. 浏览器实测（子代理）：两开关位置在「上一章」左侧且默认关；打开后开关立即生效（不刷新、光标不丢）；关掉后灰字消失且 `Tab` 恢复缩进
  3. `Esc` 语义：有灰字时只丢灰字不退专注；无灰字时退出专注
- **回滚**：`git revert <sha>`；无数据迁移（本机偏好 key 可残留，读侧宽容）
- **参考**：`docs/design/90-inline-completion.md#5-触发与节流`、`docs/ui/DESIGN.md#components`（`inline-suggestion`）

### T08 离线评测脚本与研究结论
- **目标**：一条命令跑完「1 本书 × 12 样本 × 2 臂」并产出对比表；据此给出 C 臂（带只读工具）是否值得做成设置项开关的结论。
- **改动范围**：`scripts/eval-inline-completion.mjs`（新建）、`docs/research/11-inline-completion.md`；不改 `packages/**`
- **依赖**：T06
- **验收**：
  1. `--capture` 能在本机一本书上取 12 处快照并落到 `test-project/` 或临时目录（**不写进仓库**）；`--run` 完成 ≤ 24 次调用并输出 markdown 表
  2. 表含：首字延迟 / 总耗时 / 输入输出 token / 成本 / 四条自动判据（跨段 · 超限 · 尾部重复 · 格式洁净度）/ 人工分列
  3. `docs/research/11-inline-completion.md` 有结论段（C 臂去留 + `INLINE_SUGGESTION_AUTO_COOLDOWN_MS` 的建议值）
- **回滚**：`git revert <sha>`；无数据迁移（脚本与报告都是新增文件）
- **参考**：`docs/design/90-inline-completion.md#9-评测与调优闭环`

### T09 收尾：CHANGELOG 与文档一致性
- **目标**：用户可见变更进 `CHANGELOG.md`（`[Unreleased]` 的 Highlights 一句话说明「AI 补全默认关闭、按 Tab 才落笔」）；`AGENTS.md` 与实现逐条对上（四份提示词 / 两个开关例外 / 六个常量）。
- **改动范围**：`CHANGELOG.md`、`AGENTS.md`、`docs/design/backlog.md`（迁移已由 T08 决定去留的条目）；不改 `packages/**`
- **依赖**：T07、T08
- **验收**：
  1. `CHANGELOG.md` 的 `[Unreleased]` 有该功能条目，且不含任务卡编号
  2. 逐条核对 `AGENTS.md` 新增约束与代码一致（不一致的以代码为准改文档），核对记录写在交付说明里
  3. 仓库根 `pnpm lint` + `pnpm typecheck` + `pnpm -r test` 绿（已知 Windows 本机红不算基线，见 `backlog.md`「开发环境」）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`CHANGELOG.md` 头部格式说明、`AGENTS.md`「代码级硬约束」
