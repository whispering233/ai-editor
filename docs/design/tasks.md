# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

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
