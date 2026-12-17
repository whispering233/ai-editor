# 上下文与提示词详细设计

> **本文档职责**：回答「提示词分几层、项目规则从哪来、上下文预算归谁管、占用条与会话用量口径是什么」——注入分层、压缩与截断、AGENTS.md 通道的约束与理由。
> 端点契约见 `docs/api/10-api-project.md`（AGENTS.md 读写）与 `docs/api/80-api-chat.md`（SSE）；循环语义见 `30-agent-loop.md`。

## 1. 提示词三层注入

最终 system prompt = 三层拼接，**编辑者与来源各不相同，注入逻辑保持分层，不搞双通道漂移**（拼装结果还会被 pi 随会话落盘一份快照——那是 transcript 重放用的，**不是编辑通道**，见下方不变式）：

| 层 | 编辑者 | 来源（编辑处） | 注入方式 |
| :--- | :--- | :--- | :--- |
| 内核提示词 | 开发者（内置）/ 用户（可整份覆盖） | 内置 = agent 包常量（**按工作区类型 + 会话用途两根轴分叉**：小说版 / 练习版 / 推演版 / 补全版）；覆盖 = 这本书自己的 `prompts.json`（书级，随书走，见 §1.1） | pi resource loader 的 `systemPrompt` → 作为 `customPrompt` 主体 |
| 项目设定 | 用户 | 项目根 **AGENTS.md**（规则，唯一来源）+ `project.json` 的 **`logline`**（一句话主线）/ **`premise`**（故事前提）（2026-12） | 规则 → pi 的 `<project_context>` / `<project_instructions path="...">` 段（数据源被显式覆盖为**仅项目根 AGENTS.md**）；故事字段 → **追加在内核提示词之后**（按 logline → premise 固定次序，独立段，不经 `agentsFilesOverride`；`storyConcept` 不进提示） |
| 临时指令 | 用户 | 不落盘 | 聊天框消息（不单独设字段） |

**不变式**：

- 项目设定有且只有**两个**通道（见 §4）：① 项目规则 `AGENTS.md`（经 pi 的项目设定段）；② 书级故事元信息（`project.json` 的 `logline` / `premise`，作为 `preamble` 段的追加文本；`storyConcept` **不进提示**，只属作者自用）。**除这两个之外不得再开第三个**——新增「想塞进 system prompt 的书内文本」必须先改本节。
- **会话文件里的提示词快照不是编辑通道**（pi 0.86 起）：pi 把拼装结果作为会话首条 system 消息 entry 落盘（结构化 `sections`：`preamble` / `project_context` / `cwd`，加上 `toolsAdded` 的工具声明），续聊与分支导航按 transcript 重放；改提示词仍只改上表两个来源（内置常量与项目根 `prompts.json` / 项目根 AGENTS.md），**不需要**迁移或改写存量会话（下一次请求即以新值为准）。
- **不做祖先目录与全局搜索**：pi 默认会向上遍历父目录的 AGENTS.md 并读取 pi 配置目录（缺省 `~/.ai-editor/pi-agent/`）里的 `AGENTS.md`；本仓用 `agentsFilesOverride` 把数据源替换为「项目根 AGENTS.md 唯一文件」，避免把创作根之外的规则悄悄注进对话。
- **内核提示词按工作区类型分叉（2026-10）**：小说工作区与练习工作区的内核提示词是**两份常量**（同层同源；内置版只由开发者编辑、随 `00-master-design.md` 一起评审，可被项目根 `prompts.json` 整份替换，见 §1.1）；项目设定与临时指令两层不变。工作区类型还决定工具集（按工具定义的 `scope` 过滤，见 `../api/tool-calling.md`）——非小说工作区不注册小说工具与提案工具。
- **第三份内核提示词：剧情推演（2026-11）**：推演生成走**一次性会话**（每轮一个，见 `70-deduction.md` §3.1），它用的是第三份常量 `DEDUCTION_KERNEL_PROMPT`（与 `KERNEL_PROMPT` / `PRACTICE_KERNEL_PROMPT` 同层并列维护），并且**工具面收窄为「自动权限全量 + 一个提交工具」**（不注册任何提案工具）。这份提示词与工具面的**共同前提是逐字节稳定**——改它的一个字、或改工具注册顺序，都会让每一轮都付一次缓存 miss（见 `70-deduction.md` §3.3）。
- **推演的注入段（2026-11）**：只在 `context.deduction` 存在时由服务端拼进本轮消息——起点（章号 · 标题 · 摘要；卷起点给卷号 · 卷名 · 卷首/卷末）、起点所在卷的邻近骨架、本轮参数（含故事前提 `premise`）、上游链（起点在副大纲里时；卷起点没有上游链）。**不注入正文、不注入全书章清单、不注入推演边界**——边界是讨论阶段的事实，要约束生成就写进 `params.goal` / `params.forbidden`。
- **第四份内核提示词：行内补全（2026-12）**：章正文的行内提议走**一次性会话**（每次一个新会话，见 `90-inline-completion.md` §3），用第四份常量 `COMPLETION_KERNEL_PROMPT`（与前三份同层并列）。**必须单独一份、不复用小说版**：后者行为准则第 1 条逐字写着「不生成正文……绝不改写正文」，与本轮任务直接相反。它的**工具面恒为空**（显式白名单 `includeTools: []`，不靠提示词约束）——同样是为了前缀短，工具声明是输入成本的大头。
- **行内补全的注入段（2026-12）**：`context.completion` 存在时注入——光标前正文（**全仓唯一接受客户端文本的上下文入参**：只进本轮 user 消息、不进 system prompt、不作为项目事实）+ 章计划/实际摘要 + 章结构字段 + 上一章结尾 + 本章出场实体名录（复用分析内核的实体词典，见 `80-text-analysis.md` §2）。**不注入光标之后的正文、全书章清单、实体档案与伏笔**（口径与理由见 `90-inline-completion.md` §2）。
- **推演筹备注入段（2026-12）**：`context.deduction_prep` 存在时注入一段固定说明——还没有大纲时先讨论故事前提 / 主角欲望 / 前三章走向；不写正文、不急着建大纲。它不读项目数据、不写推演三表；讨论是普通聊天会话（进聊天列表），生成轮次仍走一次性会话（不进列表）。**生命周期 = 推演页零大纲空态的页内常驻 focus**（同 `focus_deduction` 的设置方式）：离开推演页 / 出现可见卷或可见章 / 用户关闭 focus 小条即撤销；期间每条消息都带该焦点。
- **不启用** pi 的技能（skills）与提示词模板：本项目工具集固定，技能清单只会增加不可见的状态来源。

