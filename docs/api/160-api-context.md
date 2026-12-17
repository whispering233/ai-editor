# 上下文报告（160）

> 设计语义与口径见 [`../design/20-context.md`](../design/20-context.md) §2.2；页面契约见 [`../ui/DESIGN-pages.md`](../ui/DESIGN-pages.md) `context-inspector`。
> 公共约定 / 错误包裹见 [api-public.md](./api-public.md)，错误码见 [error-code.md](./error-code.md)。请求 / 响应 schema 单一来源 = `@whispering233/ai-editor-shared` `types/api.ts`。

调试页读**会话上下文组成**。三个端点**全只读**：不调 LLM、不落库、不缓存、无副作用，每次请求按当前磁盘上的会话文件现算。

- 路由组 `/api/v1/context` **不按工作区类型收窄**（小说与练习工作区都能看自己的聊天上下文）；但**要求项目已打开**（无项目 → 409 `NO_PROJECT_OPEN`，与 `/chat` 一致）。
- 会话 id 是**不透明值**（pi 的短 uuid，跨目录不保证唯一）⇒ **类型进路径**。服务端只按 `:type` 指定的目录做磁盘发现，**禁止**用客户端传入值拼路径。
- **基底 = 当前上下文（压缩后）**：报告按 pi 的会话投影（`buildSessionProjection`）算——**压缩条目之前的条目已被重放剔除**，所以"总计"指的是**现在还在上下文里的部分**，不是磁盘文件的全部条目。文件条目数另由 `session.entries` 给出（`getEntries()` 长度，**不含会话头**）。
- 会话清单三组来源不同：`chat` = `<项目根>/sessions/`；`deduction` = `<项目根>/sessions/deduction/`（推演**每轮一个一次性会话**）；`completion` = `<项目根>/sessions/completion/`（行内补全**每次一个一次性会话**）。两者 pi 的会话发现不递归于目录 ⇒ 都不在聊天列表里；列在调试页是为了能逐次回看「这次补全到底送了什么」（调优闭环，见 `../design/90-inline-completion.md` §9）。

## GET /api/v1/context/sessions

```typescript
// Res: 200
{
  chat: ChatSessionSummary[];       // 形状与 GET /chat/sessions 的条目**同一个 schema**（不另立一份）
  deduction: ChatSessionSummary[];  // 推演一次性会话；`name` 恒缺省（pi 只在 session_info 条目里给名字）
  completion: ChatSessionSummary[]; // 行内补全一次性会话；形状同上（客户端下拉从 shared
                                    // `CONTEXT_SESSION_TYPES` 派生，不得手写类型数组）
}
// 三组各自按 updatedAt 倒序；某组无会话 → 空数组（不是 null）
```

## GET /api/v1/context/sessions/:type/:id

`:type` ∈ `chat` | `deduction` | `completion`（其他值 → 400 `VALIDATION_ERROR`；枚举单源 = shared `CONTEXT_SESSION_TYPES`）。会话不存在 / 文件在发现与读取之间损坏 → 404 `SESSION_NOT_FOUND`。

报告只给**元数据 + 预览**，全文走下一个端点（两段式：大文本不随报告下发）。

