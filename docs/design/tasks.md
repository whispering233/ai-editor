# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 伏笔编辑弹窗的未保存确认
- **目标**：伏笔编辑弹窗有未保存改动时，`Esc` / 点遮罩 / 「取消」先弹确认；选「继续编辑」留在框内且字段值保留；`editSaving` 在途仍不可关。
- **改动范围**：`packages/client/src/pages/HookPanel.tsx`（三条关闭路径合并为一个关闭函数，复用 `diffData`）、`packages/client/src/pages/hook-panel-wiring.test.ts`；不改服务端、不改 `dialog.tsx`（`canCloseConfirm` 只管在途）。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test hook-panel` 全绿；新增源码守卫断言：`onOpenChange` 与「取消」调用同一关闭函数，函数内「在途早退」与「dirty 时 `confirm`」两段都在，且 `confirm` 为 `await`。
  2. 浏览器实测三条：改一个字段 → `Esc` → 确认 → 「继续编辑」→ 框仍在且字段值保留；再 `Esc` → 「放弃」→ 框关；点「保存」在途时 `Esc` → 不关。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` §Components `dialog`（关闭前的脏确认归调用点）。

### T02 本机配置表单的旧快照覆盖守卫
- **目标**：`models.json` / `settings.json` 的表单保存前若发现文件原文已变（JSON 编辑器或外部编辑器改过），中止并提示先「重新读取」；原文未变则照常保存；保存成功后快照等于实际写出的文本；「重新读取」在表单 dirty 时先确认。
- **改动范围**：`packages/client/src/components/settings/models-providers-panel.tsx`、`packages/client/src/components/settings/runtime-params-panel.tsx`（state 补原文快照）、`packages/client/src/lib/models-config.ts`、`packages/client/src/lib/runtime-params.ts`（纯函数 `snapshotChanged`）、两份面板 SSR 测试与对应 lib 测试、一个源码接线守卫；不改服务端 `saveConfigFile` 语义。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test models-config runtime-params models-providers` 全绿；纯函数真值表覆盖「原文相同 → 继续」「原文不同 → 中止」。
  2. 源码守卫断言：两个 `handleSave` 都先 `getConfigFile` 比对、不一致直接 `return` 并写 `saveError`；两个「重新读取」在 dirty 时先 `confirm`；保存成功后快照被回写。
  3. 浏览器：在「本机配置文件」JSON 编辑器保存一次 → 回表单保存 → 出现「先重新读取」提示且文件未被旧快照回写；dirty 时点「重新读取」→ 先弹确认。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/config.md` §「配置文本的两个表单入口」。

### T03 大纲摘要的服务端上限
- **目标**：更新大纲节点的 `summary` 超过 200 字符返回 400（`fields` 指明 `summary`，文案可读），AI 提案同口径；历史超长摘要的读取与「只改标题」的局部更新不受影响。
- **改动范围**：`packages/shared/src/types/api.ts`（`outlineCreateReqSchema` / `outlineUpdateReqSchema`）、`packages/tools/src/schemas/proposal.ts`（`patches.summary` 的 `maxLength`；`propose_outline_node` 无 summary，不动）、`packages/server/src/routes/*.test.ts`、`packages/tools/src/schemas/*.test.ts`；**不改** `outlineNodeSchema`（读侧）与 db 写入层。
- **依赖**：无
- **验收**：
  1. `pnpm -r build` 后 `pnpm typecheck` 全绿；server 新增边界用例：201 字 → 400 且 `fields` 含 `summary`，200 字 → 成功。
  2. `pnpm --filter @whispering233/ai-editor-server test outline` 与 `pnpm --filter @whispering233/ai-editor-tools test schemas` 全绿（含 tools 超限用例）。
  3. 造一份 300 字 `summary` 的 `outline.json`：`GET /outline` 仍 200；只改该节点 `title` 的 `PUT` 仍 200。
- **回滚**：`git revert <sha>`；无迁移（旧数据不改写）。
- **参考**：`docs/api/60-api-outline.md` §POST / §PUT（`summary` 长度上限）。