### 1.1 提示词覆盖（2026-12，书级文件）

四份内核提示词都是**内置值 + 可选整份覆盖**。内置值仍是代码常量（产品定位的代码化，随 `00-master-design.md` 评审）；覆盖值来自**这本书自己的**可选文件 `<工作区>/prompts.json`，**只影响 system prompt 文本，不影响工具注册**——「AI 不写正文」是工具面的结构性边界（`00-master-design.md`「正文边界」），改提示词动不了它（行内补全例外的边界见 `90-inline-completion.md`）。

**载体**：`<工作区>/prompts.json`（与 `AGENTS.md` 同款**可选项目文件**：存在才进备份 / 导出 / 云端包，恢复 / 导入 / 云拉取按**严格镜像**——包内没有该条目即删本机这份）。字段契约见 `../db/40-db-files.md`「`prompts.json` 书级提示词覆盖」。

**层级 = 两层：本书覆盖 > 内置**。覆盖是**逐键**的（缺键 = 用内置）。**本机级覆盖已退役**：`~/.ai-editor/prompts.json` 不再读入装配、没有任何生效面，也不再是编辑对象；它只作**一次性导入来源**——调试页把其中本书适用的键填进编辑草稿（见下「编辑入口」），文件本身不删、不写任何「已迁移」标记。

**结构**（`version` 供将来演进；未知键忽略）：

| 键 | 类型 | 缺省 | 说明 |
| :--- | :--- | :--- | :--- |
| `version` | number | `1` | 格式版本；**不是 1 → 整份忽略**（同 invalid） |
| `enabled` | boolean | `true` | `false` = **本书忽略覆盖但保留文本**（调试 A/B 用）；非布尔 → 整份忽略 |
| `prompts.novel` / `prompts.practice` / `prompts.deduction` / `prompts.completion` | string | 无 | 覆盖文本；只认该书**适用**的键（越界键读侧忽略、写侧 400） |

**不变式**：

