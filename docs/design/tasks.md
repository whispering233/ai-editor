# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 练习与自由练习的草稿守卫
- **目标**：练习 / 自由练习写稿页有未保存输入时，左栏导航与浏览器后退先确认、浏览器形态刷新 / 关标签弹原生确认；保存成功即解除，删除 / 返回列表不误弹。
- **改动范围**：`packages/client/src/pages/PracticeDetail.tsx`、`packages/client/src/pages/FreeDetail.tsx`、两页的测试文件；不改服务端与数据模型（设计文档已随 `94b75d1f` 收口）。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；新增源码守卫断言两页都调用 `useUnsavedGuard(`，且 dirty 派生同时含 `saveState === "pending"` 与 `"saving"`。
  2. 浏览器实测：练习页写一句不保存 → 左栏点「概览」→ 出现「放弃未保存的修改？」；取消后仍在原页；`Ctrl/Cmd+S` 保存后再点导航不弹。
  3. 浏览器实测：有未保存输入时刷新 → 出现浏览器原生确认；删除该样本 → 直接回列表、不弹确认。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md` `settings-leave-guard` 与练习页「我的稿」条、`docs/design/60-practice.md` §9–§10。

### T02 配置文本的两处写入口接快照守卫
- **目标**：`search.json` 单字段表单与「本机配置文件」原始编辑器保存前重读原文比对，冲突则中止并指路「重新读取」；两处「重新读取」dirty 时先确认、确认后用磁盘原文覆盖草稿。
- **改动范围**：`packages/client/src/components/settings/search-key-panel.tsx`、`packages/client/src/components/settings/config-file-editor.tsx`、`packages/client/src/lib/config-file-draft.ts`（新增 `fileReloaded`）、`packages/client/src/lib/config-file.ts`（头注释扩到三个入口）、`components/settings/settings-snapshot-wiring.test.ts`、`lib/config-file-draft.test.ts`；不改服务端端点与校验语义。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；`settings-snapshot-wiring.test.ts` 新增两组断言：两处保存前都含 `configFileChanged(` 与 `CONFIG_STALE_MESSAGE`；两处 `onReload` 都是 `requestReload()`（`not.toContain("onReload={() => setAttempt(")`）。
  2. `config-file-draft.test.ts` 覆盖 `fileReloaded`：覆盖当前槽位草稿、不动其它槽位、更新 `saved`；`search-key` 的 dirty 仍按 `loadedKey`（trim）判定，`loadedText` 只作快照。
  3. 浏览器实测：JSON 编辑器改 `search.json` 的另一个键 → 表单保存被中止并提示「文件已被其他入口修改…」；点重读（确认）→ 草稿变为磁盘内容；原始编辑器走通同一路径（另一表单保存后再存 → 中止）。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/config.md`「配置文本的写入口与快照守卫」、`docs/ui/DESIGN.md` `tab-advanced`。

### T03 模型回落规则单源
- **目标**：server `resolveActiveSelection` 与 agent `resolveDefaultModel` 共用同一份回落规则；同一 runtime / settings 下解析出同一 provider + modelId。
- **改动范围**：`packages/agent/src/runtime/model-selection.ts`（新增）、`packages/agent/src/runtime/project-runtime.ts`、`packages/agent/src/index.ts`、`packages/server/src/model-runtime.ts`、`packages/server/src/model-runtime.test.ts`（新增）；不改端点、错误码与展示文案。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-agent test` 与 `pnpm --filter @whispering233/ai-editor-server test` 全绿；`pnpm typecheck` 全绿。
  2. 新增纯函数 4 例（已选命中 / 已选失效回落 / 缺一项 / 无可用）+ 交叉一致 3 例（同 stub 下两函数解析同一 provider+modelId；无可用时 server 得 `null`、agent 抛 `NoModelConfiguredError`）。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/architecture.md`「模型激活与回落规则单源」、`AGENTS.md`「依赖与运行时」。

### T04 backlog 卫生与 lint 纪律
- **目标**：backlog 只留未排期项——已交付条目删掉或只留未做项；设计文档不再留跑不了的 lint 纪律。
- **改动范围**：`docs/design/backlog.md`、`docs/ui/DESIGN.md`；不改代码。
- **依赖**：无
- **验收**：
  1. 删 2 条纯已交付（「关联页端点类型徽标的中文名」「~~分离运行时释放与提案仓清理~~」），7 条改写为只留未做项（写作 rail 扩展 / 大纲树筛选 / 伏笔已写未回收 / 命令面板 / 来源卡落库 / Windows 自动更新闭环 / 参考资料正文检索）；`grep -c "^- \*\*" docs/design/backlog.md` 相比执行前下降。
  2. `pnpm dlx --package @google/design.md designmd lint docs/ui/DESIGN.md` 输出 `errors: 0`，与 `DESIGN.md` 两处写法逐字一致；backlog 不再含 `designmd lint` 条目。
  3. `grep -n "已交付\|✅" docs/design/backlog.md` 的命中全部落在「有意保留」「测量工具」两节内。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/backlog.md` 文首纪律、`docs/ui/DESIGN.md` §Iteration Guide。
