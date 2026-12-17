# Tool Calling 设计

> 工具 schema 的写法、执行契约、提案载荷的传递方式。循环/重试/压缩语义见 [`../design/30-agent-loop.md`](../design/30-agent-loop.md)。

## 工具定义（TypeBox）

工具参数 schema 用 **TypeBox** 定义（`packages/tools` 内），直接依赖 `typebox`（`import { Type, type Static } from "typebox"`，版本与 pi 自身依赖同值）：

- **一份定义三用**：运行时对象即 JSON Schema（直接作为模型 tool parameters）、`Static<typeof schema>` 给 TS 类型、pi 的 `validateToolArguments` 用它做执行前校验。不需要 zod→JSON Schema 转换。
- **schema 不放在 `shared`**：client 不打包工具 schema（与 Zod API 校验同理）。
- **严格性**：拒绝多余字段需显式 `Type.Object({...}, { additionalProperties: false })`（嵌套对象同理）。
- **校验前原始类型 coerce**（与 pi 循环同一实现）：`"3"` → `3`、`"true"` → `true`、`null` → `""`/`0`/`false`、标量 → 单项数组、小数按 integer 截断（`2.5` → `2`）。即「类型写错」很少直接报错，而是被 coerce 后进入工具——**因此工具实现必须自己校验业务不变量**（如重排提案仍校验「覆盖全量时间点」，见 `propose_reorder_timepoints`）。
- **工具结果**：`execute(toolCallId, params, signal)` 返回 `{ content, details }`；`details` 是结构化载荷（前端展示 / 提案卡数据），不进模型上下文。

## 工具分级

InkOS 按 sessionKind 切换工具集（chat/play/write 各有不同工具），而 AI Editor 是**单一交互场景**——始终是"创作者对话创作顾问"。所以不切换工具集，而是按操作风险分为两级权限：

| 级别 | 行为 | 用户感知 |
|------|------|---------|
| **自动** | 直接执行，结果返回 LLM | 无感 |
| **提案确认** | 展示提案卡片，用户审阅后确认/拒绝修改后再执行 | 弹窗卡片 |

（2026-08 修订：原「二次确认」级无任何工具挂靠，删除。删除操作由提案确认 + 回收站软删兜底覆盖——软删可还原、提案确认，用户始终是最终决策者。）

**按工作区类型收窄（2026-10）**：工具定义带 `scope`（`"novel"` / `"practice"` / `"common"`），装配 AgentSession 时**按当前工作区 `kind` 过滤**——小说工作区注册小说工具与提案工具，练习工作区只注册它的**四个只读工具 + 三个写 AI 自己产出的工具**（点评卡 / 题目；工具面无写稿工具）。这是**结构性边界**（靠注册过滤，不靠提示词）：非小说工作区里 `get_outline` / `propose_*` 一类**根本不存在**。

**按会话用途收窄（2026-11）**：`scope` 只分工作区**类型**（`kind`）。同一本小说里还有第二种会话——**剧情推演**，它的工具面另由 `toolContext.deduction` 是否存在决定（判据只有这一个）：推演会话**只注册自动权限工具**，标了 `deductionExclusive` 的提交工具**只在推演会话里存在**；普通聊天会话里它根本不存在。

**批注审稿的门控（2026-12）**：`submit_annotations` 只在**本轮带 `context.annotation_review`** 时注册（判据 = `toolContext.annotationReview !== undefined`，同推演的单字段范式）。同一会话的追问轮不带该 context ⇒ 工具不存在，追问是纯讨论。**不新增 `ToolScope` 值**（scope 仍三值），也不靠提示词要求「不要随便写批注」。**归组**：`TOOL_NAMES` 新增独立组 `ANNOTATION_TOOLS = ["submit_annotations"]`（插在 `DEDUCTION_TOOLS` 与 `PROPOSAL_TOOLS` 之间；**不并入** `DEDUCTION_TOOLS`——那组的语义是推演会话专属，两组门控字段不同）；总数 63 → 64，`TOOL_NAMES` 的分族计数（自动 23 + 通用 2 + 练习 7 + 推演 1 + 提案 17 + 执行 13）需同改，且 `shared/constants/tool.ts` 的分组断言测试必须同步。

## 工具目录

- 自动工具（查询 / 外部检索 / 分析 / 伏笔 / 推演 / 批注）：[tool-calling-auto.md](./tool-calling-auto.md)
- 提案类与执行类：[tool-calling-proposals-execution.md](./tool-calling-proposals-execution.md)

## 与 InkOS 的关键差异对比

| 维度 | InkOS | AI Editor |
|------|-------|-----------|
| **工具集** | 按 sessionKind 切换（chat/play/book 不同） | **单一工具集**，一次注册 |
| **生产工具** | LLM 可直接调用 sub_agent/write/edit（部分模式） | LLM **只能提案**，不暴露写入工具 |
| **确认机制** | `propose_action` → 切换 session | `propose_*` → 提案卡片 → 用户确认 → Tool Executor 执行 |
| **写入方式** | LLM 输出 delta，服务端归约渲染 | 用户确认后，Tool Executor 直接写 SQLite/JSON |
| **analysis 工具** | 无独立分析工具（由 Agent 对话完成） | **分析工具是一等公民** |
| **数据写入路径** | LLM → delta → 归约 → 渲染 | 用户确认 → Tool Executor → SQLite/JSON |

## 核心设计原则

```
AI 角色是分析顾问，不是操作员。

AI 可以：
  ✅ 自由查询任何数据（自动）
  ✅ 运行结构化分析（自动）
  ✅ 向用户提出修改建议（提案确认）

AI 不可以：
  ❌ 直接写入或修改数据
  ❌ 直接删除任何内容
  ❌ 调用执行类工具
  ❌ **直接**写入或改写任何文档（2026-09：工具面上**不存在任何直接写文档的工具**）
      —— 边界是**非对称**的：章正文只能读（get_chapter_text），不存在任何写正文的工具；
      参考资料可由 propose_create_reference **提案新建**（正文 = 纯文本摘录，用户确认后由服务端
      按行拆块写入 document_records），但**已有参考资料的正文不可改**（无任何编辑类提案工具）——
      正文可读、可评论、可建议，落笔永远由作者完成

用户始终是最终决策者。
```

## 工具执行契约（由 pi 强制）

- **抛错即失败**：工具执行抛错 = 失败，pi 统一转换为结构化错误 tool result（`isError: true` + 错误信息）喂回 LLM 自纠；工具自身**不得把失败编码进正常 content**。
- **批量先校验后执行**：一条 assistant 消息含多个 tool_call 时，pi **先全部参数校验（fail fast）再执行**，结果按源顺序回填。
- **截断不执行**：`stopReason === "length"` 时该消息内全部 tool call 一律不执行，以错误喂回并要求重发（pi 原生）。
- **截断必须显式告知**：工具结果超 token 上限截断时，返回内容注明「已截断 + 提示缩小范围」——静默截断会让 LLM 基于残缺数据继续推理（如 `get_outline` 整树、`query_relationships` depth=3）。

## 循环终止与失败处理

见 [`../design/30-agent-loop.md`](../design/30-agent-loop.md) §1（无轮次上限；重试/压缩/取消均由 pi 承担）。工具侧只需保证：失败抛错、超限截断并告知、提案走 `details`。