```typescript
// Res: 200
{
  session: {
    id: string;
    type: "chat" | "deduction" | "completion";
    name?: string;            // 缺省 = 该会话没有 session_info 名字（推演恒缺省）
    model: string | null;     // "provider/modelId"；会话头没有模型信息 → null
    thinkingLevel: string;    // 会话记录的思考档位（pi 的值，原样透出）
    createdAt: string;        // ISO 8601
    updatedAt: string;
    entries: number;          // 会话文件里的条目数（含 state-only 条目）
  };
  totals: {
    chars: number;            // 上半部分总和：system.chars + tools.chars + leading.chars + Σ turns[].chars
    images: number;           // 消息里的图片张数（本报告口径：图片计张数、不计字符）
    turns: number;            // 轮数（首条 user 消息起一轮；压缩摘要不打断轮）
    messages: number;         // 投影里的消息条数（含 leading 与各轮）
    leading: { chars: number; messages: number };  // 首个 user 消息之前的非系统消息（压缩摘要 / 分支摘要 / custom）
  };
  lastRequest?: {             // 缺省 = 当前投影里没有带 usage 的 assistant 消息
    tokens: number;           // input + cacheRead + cacheWrite（provider 上报的真实 prompt 规模；**不含 output**）
    input: number;
    cacheRead: number;
    cacheWrite: number;
    trailingMessages: number; // 当前投影里该条回复**之后**的消息数（它们不在那次请求里）
  };
  compactions: Array<{
    entryId: string;
    tokensBefore: number;     // 压缩前的上下文 token（pi 写入的 `tokensBefore`）
    summaryChars: number;     // 摘要字符数
  }>;
  system: {
    available: boolean;       // false = 当前投影里没有 system 消息（旧格式压缩条目没存 `systemMessage`）——「读不到」≠「空」
    chars: number;
    sections: Array<{
      name: string;           // pi 的具名段（`preamble` / `project_context` / `cwd` / `addendum` / `tools` / `rules` / `docs` / `skills`）；值为 null 的段不出现
      label: string;          // 中文标签；未知名原样回显 name
      chars: number;
      preview: string;        // 前 `CONTEXT_REPORT_PREVIEW_CHARS` 字符
    }>;
  };
  tools: {
    chars: number;
    families: Array<{         // 按 shared 工具家族分组（只列实际出现的家族），chars 降序
      family: string;         // `query` / `analysis` / `proposal` / `executor` / `common` / `practice` / `deduction` / `annotation` / `other`
      label: string;
      count: number;
      chars: number;
    }>;
    items: Array<{
      name: string;
      family: string;
      chars: number;          // 该工具的声明字符数（name + description + 参数 schema）
      descriptionChars: number;
      paramsChars: number;    // 参数 schema 的 `JSON.stringify` 字符数
      preview: string;        // description 的前 `CONTEXT_REPORT_PREVIEW_CHARS` 字符
    }>;
  };
  turns: Array<{
    entryId: string;          // 本轮**首条 user 条目**的 id（全文端点用它定位本轮）
    index: number;            // 从 1 起
    chars: number;
    messages: number;
    images: number;
    user: number;             // 各桶字符数（thinking 已单列，不计进 assistant）
    assistant: number;        // assistant 的 text + toolCall 参数（`JSON.stringify(arguments)`）
    toolResult: number;
    thinking: number;
    other: number;            // custom / 分支摘要等其它投影消息（保证「Σ 各桶 = 本轮 chars」）
    toolNames: string[];      // 本轮调用过的工具（去重、按首次出现）
    preview: string;          // 本轮用户输入的预览（聚焦段 / 推演参数段就在这条消息正文里）
  }>;
  turnsOmitted: number;       // > 0 = 只列了最近 `CONTEXT_REPORT_MAX_TURNS` 轮（总计仍覆盖全部）
}
```

- **`totals` 按当前上下文（压缩后）算**：它是"现在还在上下文里的部分"，不是磁盘文件的全部条目（文件条目数见 `session.entries`）。`turns` 超出上限时只截断**行**，合计仍覆盖当前上下文里的全部轮。
- **`lastRequest` 只在投影里成立**：usage 的判定以 pi `getLastAssistantUsage(entries)` 为准，再按**对象同一性**在投影里定位那条 assistant 消息；定位不到（usage 来自已被分支切换剔除的消息）⇒ 整个 `lastRequest` 省略，不显示可能属于旧分支的数字。
- **不给 token 估算、不给占用百分比**：分段只有字符数（口径见 [`../design/20-context.md`](../design/20-context.md) §2.2）；token 只来自 `lastRequest`（provider 上报）。
- 报告**不区分聚焦段 / 推演参数段**：它们在发送时就是那条 user 消息正文的一部分，按原文计。

## GET /api/v1/context/sessions/:type/:id/text

按需取**一段**全文。查询参数（全部 snake_case）：

| 参数 | 必选 | 取值 | 说明 |
| :--- | :--- | :--- | :--- |
| `kind` | 是 | `section` / `tool` / `turn` / `summary` | 取哪种全文 |
| `name` | 条件 | 字符串 | `kind=section` 时 = 段名（pi 的具名段）；`kind=tool` 时 = 工具名 |
| `key` | 条件 | 字符串 | `kind=turn` 时 = 该轮首条 user 条目的 `entryId`；`kind=summary` 时 = 压缩条目的 `entryId` |

```typescript
// Res: 200
{
  kind: "section" | "tool" | "turn" | "summary";
  text: string;               // 原文（turn = 本轮逐条消息，按 `[角色]` 分段的文本化结果）
  chars: number;              // 原文完整字符数（截断前）
  truncated: boolean;         // true = 原文超过 `CONTEXT_REPORT_TEXT_MAX_CHARS`，`text` 是前缀
}
// 404 NOT_FOUND：段名 / 工具名 / 条目 id 在该会话里不存在
// 400 VALIDATION_ERROR：kind 非法、参数缺失，或 kind 与参数不匹配
```

全文端点**只读当前会话文件**，不读别的会话、不接受任意路径；`text` 超过上限即截断并置 `truncated`，由界面标注「已截断」。

**`text` 是「实际发送的原文」，服务端不做任何美化**：`kind = tool` 的形态固定为 `description + "\n\n" + 紧凑 JSON`（`JSON.stringify(parameters)`，即模型收到的那一行）；客户端可在展示层做缩进 / 折叠，但**响应与 `chars` 口径不得随之变**（否则「工具声明占三层字符」会凭空膨胀，见 `../design/20-context.md` §2.2）。