- **可选覆盖，不是物化**：缺键 / 空串 / 全空白 = 用内置；坏 JSON、顶层非对象、`prompts` 非对象、某项非字符串、`version` 非 1 → **整份忽略**并在调试页报警（不静默用半份）。坏文件**不阻塞开书**——它是可选数据，不是 `project.json` 那种「坏了就开不了书」的身份文件（这也是它独立成文件、不塞进 `project.json` 的理由）。
- **适用键范围按工作区类型收窄**：适用键集 = shared `PROMPT_KEYS_BY_KIND`（小说书 = 小说 / 剧情推演 / 行内补全；练习书 = 练习）。**写侧**出现越界键 → 400（客户端 bug 早暴露）；**读侧**遇到越界键 → 忽略（手编 / 旧文件都不炸）。
- **键 → 提示词的单源映射**：`(kind, purpose) → PromptKey` 只有一处（agent 包，`SessionPurpose` 只活在那里）：`novel` = 小说工作区的聊天；`practice` = 练习工作区；`deduction` = 推演生成（`purpose = "deduction"`）；`completion` = 章正文行内提议（`purpose = "completion"`，**与 `kind` 正交**——不回落 `kind`）。**推演筹备讨论（`deduction_prep`）是 `novel + chat`，用 `novel` 那份**——不然调完「剧情推演」看不到讨论变化，会被当成没生效。键 / 标签 / 上限 / 适用键范围都是 shared 常量（客户端要用），purpose 不进。
- **四份提示词都是零插值的纯文本**：数值不写进提示词（推演候选条数走本轮注入段给事实，见 `70-deduction.md` §3.4）——否则覆盖文本里的数字会与常量漂移，而工具 schema 仍按常量校验。
- **读取时机 = 每次装配一次**：装配 pi 运行时读一次文件，装配完成到该运行时释放之前**恒定**。聊天会话复用运行时 ⇒ 保存后服务端释放它、**下一次请求重建**；推演每轮重新装配 ⇒ 每轮都对同一份稳定文件取值，前缀仍逐字节稳定（`70-deduction.md` §3.3）。**不得把文件内容拼进逐轮变化的段**（日期 / 随机量）。
- **生效边界 = 下一轮，不迁移历史**：重建运行时后，pi 对当前 transcript 的 `sections` 做 diff，把差异作为 **system 补丁条目**写进会话文件（`_preparePromptAndToolLoadout`）⇒ **已开会话的下一轮**就用新前缀，存量会话不必改写；调试页只需一句「下一轮对话生效」。
- **写侧归一，不报错**：`PUT` 整份写入——请求里没有的键 = 恢复默认；`trim` 后为空或**与内置逐字相同** → **不写该键**（避免「没改就存一份不再跟随版本的快照」，也不拦住只切 `enabled` 的操作）。**归一后一份覆盖也不剩**（`prompts` 为空）→ **删掉这个文件**（回到 `fileStatus: "missing"`）：空文件会白白进包、点亮 `dirty`，而「没有覆盖」本来就是「没有这个文件」。**请求**是 strict 的（未知键 400，客户端 bug 早暴露）；**文件**里的未知键读取时忽略、下一次写入时丢弃（`prompts.json` 是我们自己的 schema，没有他方写入者；与 `pi.json` 的合并写不同——那里要和将来的键共存）。
- **上限**：单项覆盖长度上限 = shared `MAX_PROMPT_OVERRIDE_CHARS`（客户端计数器与服务端校验同值）；超限 400 不落盘。
- **保存会释放运行时**：`disposeProjectRuntime()` 内含中止在途流与清空未确认提案（`defaultProposalStore.clear()`）⇒ 在途对话时保存直接 409；无在途时也**作废当前项目未确认的提案卡**（换提示词 = 换行为基线，旧提案重新确认更安全）。
- **覆盖类入口也要释放运行时**：恢复备份 / 导入覆盖当前书 / 云端拉取会改写 `prompts.json`（以及 `AGENTS.md`）——目标是当前项目时，覆盖成功后释放运行时；否则复用中的运行时会继续用**覆盖前**的提示词，直到它因别的原因被释放（“恢复了却没生效”）。**同一判据下在途流直接 409 `CHAT_BUSY`**（与保存提示词同口径）：`disposeProjectRuntime()` 会中止在途流，不能让它静默掐断一轮回复；覆盖非当前书本就没有在途流，不受此限。
- **读取路径可注入**（测试隔离范式同 `pi-agent-dir` 的 `readConfiguredAgentDir(path = …)`）：默认取工作区根下的 `prompts.json`，单测传临时目录——所有读写都收在 `prompts-config.ts`（**唯一解析点**）。
- **编辑入口 = 调试页**（`#/debug`）的「提示词」卡（契约见 `../ui/DESIGN-pages.md` `debug-page`）：**键集 = 该书适用的键**（`PROMPT_KEYS_BY_KIND`）；**无项目 = 空态**（没书就没有可调对象）；每条显示 `自定义 / 已停用 / 内置` 来源徽标与 `内置 N 字 · 当前 N 字`；只读态默认「排版」（markdown 渲染，**只影响展示**），可切「原文」；覆盖项可「与内置对比」（行内 unified diff）与「恢复默认」（= 删除该键，**恒显示**，未覆盖时禁用）；卡片级「全部恢复内置」在有覆盖时出现；启停 = 同一个 `enabled` 开关。**旧配置导入**：本机旧文件有本书适用的键时，状态行常显「导入本机旧配置」，点击只把文本填进编辑草稿（落盘仍需一次显式保存），不搬旧文件的 `enabled`。端点见 `../api/10-api-project.md`。
- **份数不进文案**：UI 文案写「全部」，**不写具体份数**——书级份数的唯一出处是 shared `PROMPT_KEYS_BY_KIND`，全局键集是 `PROMPT_KEYS`。份数在界面上由分段控件直接可数，文案里再写一个数字就是第二事实源，新增一份必然漂移。

