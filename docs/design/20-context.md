# 上下文与提示词详细设计

> **本文档职责**：回答「提示词分几层、项目规则从哪来、上下文预算归谁管、占用条与会话用量口径是什么」——注入分层、压缩与截断、AGENTS.md 通道的约束与理由。
> 端点契约见 `docs/api/10-api-project.md`（AGENTS.md 读写）与 `docs/api/80-api-chat.md`（SSE）；循环语义见 `30-agent-loop.md`。

## 1. 提示词三层注入

最终 system prompt = 三层拼接，**编辑者与来源各不相同，注入逻辑保持分层，不搞双通道漂移**（拼装结果还会被 pi 随会话落盘一份快照——那是 transcript 重放用的，**不是编辑通道**，见下方不变式）：

| 层 | 编辑者 | 来源（编辑处） | 注入方式 |
| :--- | :--- | :--- | :--- |
| 内核提示词 | 开发者 | 代码固定（agent 包常量，**按工作区类型分叉**：小说版 / 练习版） | pi resource loader 的 `systemPrompt` → 作为 `customPrompt` 主体 |
| 项目设定 | 用户 | 项目目录 **AGENTS.md（唯一来源）** | pi 的 `<project_context>` / `<project_instructions path="...">` 段（数据源被显式覆盖为**仅项目根 AGENTS.md**） |
| 临时指令 | 用户 | 不落盘 | 聊天框消息（不单独设字段） |

**不变式**：

- 项目设定只有 AGENTS.md 一个通道（`project.json` 的 `prompt` 字段已废弃，见 §4）。
- **会话文件里的提示词快照不是编辑通道**（pi 0.86 起）：pi 把拼装结果作为会话首条 system 消息 entry 落盘（结构化 `sections`：`preamble` / `project_context` / `cwd`，加上 `toolsAdded` 的工具声明），续聊与分支导航按 transcript 重放；改提示词仍只改上表两个来源（代码常量 / 项目根 AGENTS.md），**不需要**迁移或改写存量会话（下一次请求即以新值为准）。
- **不做祖先目录与全局搜索**：pi 默认会向上遍历父目录的 AGENTS.md 并读取 pi 配置目录（缺省 `~/.ai-editor/pi-agent/`）里的 `AGENTS.md`；本仓用 `agentsFilesOverride` 把数据源替换为「项目根 AGENTS.md 唯一文件」，避免把创作根之外的规则悄悄注进对话。
- **内核提示词按工作区类型分叉（2026-10）**：小说工作区与练习工作区的内核提示词是**两份常量**（同层同源，仍只由开发者编辑，随 `00-master-design.md` 一起评审）；项目设定与临时指令两层不变。工作区类型还决定工具集（按工具定义的 `scope` 过滤，见 `../api/tool-calling.md`）——非小说工作区不注册小说工具与提案工具。
- **第三份内核提示词：剧情推演（2026-11）**：推演生成走**一次性会话**（每轮一个，见 `70-deduction.md` §3.1），它用的是第三份常量 `DEDUCTION_KERNEL_PROMPT`（与 `KERNEL_PROMPT` / `PRACTICE_KERNEL_PROMPT` 同层并列维护），并且**工具面收窄为「自动权限全量 + 一个提交工具」**（不注册任何提案工具）。这份提示词与工具面的**共同前提是逐字节稳定**——改它的一个字、或改工具注册顺序，都会让每一轮都付一次缓存 miss（见 `70-deduction.md` §3.3）。
- **推演的注入段（2026-11）**：只在 `context.deduction` 存在时由服务端拼进本轮消息——起点章（章号 · 标题 · 摘要）、起点所在卷的邻近骨架、标记边界（数量与相邻区间章数；明细走工具）、本轮参数、上游链（起点在副大纲里时）。**不注入正文、不注入全书章清单**。
- **不启用** pi 的技能（skills）与提示词模板：本项目工具集固定，技能清单只会增加不可见的状态来源。

## 2. 上下文分层与预算

不把整个世界塞进 prompt。分层如下，**预算与裁剪归 pi 管**：

