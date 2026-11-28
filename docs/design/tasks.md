# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡，完成后清卡（历史见 `CHANGELOG.md`）；未排期项进 `backlog.md`；执行纪律见 `AGENTS.md`「协作流程」。

## 当前

**批次主题**：参考资料落库（AI 检索结果 → 参考资料页）。契约已先行落在 `docs/api/tool-calling.md`、`docs/api/30-api-entity.md`、`docs/ui/DESIGN.md`（`chat-source-cards`）、`docs/db/schema.md`。实现一律以文档为准；发现文档与代码矛盾 → 停下提问，不要自行改口径。

**固定前置**：改 shared / db / tools 的 `src` 后先 `pnpm -r build` 再 typecheck 与下游测试（下游读 dist，不重建会给假绿）。验证命令 = `pnpm typecheck` / `pnpm lint` / `pnpm -r test`。本机不建临时 worktree（无根 `node_modules` 与 `packages/*/dist`，`pnpm -r exec` 会拒跑）⇒ 串行单写者执行。

**卡 1 — AI 参考资料提案：参数对齐 + 预览可判断 + 描述引导**

- 目标：① `propose_create_reference` 的来源参数由 `source` 改名为 `url`（schema、提案构造、工具描述、相关测试同步；`propose_add_relation` 的 `source` 是关系端点，**不得**误改）；② 提案卡预览补 `render`：兼容 **live 载荷 `{name, data}`** 与 **历史只读卡的扁平参数 `{name, type, url, tags, content}`**（读取一律 `data.x ?? x`），显示 标题 / 分类 / 来源 / 标签 / 摘录首行；③ 工具描述补一句「`web_search` / `fetch_content` 读到值得留存的素材时用本工具请作者保存，一条来源一条提案」。
- 约束：预览是**展示投影**——正文只下发首行截断，执行仍用提案里的完整参数（不得反向裁剪提案正文）；截断长度常量落 **shared**（client 不能 import tools），唯一使用点 = 服务端预览投影与客户端 render。
- 判据：`pnpm -r build` + `pnpm typecheck` + `pnpm -r test` 全绿；`chat-panel.test.tsx` 有两条 SSR 断言（live 形状与扁平形状都能渲染出分类/来源）；tools 内不再有 reference 的 `source` 参数；`git status` 干净后提交，**一卡一 commit**。

**卡 2 — shared 收口：纯文本→段落块 + 来源归一**

- 目标：① 把 `packages/tools/src/executor/reference.ts` 的私有 `paragraphBlocksOf` 上移为 shared 纯函数（行为逐字不变：每行一个 paragraph、空行 = 空段落）；② shared 新增 `normalizeSourceUrl`：`trim` → 去 `#fragment` → 去尾部 `/`（**顺序固定**；非字符串/空 → 空串）；③ tools executor 改用它，删除私有实现。
- 判据：`pnpm -r build` + typecheck + `pnpm -r test` 全绿；纯函数单测覆盖（多行/空行/空串/带 `#`/带尾斜杠）；`tools/src/reference.test.ts` 全绿（证明行为未变）；全仓 grep 无第二份「按行拆段落块」实现；一卡一 commit。

**卡 3 — 来源判重查询：db 过滤 + 列表端点参数**

- 目标：① db `listEntities` 的 JS 过滤通道支持 reference-only 的 `url` 过滤（两侧都归一后比较；`total` = 过滤后总数，分页正确；软删照旧过滤）；② `GET /api/v1/entity/:type` 增加 `url` 查询参数（**仅 reference 生效**、其他类型忽略；空串归一为 undefined = 不过滤，同 `parent_id` 先例）；③ 该查询只服务判重，**不做唯一约束、不改写入语义**。
- 判据：`pnpm -r build` + typecheck + `pnpm -r test` 全绿；有单测断言「归一后命中（尾斜杠 / `#fragment` / 空白差异）/ 未命中 / 软删不命中 / `total` 与分页正确 / 空串不过滤 / 非 reference 类型传 `url` 不报错且不过滤」；一卡一 commit。

**卡 4 — 提案查重提示（只告知不拦截）**（依赖卡 2、卡 3）

- 目标：生成 `propose_create_reference` 提案时，若带 `url` 且命中已有参考资料，把「（该来源已存在《X》）」**追加进一句话摘要**（summary 恒显示，折叠态与 tool_result 都能看到）；命中**不阻止**提案生成；无 `url` 不查。
- 判据：build + typecheck + `pnpm -r test` 全绿；tools 单测覆盖「命中 / 未命中 / 无 url 不查」；不新增 preview 字段；一卡一 commit。

**卡 5 — 来源卡一键落库**（依赖卡 2、卡 3）

- 目标：来源卡右侧一个 `icon-button`（`Button color="default" variant="text" size="small"` + 图标，`title`/`aria-label`「存为参考资料」），点击：判重 `GET /entity/reference?url=` → 命中则确认框「该来源已存在」（确认 = 仍新建，取消 = 不新建）→ `createEntity("reference", …)` → `toast` + `notifyDataChanged()`；**不跳转、无预览弹窗、不加常驻「已存」态**。载荷：名称 = 标题经 shared `truncate` 截到 `MAX_ENTITY_NAME_CHARS`、分类 `material`、来源 = `url`、正文 = 摘要经 shared 纯文本→段落块转成**块数组 JSON 字符串**（无摘要不发 `content`）。结构：外层 `div`，标题/摘要/元信息在 `<a>` 内，按钮在 `<a>` 外。在途禁用；失败就地可重试。
- 判据：build + typecheck + `pnpm -r test` 全绿；SSR 断言（按钮存在、`aria-label` 正确、`<a>` 内无按钮、在途禁用）；纯函数单测（有摘要 / 无摘要不产出 `content` / 超长标题截断后长度 ≤ 上限）；浏览器**整页重载后**像素核对一次（按钮 24px、不压标题、浅色深色两态）；交付后把 `backlog.md` 该条改为「已交付」并登记仍未做项（打开已有按钮 / 批量多选 / 存全文）；一卡一 commit。

**执行顺序**：卡 1 → 卡 2 → 卡 3 → 卡 4 → 卡 5（串行单写者）。卡 1 / 2 / 3 之间无代码依赖，本可在临时分支并行，受本机 worktree 限制改为串行；每卡完成即提交，卡后接**独立 oracle 复核**（只读、fresh context），不通过不许进下一卡。

未排期项与有意不做的能力项见 `backlog.md`。