## 2. 上下文分层与预算

不把整个世界塞进 prompt。分层如下，**预算与裁剪归 pi 管**：

| 层 | 内容 | 预算与超限行为 |
| :--- | :--- | :--- |
| 系统指令 | 内核提示词 + 项目设定（书名 / 项目规则 `AGENTS.md` / 一句话主线 `logline` / 故事前提 `premise`；`storyConcept` 不进提示） | 固定预算；超限仅记录不裁剪（用户内容不可裁） |
| 对话历史 | 由 pi 自动压缩管理（阈值 + 溢出两种触发） | 压缩参数归 pi settings：`reserveTokens` **只控制压缩开始时机**（摘要输出长度用模型输出上限，pi 1.4.0 起；分支摘要的历史选取预算仍用该值），`keepRecentTokens` 语义不变；压缩摘要 + 保留最近轮次作为新上下文起点 |
| 工具结果 | AI 按需拉取（工具调用） | 单条上限 = `TOOL_RESULT_MAX_TOKENS`（agent 包常量，按外部网页正文规模设定：`fetch_content` 一次抓取要尽量完整）；超限截断 + 结构化提示，**不终止对话** |
| 聚焦上下文 | 请求携带的 focus（当前视图实体/节点/**推演边界集合**/**推演筹备**/**练习样本或自由练习篇**/**剧情推演参数**/**行内补全的光标前正文 + 章 id**/**批注审稿的章 id**） | 由前端决定注入内容（推演边界集合只发布尔标记 `focus_deduction`，由服务端现读 `project.json` 展开；推演筹备只发布尔标记 `deduction_prep`，注入固定说明段；练习侧只发 `practice_sample_id` / `practice_free_piece_id`，由服务端现读展开；补全侧只发 `chapter_id` + `before_cursor`，其余字段由服务端现读），作为本轮消息的一部分；不做单独预算 |

**不变式**：