| 层 | 内容 | 预算与超限行为 |
| :--- | :--- | :--- |
| 系统指令 | 内核提示词 + 项目设定 | 固定预算；超限仅记录不裁剪（用户内容不可裁） |
| 对话历史 | 由 pi 自动压缩管理（阈值 + 溢出两种触发） | 压缩参数归 pi settings：`reserveTokens` **只控制压缩开始时机**（摘要输出长度用模型输出上限，pi 1.4.0 起；分支摘要的历史选取预算仍用该值），`keepRecentTokens` 语义不变；压缩摘要 + 保留最近轮次作为新上下文起点 |
| 工具结果 | AI 按需拉取（工具调用） | 单条上限 = `TOOL_RESULT_MAX_TOKENS`（agent 包常量，按外部网页正文规模设定：`fetch_content` 一次抓取要尽量完整）；超限截断 + 结构化提示，**不终止对话** |
| 聚焦上下文 | 请求携带的 focus（当前视图实体/节点/**推演节点集合**/**练习样本或自由练习篇**/**剧情推演参数**） | 由前端决定注入内容（推演节点集合只发布尔标记 `focus_deduction`，由服务端现读 `project.json` 展开；练习侧只发 `practice_sample_id` / `practice_free_piece_id`，由服务端现读展开），作为本轮消息的一部分；不做单独预算 |

**不变式**：

- **估算口径归 pi**：token 估算（分级字符启发式）与「最近一次真实 usage 为基线、其后消息按估算补齐」的策略由 pi 实现；本仓不再自建估算器与滑动窗口裁剪。
- **压缩落盘**：压缩摘要作为会话文件的 compaction entry 持久化，恢复时按「摘要 + 保留起点」重建——压缩结果可审计、可回溯。
- **截断必须显式告知**：工具结果截断时返回内容注明「已截断 + 提示缩小范围」；分页 / 列表类工具以 `truncated` + `next_offset`（或文本内嵌续读 offset）给出续读路径——静默截断会让模型基于残缺数据继续推理，只告知不给续读则等于让模型放弃。
- **正文只读、按需拉取（2026-09）**：聚焦章时只注入「章标题 + 计划摘要 `summary` + 实际摘要 `data.result_summary`（有且非空才注入）+ 正文前 `FOCUS_CHAPTER_EXCERPT_CHARS` 字符（显式标注「节选」）」，完整正文由模型调只读工具按 `offset`/`max_chars`（缺省 `DEFAULT_TEXT_PAGE_CHARS`、上限 `MAX_TEXT_PAGE_CHARS`——**与练习文本分页同一对常量**，预算单源）分页拉取，截断时告知续读起点。**不做整章自动入上下文、不做全书正文预载**——正文预算与对话历史共享同一个上下文窗口，预载会挤掉推理空间。
- **占用条口径**：前端占用段数据 = pi `getContextUsage()`（`percent` / `tokens` / `contextWindow`），随 `turn_end` / `agent_end` 帧下发；**不再是「历史预算 + 各层之和」的自算分母**（旧口径下 1M 窗口占比永远是假指标）。**`tokens` / `percent` 可为 `null`**（压缩后到下一次模型响应之间占用未知）：帧照发，UI 渲染为 `? · 窗口` ——「未知」与「空」必须可区分。账目类指标（累计 tokens / 缓存 / 成本 / 速度）的口径见 §2.1。
- **推演节点集合的注入段（2026-09）**：只在大纲组页面（`#/outline` / `#/outline/:nodeId`）且项目存在推演节点时由悬浮「问 AI」触发，注入三段短文本——① 口径说明（单标记 = 开放式发散；多标记 = 相邻标记之间的剧情线探讨；明细可用 `get_deduction_marks` 获取）② **有序标记清单**（每标记一行：角色 · 章号 · 标题）③ **相邻区间摘要**（每段一行：跨越章数 · 已写章数）。**不注入**章摘要、区间内中间章清单与正文（正文按既定口径走只读工具分页拉取；区间明细走工具）——推演段只回答「作者把推演边界画在哪」，不预载剧情内容。
- **练习的注入段（2026-10）**：练习工作区触发点评 / 出题时，客户端只发 `context.practice_sample_id`（仿写）或 `context.practice_free_piece_id`（自由练习点评 / 出题），服务端现读展开注入——**只给事实**：仿写 = 样本 id + 作家名 + 作品名 + 片段说明；自由练习 = 篇 id + 作家名 + 题目 + 写作要求；**范文 / 稿件 / 风格说明不进 prompt**，由四个只读工具（`get_practice_sample` / `get_practice_draft` / `get_free_draft` / `get_style_notes`）按 `offset`/`max_chars`（缺省 `DEFAULT_TEXT_PAGE_CHARS`、上限 `MAX_TEXT_PAGE_CHARS`）分页拉取。**「点评必须走提交工具 / 出题必须走提交工具」这类指令语义唯一出处 = 练习内核提示词常量**（`PRACTICE_KERNEL_PROMPT`）——注入段不复述，否则 = 第二事实源。**不接受客户端传入的任何文本**（否则是任意上下文注入）。口径见 `60-practice.md` §8。

## 2.1 会话用量观测口径（状态栏）

状态栏（`docs/ui/DESIGN.md` `session-status-bar`）的数字**全部由服务端算好下发**：

- **服务端唯一实现点**：累计用量 = agent 包 `sessionUsage(entries)`（口径 = pi `AgentSession.getSessionStats()`：assistant 消息 + `toolResult.usage` + `compaction` / `branch_summary` 的 usage + 独立 `usage` 条目（cache warming）四类累加），命中率与订阅布尔同在此处算；速度 = agent 包 `createSpeedMeter()`。**客户端不累加、不计时、不复算分母**（UI 只做格式化与优先级隐藏）。
- **下发面**：`turn_end` / `agent_end` 帧带 `usage`；assistant 的 `message_end` 帧带 `speed`；`GET /chat/sessions/:id/messages` 带 `usage`（形状见 `docs/api/80-api-chat.md` §会话用量字段）。
- **命中率 = `cacheRead / (input + cacheRead + cacheWrite)`**：会话累计口径（不是「最近一条」），分母为 0 时省略该字段而**不是**报 0%。
- **成本是账目不是账单**：pi 按模型目录价格累加；模型无价格配置 → 恒 0（UI 隐藏该项）；订阅制凭据 → 数值仅为估算，UI 标「订阅 · 估算」。订阅判定用**末条 assistant 消息的 provider**（历史会话中途换过模型也按当时那家算，不用「当前设置里的模型」），谓词 = pi `ModelRuntime.isUsingSubscription()`（OAuth 且该家 `auth.oauth.isSubscription`）**或** API-key 认证的订阅家 `kimi-coding`；**不用 `isUsingOAuth`**（它把 openrouter / radius 这类「OAuth 但按量计费」的家也算进来，会把真实账单标成估算）。
- **速度 = 解码速度**：首个流式增量 → `message_end`；区间起点**刻意避开首字延迟与排队**（否则同一模型的速度会随网络抖动）；分子 = 该条消息的 `usage.output`（含思考 token）。守卫（任一命中即不下发）：无增量到达（非流式回退）/ `output <= 0` / 时长小于最小时长常量 / `stopReason` 为 `error` · `aborted`。**只报最近一轮**：不做实时估算（需自建 chars→token 估算 = 第二套口径）、不做会话平均。
- **历史会话只回账目，不回占用百分比**：pi 的 `getContextUsage()` 建在 `estimateContextTokens(当前上下文消息)` 上，而该函数**未导出** ⇒ 历史重建等于复刻一套估算口径，故不做。历史会话的占用段按「窗口已知 / 占用未知」渲染（`? · 窗口`）：窗口由**服务端**在历史响应里带上（取当前激活模型目录，与 `/settings/llm` 同一条解析；无模型 → 省略该键 ⇒ 整段隐藏），占用百分比不重建；速度同理无值（时序不落盘）。

## 3. 提示词落点

- 内核提示词是**产品定位的代码化**（「AI 是创作顾问不是代笔」、只基于结构化数据提建议、不生成正文；**正文与参考资料可读、但绝不改写**——写入工具在工具面上根本不存在）——改它等于改产品行为，需随 `00-master-design.md` 一起评审。
- 领域工具的说明（每个工具的用途、参数语义）随工具定义走（TypeBox schema 的 `description`），不写进系统提示词——一处定义一处维护。
- 项目设定（AGENTS.md）**不参与工具选择**：工具集固定，AGENTS.md 只影响分析口径与语言。
- **练习版内核提示词（2026-10）**：只服务练习工作区——要点是「你是写作陪练，不是代笔」：只做维度对照与诊断、必须经提交工具产出点评卡、**不改写用户稿件**（工具面也不允许）。它与小说版提示词并列维护（同一常量模块），不是运行时可配内容；引用校验的字段分源口径见 `60-practice.md` §6，本条不复述。

## 4. 项目规则文件 AGENTS.md

项目目录 **AGENTS.md** 是**唯一**持久化上下文通道，取代原 project.json `prompt` 字段：

- **自动迁移**：打开项目时若 `prompt` 存在且无 AGENTS.md → 自动迁移写入 AGENTS.md（内容原样，一次迁移后 prompt 不再使用；幂等，失败不阻塞打开、下次重试）。
- **注入**：system prompt 的项目设定段数据源 = AGENTS.md 文件内容（pi `<project_instructions>` 包装）。
- **编辑通道**：设置页直编（GET/PUT `/project/agents`，原子写）+ 用户可在文件管理器中直接编辑（web 读取 mtime 检测外部修改，提示刷新/重新加载）。
- **为什么**：AGENTS.md 是社区广泛接受的「项目规则」惯例，可见、可版本化；prompt 字段藏于 project.json 不可见不可控。
