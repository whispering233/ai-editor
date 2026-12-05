# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 书级提示词：载体、解析、生效与随包
- **目标**：`<书>/prompts.json` 写入后，该书下一轮对话的 system prompt 即为该书文本；本机 `~/.ai-editor/prompts.json` 不再影响任何对话；备份 / 导出 / 云端包内含该书提示词
- **改动范围**：`packages/shared/src/constants/prompt.ts`、`packages/shared/src/types/api.ts`、`packages/server/src/prompts-config.ts`、`packages/server/src/chat-runtime.ts`、`packages/server/src/backup.ts`、`packages/server/src/routes/{project,settings,cloud}.ts`、`packages/client/src/lib/api.ts`、`packages/client/src/components/debug/**`、`packages/client/src/components/settings/**`、`packages/client/src/components/shelf/export-book-dialog.tsx`、`docs/{api,db,design}/**`（文档先行已提交，实现偏离时回改文档）；不改数据库结构，不动 `packages/{agent,db,tools}`
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint && pnpm -r test` 全绿；新增用例覆盖：书级覆盖生效 / 本机文件不生效 / 前缀逐字节稳定 / 越界键 400 / 超限 400 / 无项目 409 / 在途 409 / 归一后零覆盖删文件 / 恢复严格镜像（写与删）/ `hasFileChangesSince` 对 `prompts.json` 为真 / 包内条目 3·4·5 三态 / 覆盖当前书后运行时被释放
  2. 浏览器（先 `pnpm -r build` 再**整页重载**）：打开一本有覆盖的书 → 上下文报告的 `preamble` 与保存文本逐字相同；打开无覆盖的书 → `preamble` = 内置
  3. 手动备份 `unzip -l` 含 `prompts.json`；从无该条目的旧包恢复 → 本机该书提示词被删（严格镜像）
- **回滚**：`git revert <sha>`；无数据迁移（新文件留盘、旧本机文件原样保留）
- **参考**：`docs/design/20-context.md` §1.1、`docs/db/40-db-files.md`「`prompts.json` 书级提示词覆盖」、`docs/api/10-api-project.md`

### T02 旧本机配置导入与调试页收口
- **目标**：本书提示词卡在旧本机配置有可导入内容时提供「导入本机旧配置（N 份）」，只填本书适用的键且不搬旧 `enabled`；无项目显示空态；换书不静默丢草稿；用户可见文案与变更记录同步
- **改动范围**：`packages/client/src/components/debug/**`、`packages/client/src/components/settings/**`、`packages/client/src/components/shelf/export-book-dialog.tsx`、`packages/server/src/prompts-config.ts`、`packages/server/src/routes/project.ts`（`legacy` 只读字段）、`docs/ui/DESIGN.md`、`docs/design/backlog.md`、`CHANGELOG.md`
- **依赖**：T01
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 与 `pnpm --filter @whispering233/ai-editor-server test` 绿；新增：导入只含本书适用键、旧 `enabled` 不跟随、无项目空态、切书 dirty 先确认、导出 / 云端文案含书级提示词
  2. 浏览器实测：造一份旧 `~/.ai-editor/prompts.json` → 小说书只填三份、练习书只填练习；删掉旧文件并整页重载 → 入口消失
  3. `CHANGELOG.md` `Unreleased` 有面向用户的条目（无卡片编号），写明旧本机配置需导入
- **回滚**：`git revert <sha>`
- **参考**：`docs/ui/DESIGN.md` `debug-page` / `prompt-override`、`docs/design/20-context.md` §1.1