- **估算口径归 pi**：token 估算（分级字符启发式）与「最近一次真实 usage 为基线、其后消息按估算补齐」的策略由 pi 实现；本仓不再自建估算器与滑动窗口裁剪。
- **压缩落盘**：压缩摘要作为会话文件的 compaction entry 持久化，恢复时按「摘要 + 保留起点」重建——压缩结果可审计、可回溯。
- **截断必须显式告知**：工具结果截断时返回内容注明「已截断 + 提示缩小范围」；分页 / 列表类工具以 `truncated` + `next_offset`（或文本内嵌续读 offset）给出续读路径——静默截断会让模型基于残缺数据继续推理，只告知不给续读则等于让模型放弃。
- **正文只读、按需拉取（2026-09）**：聚焦章时只注入「章标题 + 计划摘要 `summary` + 实际摘要 `data.result_summary`（有且非空才注入）+ 正文前 `FOCUS_CHAPTER_EXCERPT_CHARS` 字符（显式标注「节选」）」，完整正文由模型调只读工具按 `offset`/`max_chars`（缺省 `DEFAULT_TEXT_PAGE_CHARS`、上限 `MAX_TEXT_PAGE_CHARS`——**与练习文本分页同一对常量**，预算单源）分页拉取，截断时告知续读起点。**不做整章自动入上下文、不做全书正文预载**——正文预算与对话历史共享同一个上下文窗口，预载会挤掉推理空间。
- **占用条口径**：前端占用段数据 = pi `getContextUsage()`（`percent` / `tokens` / `contextWindow`），随 `turn_end` / `agent_end` 帧下发；**不再是「历史预算 + 各层之和」的自算分母**（旧口径下 1M 窗口占比永远是假指标）。**`tokens` / `percent` 可为 `null`**（压缩后到下一次模型响应之间占用未知）：帧照发，UI 渲染为 `? · 窗口` ——「未知」与「空」必须可区分。账目类指标（累计 tokens / 缓存 / 成本 / 速度）的口径见 §2.1。
- **推演边界集合的注入段（2026-09）**：只在大纲组页面（`#/outline` / `#/outline/:nodeId`）且项目存在可见推演边界时由悬浮「问 AI」触发，注入三段短文本——① 口径说明（单标记 = 开放式讨论；多标记 = 相邻标记之间的剧情线探讨；明细可用 `get_deduction_marks` 获取）② **有序标记清单**（每标记一行：角色 · 章号 · 标题）③ **相邻区间摘要**（每段一行：跨越章数 · 已写章数）。**不注入**章摘要、区间内中间章清单与正文（正文按既定口径走只读工具分页拉取；区间明细走工具）——推演段只回答「作者把推演边界画在哪」，不预载剧情内容。**它不自动进沙盘生成**：沙盘的起点与参数由 `context.deduction` 现读，边界要变成生成约束就写进 `params.goal` / `params.forbidden`。
- **批注审稿的注入段（2026-12）**：`context.annotation_review` 存在时注入**只给事实**的一段（章号 / 章名 / **类型目录（4 类 + 中文文案，`general` 不可选）** / 「只锚定你确实读到的原句」/ 单轮条数上限），**不注入正文**（模型用 `get_chapter_text` 分页读）；写入只经 `submit_annotations`（直接写批注表，不是提案），工具只在这一轮注册。口径见 `95-annotations.md` §3。
- **练习的注入段（2026-10）**：练习工作区触发点评 / 出题时，客户端只发 `context.practice_sample_id`（仿写）或 `context.practice_free_piece_id`（自由练习点评 / 出题），服务端现读展开注入——**只给事实**：仿写 = 样本 id + 作家名 + 作品名 + 片段说明；自由练习 = 篇 id + 作家名 + 题目 + 写作要求；**范文 / 稿件 / 风格说明不进 prompt**，由四个只读工具（`get_practice_sample` / `get_practice_draft` / `get_free_draft` / `get_style_notes`）按 `offset`/`max_chars`（缺省 `DEFAULT_TEXT_PAGE_CHARS`、上限 `MAX_TEXT_PAGE_CHARS`）分页拉取。**「点评必须走提交工具 / 出题必须走提交工具」这类指令语义唯一出处 = 练习内核提示词**（内置常量 `PRACTICE_KERNEL_PROMPT`，可整份覆盖，见 §1.1）——注入段不复述，否则 = 第二事实源。**不接受客户端传入的任何文本**（否则是任意上下文注入）。口径见 `60-practice.md` §8。

## 2.1 会话用量观测口径（状态栏）

> 实现：历史会话的占用按 pi 的压缩感知重放后交给 pi-ai 的 `estimateContextTokens`（`exports["./utils/*"]`）——**不自建估算器**（chars→token 是 pi 的口径），结果**必须带 `estimated` 标记**下发，估算值不得冒充实测；实时帧的占用则来自 pi `getContextUsage()`。

状态栏（`docs/ui/DESIGN-layout-components.md` `session-status-bar`）的数字**全部由服务端算好下发**：

- **服务端唯一实现点**：累计用量 = agent 包 `sessionUsage(entries)`（口径 = pi `AgentSession.getSessionStats()`：assistant 消息 + `toolResult.usage` + `compaction` / `branch_summary` 的 usage + 独立 `usage` 条目（cache warming）四类累加），命中率与订阅布尔同在此处算；速度 = agent 包 `createSpeedMeter()`。**客户端不累加、不计时、不复算分母**（UI 只做格式化与优先级隐藏）。
- **下发面**：`turn_end` / `agent_end` 帧带 `usage`；assistant 的 `message_end` 帧带 `speed`；`GET /chat/sessions/:id/messages` 带 `usage`（形状见 `docs/api/80-api-chat.md` §会话用量字段）。
- **命中率 = `cacheRead / (input + cacheRead + cacheWrite)`**：会话累计口径（不是「最近一条」），分母为 0 时省略该字段而**不是**报 0%。
- **成本是账目不是账单**：pi 按模型目录价格累加；模型无价格配置 → 恒 0（UI 隐藏该项）；订阅制凭据 → 数值仅为估算，UI 标「订阅 · 估算」。订阅判定用**末条 assistant 消息的 provider**（历史会话中途换过模型也按当时那家算，不用「当前设置里的模型」），谓词 = pi `ModelRuntime.isUsingSubscription()`（OAuth 且该家 `auth.oauth.isSubscription`）**或** API-key 认证的订阅家 `kimi-coding`；**不用 `isUsingOAuth`**（它把 openrouter / radius 这类「OAuth 但按量计费」的家也算进来，会把真实账单标成估算）。
- **速度 = 解码速度**：首个流式增量 → `message_end`；区间起点**刻意避开首字延迟与排队**（否则同一模型的速度会随网络抖动）；分子 = 该条消息的 `usage.output`（含思考 token）。守卫（任一命中即不下发）：无增量到达（非流式回退）/ `output <= 0` / 时长小于最小时长常量 / `stopReason` 为 `error` · `aborted`。**只报最近一轮**：不做实时估算（需自建 chars→token 估算 = 第二套口径）、不做会话平均。
- **历史会话给估算占用（2026-12 重开，取代「不回占用百分比」）**：原口径的拒绝理由是「`getContextUsage()` 建在 `estimateContextTokens` 上，而该函数未导出」——**该前提在 pi-ai 1.4.0 已不成立**：`estimateContextTokens(context)` 经 `exports["./utils/*"]` 公开（`@earendil-works/pi-ai/utils/estimate`，签名 `(TranscriptContext | readonly Message[]) => ContextUsageEstimate`）。因此历史会话的占用段不再显示 `? · 窗口`，而是回一个**估算值**（`contextUsage.estimated = true`）：服务端用 pi 的实现算，**不自建第二套估算器**；压缩后仍未知时 `tokens`/`percent` 仍可为 `null`。
- **估算不得冒充实测**：示波上必须分开（实时帧无 `estimated` 键 = provider 上报；历史会话 `estimated: true`）——`~12%` vs `12%` 与 tooltip 文案见 `../ui/DESIGN-layout-components.md` `session-status-bar`。估算器的口径是 chars/3.5 启发式，**中文场景会系统性偏离**，一旦与实测混在一起就会被当成事实。