### T04 空 body 与坏 JSON 的区分
- **目标**：`PUT /cloud/config` 空 body → 200 且不改任何值；JSON 语法非法 → 400 `VALIDATION_ERROR`（不再 500、不再静默成功）。同一口径覆盖全部 8 个 `emptyAs: "object"` 端点（analysis / cloud pull·push·import-book / deduction 两个 patch / deduction-drafts 两个），且 `POST /project/backup` 的「备份请求体非法:」前缀继续生效。
- **改动范围**：`packages/server/src/json-body.ts`（空 body 与坏 JSON 分开；坏 JSON 用 `ZodError`（`path: []`）表达，保住 `parseBackupBody` 的前缀转换）、`packages/server/src/routes/cloud.ts`（改用 `parseJsonBody`）、新增 `packages/server/src/json-body.test.ts`、`packages/server/src/routes/cloud.test.ts`、`packages/server/src/routes/project.test.ts`；不改各端点的成功响应形状。
- **依赖**：无
- **验收**：
  1. `json-body` 单测：`emptyAs:"object"` 空 body → `{}`；`emptyAs:"null"` 空 body → 400；坏 JSON 两种模式 → 400 `VALIDATION_ERROR`；`parseBackupBody` 仍带「备份请求体非法:」前缀。
  2. 端点级：`PUT /cloud/config` 空 body → 200 且配置不变；坏 JSON → 400；`POST /cloud/pull` 坏 JSON → 400（原先静默 200）。
  3. `pnpm --filter @whispering233/ai-editor-server test cloud project` 全绿。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/api/api-public.md`「空 body 与坏 JSON 是两件事」、`docs/api/100-api-cloud.md` §PUT /config。

### T05 聊天消息动作条
- **目标**：有正文的 assistant 消息可一键复制原始 markdown（toast「已复制」）；工具行折叠头带中文状态可访问名（进行中 / 失败 / 成功）；剪贴板写入全仓只保留一份实现。
- **改动范围**：`packages/client/src/components/chat/ChatPanel.tsx`、新增 `packages/client/src/lib/clipboard.ts`、`packages/client/src/components/debug/context-inspector.tsx` 与 `prompt-override-card.tsx`（两处内联 `navigator.clipboard` 收编）、`packages/client/src/stores/ui.ts`（toast key 注释已在文档提交同步，代码改动仅限必要处）、chat 的 SSR / 源码用例；不改 SSE 契约与会话文件。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test chat prompt-override` 全绿；SSR 断言「有正文 → 渲染复制按钮且 `aria-label` 正确」「工具行 `aria-label` 含中文状态词」。
  2. 源码守卫（放 `chat-panel-wiring.test.ts`）断言三处剪贴板写入都走 `copyText`（不得再有裸 `navigator.clipboard.writeText`）。
  3. 浏览器：点复制 → 剪贴板为原始 markdown，toast 出现；无正文的 assistant 消息不渲染动作条。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` §Components `chat-message-stream` / `tool-row`（`chat-message-actions`）。

### T06 首访外观三件
- **目标**：首访无主题偏好时跟随系统深浅色；`document.title` 随书 / 页 / 章变化且 outline 到达后更新；系统开启「减少动态效果」时关掉骨架脉冲与过渡。
- **改动范围**：`packages/client/index.html`、`packages/client/src/hooks/use-theme.ts`、`packages/client/src/components/AppShell.tsx`、`packages/client/src/index.css`、新增 `packages/client/src/lib/theme.ts` 与 `packages/client/src/lib/document-title.ts`、对应纯函数与 SSR 用例。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；真值表：`stored=null + prefersDark → dark`、`stored=light + prefersDark → light`、`stored=dark + prefersLight → dark`；标题派生（无项目 / 书 / 章 / 未知首段）；`PAGE_LABELS` 覆盖 `KNOWN_ROUTE_SEGMENTS` 每个首段，且与左栏导航项 label 同值。
  2. `pnpm lint` 全绿；node 环境（无 `window`）调用两个纯函数不抛错。
  3. 浏览器三景：清 localStorage + 系统深色 → 首帧不闪白；打开某章 → 标签标题为「书名 · 章名」；DevTools 模拟 reduced-motion → 骨架不脉冲。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` §Colors「首访主题」/ §Do / §导航与外壳「窗口 / 标签标题」、`docs/design/50-desktop.md` §4.3「窗口标题」。
