# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T02 旧本机配置导入与调试页收口
- **目标**：本书提示词卡在旧本机配置有可导入内容时提供「导入本机旧配置」，只填本书适用的键且不搬旧 `enabled`；换书时草稿作废的口径与页面提示一致；用户可见文案与变更记录同步
- **改动范围**：`packages/client/src/components/debug/**`、`packages/server/src/prompts-config.ts`、`packages/server/src/routes/project.ts`（`legacy` 只读字段）、`packages/shared/src/types/api.ts`（`legacy` 字段）、`docs/ui/DESIGN.md`、`CHANGELOG.md`；不改数据库结构
- **依赖**：无（T01 已交付）
- **验收**：
  1. `pnpm typecheck && pnpm lint` 绿；`pnpm --filter @whispering233/ai-editor-client test` 与 `pnpm --filter @whispering233/ai-editor-server test` 绿（server 只剩既有的权限位 / 外部服务红）；新增：`legacy` 只含本书适用键、与内置逐字相同的旧文本不算可导入、导入只填草稿不落盘、旧文件删除后入口消失
  2. 浏览器实测：造一份旧 `~/.ai-editor/prompts.json` → 小说书显示「导入本机旧配置」且只填三份、练习书只填练习；导入后不点保存 → 磁盘上不存在 `<书>/prompts.json`；删掉旧文件并整页重载 → 入口消失
  3. `CHANGELOG.md` `Unreleased` 有面向用户的条目（无卡片编号），写明「自定义提示词改为随书」与「旧本机配置需在调试页导入本书」
- **回滚**：`git revert <sha>`
- **参考**：`docs/ui/DESIGN.md` `debug-page` / `prompt-override`、`docs/design/20-context.md` §1.1、`docs/api/10-api-project.md`