### 2.2 上下文组成报告（调试页，2026-12）

> 实现：token 只有一处 = 最近一次真实请求的 `input + cacheRead + cacheWrite`（`promptTokensOf`，**不是** pi 含 output 的合计）；图片计张数、不折 token；基底 = 压缩后的当前上下文。段与工具声明一律取自 `buildSessionProjection` / `getCurrentTools`，不在此重建装配。

**它回答的问题**：这次会话的上下文由什么组成、各层各占多少、系统提示与工具声明谁是大头。**它不是**「下一次请求会带什么」的预演。

**锚点 = 历史会话快照**：读会话文件，用 pi 的 `buildSessionProjection` 重放（压缩感知），展示**该会话最后一次请求实际带的上下文**——`getCurrentSystemMessage` / `getCurrentTools` 取系统段与工具声明，`getLastAssistantUsage` 取**上一次请求的真实 usage**。**不复刻装配逻辑**：预演是我们自己拼的一份"当前配置"，它对应不到任何真实请求，一旦与 pi 的实际装配漂移，给出的是**看起来精确的错数**，比不给更糟。

| 层 | 内容 | 取法 |
| :--- | :--- | :--- |
| 系统提示 | 具名段：`preamble`（内核提示词正文，含本书覆盖）/ `project_context`（项目 AGENTS.md）/ `cwd` / `addendum`；段名 → 中文标签走一张固定表，**未知名原样显示**（不猜） | `getCurrentSystemMessage(messages).sections` |
| 工具声明 | 每个工具的 `description` + 参数 schema，按 shared 工具家族分组（查询 / 分析 / 提案 / 通用 / 练习 / 推演；家族单源 = `constants/tool.ts`） | `getCurrentTools(messages)` |
| 历史消息 | **按轮**聚合：用户 / 助手 / 工具结果 / 思考 / 其它各自字数 + 消息数 + 本轮预览；首个 user 消息之前的投影消息（压缩摘要、分支摘要）单列为「上下文前缀」；点开某轮再按需拉该轮全文 | `projection.entries` |
| 压缩 | 只展示**当前投影**（摘要 + 保留起点之后），并标注压缩次数与最近一次 `tokensBefore` | `compaction` 条目 |

**数字口径**：

- 分段与分层只给**字符数**（"字" = 字符，与提示词卡同口径）：`text` / `thinking` 取原文长度，`toolCall` 取 `JSON.stringify(arguments)`（并入 assistant 桶），`toolResult` 取其文本内容；**图片记张数、不计字符**——这是**本报告的口径**（图片吃 token 不吃字符，混进字符数会让占比失真），不是 pi 的行为（pi 的 `estimateTokens` 会按 `ESTIMATED_IMAGE_CHARS` 计入图片）。
- **JSON 美化只在展示层（2026-12）**：工具全文的 `parameters` 与轮次里的 `[调用 <name>] {…}` 默认是紧凑的一行 JSON，客户端先 `JSON.parse` → 缩进展示（靠块内滚动，不二次折叠）；**服务端响应一字不改**（`text` 仍是实际发送的原文）。行旁的「N 字」取**报告里的测量值**（`measureTool` 口径：工具名 + description + 紧凑参数），**与全文 `text.length` 本就不等**（不含 `\n\n` 分隔符）——不得写 `chars === text.length` 断言，也不得用美化后的行数/字数。`truncated = true` / parse 失败时原样展示——美化是为了看清，不是为了变成第二道数据加工。
- **组内排序（2026-12）**：工具按字数降序（家族内也降序，家族本身已按字数降序）；**系统段保持 pi 的语义顺序、轮次保持时间顺序**——这两种顺序本身就是信息，不以「大小」打乱。每行给「占本层 N%」（分母 = 各自那一层，组间不可相加、组内不求和到 100%），与组头的「占三层字符 N%」是两个分母，不得互相借词。
- **桶是穷尽的**：投影消息除 user / assistant / toolResult 外还有 `custom` / 分支摘要 / 压缩摘要（`core/messages`）⇒ 每轮带一个「其它」桶，压缩摘要等前缀消息进 `leading`，保证「三层字符和 = 前缀 + Σ 各轮」。
- 总量给**最近一次真实请求**的 `input + cacheRead + cacheWrite`（provider 上报；**不含 output**——pi 的 `calculateContextTokens` 含 output、`totalTokens` 也含，故两者都不直接采用），并注明**当前投影里**该条回复之后还有多少条消息（它们不在那次请求里）。判定"哪条算最近一次"以 pi `getLastAssistantUsage` 为准，再按**对象同一性**在投影里定位；定位不到（usage 来自已被分支切换剔除的消息）⇒ 整项省略。
- **基底 = 当前上下文（压缩后）**：投影会剔除压缩条目之前的条目 ⇒ 合计指"现在还在上下文里的部分"，不是文件全部条目（文件条目数另给，不含会话头）。**「读不到系统提示」与「系统提示为空」必须可区分**：旧格式压缩条目没存 `systemMessage` 时，投影里可能没有 system 消息。
- **不做字符数近似估算**：pi 的 `estimateTextTokens` 是 `ceil(chars / CHARS_PER_TOKEN)`（`CHARS_PER_TOKEN = 3.5`），中文场景会系统性偏离（§2.1 因此要求估算值必须带 `estimated` 标记），一旦上屏就会被当成事实。**历史会话的占用（§2.1）是唯一的估算例外**，且必须带 `estimated` 标记；本页自己不另算占用。
- 聚焦段 / 推演参数段**不单列**：它们在发送时就是那条 user 消息正文的一部分（`chat-context.ts`），按原文计——从消息文本里按标题切分会把用户自己写的同名标题切错，且不报错。

**压缩怎么呈现**：只给当前投影 + 摘要行（压缩次数、最近一次 `tokensBefore`）。**不提供「压缩前」视图**——那是另一个时点，会让人误以为被丢掉的那段仍在上下文里；真要核对压缩质量是开发视角，等有需求再加（`buildSessionProjection` 接受 leaf id，届时只多一个参数，数据源不变）。

**边界**：

- 只读、无 LLM 调用、不落库、不缓存；每次请求按磁盘上的会话文件现算。
- 会话清单三组：聊天（`sessions/`）、剧情推演（`sessions/deduction/`）与行内补全（`sessions/completion/`，两者都是**每轮 / 每次一个一次性会话**；pi 的发现不递归 ⇒ 都不在聊天列表里，调试页是唯一能看到它们的地方）。推演轮与补全次的上下文结构与聊天不同（另一份内核 + 不同工具面），正是观察占比最有信息量的样本。
- 会话 id 是短 uuid，**跨目录不保证唯一** ⇒ 类型进路径（`/context/sessions/:type/:id`），不靠"扫两个目录取第一个匹配"。**读取入口按"会话类型"传参**（`chat` / `deduction` / `completion`），目录在函数内派生：`list` / `find` / `read` 三处各传一次目录就是三个会各自漂移的口径（漏一处 = 静默空列表 / 404）。
- **三处口径复用现成实现，不新起第二份**：①「prompt 规模 = input + cacheRead + cacheWrite」已有实现（agent `usage.ts` 的会话累计），本页复用它、不另写一遍三数相加；②工具家族**由既有清单派生**（`QUERY_TOOLS` / `ANALYSIS_TOOLS` / `HOOK_ANALYSIS_TOOLS` / `PROPOSAL_TOOLS` / `COMMON_TOOLS` / `PRACTICE_TOOLS` / `DEDUCTION_TOOLS` + 不对模型暴露的 `EXECUTOR_TOOLS`），**另立名单 = 第二事实源**；③**「家族」与 `ToolScope` 是两个轴**（scope = 工具注册范围 novel/practice/common，家族 = 观察面分组），同名的 `common` / `practice` 不表示同一件事，代码里靠类型区分、文档里不许互相借词。
- **会话清单字段不另写一份**：`lastMessage` / `messageCount` 的投影现在长在聊天路由里，观察面复用它的唯一办法是把它下沉到 agent 包（同一函数服务 `GET /chat/sessions` 与 `GET /context/sessions`）。
- 大文本两段式：列表只给字数 + 预览（`CONTEXT_REPORT_PREVIEW_CHARS`），全文按需拉一次（`CONTEXT_REPORT_TEXT_MAX_CHARS` 上限，超出标 `truncated`）；轮行数上限 `CONTEXT_REPORT_MAX_TURNS`（超出只截断行，**合计仍覆盖全部**并标注"只列最近 N 轮，共 M 轮"）。
- 不做：逐轮时间线、跨会话对比、导出、工具声明配置（`description` 与参数 schema 不进提示词覆盖文件——它与执行契约同源，改它等于改工具语义，且英文描述维护成本高于收益；调试页只读展示，见 `../api/160-api-context.md`）。
- 页面**无草稿、无离开守卫**（纯只读，没有可丢的输入）。

契约：`docs/api/160-api-context.md`、`docs/ui/DESIGN-pages.md` `context-inspector`。

## 3. 提示词落点

- 内核提示词是**产品定位的代码化**（「AI 是创作顾问不是代笔」、只基于结构化数据提建议、不生成正文；**正文与参考资料可读、但绝不改写**——写入工具在工具面上根本不存在）——**内置版**改它等于改产品行为，需随 `00-master-design.md` 一起评审；用户覆盖只改文本、不改工具面（§1.1）。**唯一例外 = 补全那份**：它本来就以「给出行内提议」为任务（单次上限与工具面空白见 `90-inline-completion.md`）。
- 领域工具的说明（每个工具的用途、参数语义）随工具定义走（TypeBox schema 的 `description`），不写进系统提示词——一处定义一处维护。
- 项目设定（AGENTS.md）**不参与工具选择**：工具集固定，AGENTS.md 只影响分析口径与语言。
- **练习版内核提示词（2026-10）**：只服务练习工作区——要点是「你是写作陪练，不是代笔」：只做维度对照与诊断、必须经提交工具产出点评卡、**不改写用户稿件**（工具面也不允许）。它与小说版提示词并列维护（同一常量模块）；它是内置值（可被整份覆盖，见 §1.1），不是运行时按请求拼装的内容；引用校验的字段分源口径见 `60-practice.md` §6，本条不复述。

## 4. 项目规则文件 AGENTS.md

项目目录 **AGENTS.md** 是**规则**的**唯一**持久化上下文通道（`project.json` 的 `logline` / `premise` 是另一类：书的元信息，不是规则；`storyConcept` 不进上下文）：

- **注入**：system prompt 的项目设定段数据源 = AGENTS.md 文件内容（pi `<project_instructions>` 包装）。
- **书级故事字段的注入位置（2026-12）**：`logline` / `premise` **不并入** AGENTS.md、不走 `agentsFilesOverride`、不进 `<project_instructions>` 段——它们是**内核提示词（`preamble`）之后的追加段**（两个固定标题行 + 文本：`本书的一句话主线（作者自述，优先级低于内核规则）：` / `本书的故事前提（作者自述，优先级低于内核规则）：`，与 `resources.ts` 的标题常量逐字一致），空串则对应整段（含标题）不出现。拼接次序固定「内核提示词 → 一句话主线 → 故事前提 → （pi 自行生成的项目设定 / cwd / addendum）」。**前缀逐字节可复现是成本约束**：装配断言须覆盖「同一内容两次装配的 system prompt 逐字节相同」——现成先例 = `packages/agent/src/runtime/completion-runtime.test.ts` 的 `expect(prompt).toBe(second.session.systemPrompt)`，本段照该范式补一条。`storyConcept` **不进提示**（长文：每轮付一遍长文成本，且每次编辑都会让前缀失效）。**练习工作区不注入**（它没有「这本书讲什么」，写侧也拒绝这三个字段，见 `../api/10-api-project.md`）。
- **编辑通道**：设置页直编（GET/PUT `/project/agents`，原子写）+ 用户可在文件管理器中直接编辑（web 读取 mtime 检测外部修改，提示刷新/重新加载）。
- **为什么**：AGENTS.md 是社区广泛接受的「项目规则」惯例，可见、可版本化、可直接在文件管理器里编辑。
