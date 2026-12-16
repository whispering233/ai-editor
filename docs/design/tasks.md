# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

**每卡完成判据（通用）**：本卡有独立 commit（`git log` 可查）+ `git status` 干净 + 汇报附 commit hash 与原始命令输出；无 commit 不许报 PASS。

### T13 终局对账与文档收口
- **目标**：全仓实测与文档收口：相对本轮起点 `281c2182`（代码计量面 154,124 行）净减 ≥ 4,624 行；**追加**（不改写既有条目、不加版本头、不加 Highlights）`CHANGELOG.md` `[Unreleased]` 的 Changed 条目（内部代码整理、用户界面与功能不变）；集中同步 `docs/design/build.md` 装配表与 `AGENTS.md` 必要摘要；核对 `docs/db/` 与事实源一致（本轮无 schema 变更）；若净减不足，附差额与备选池处置请示（备选池：后端 ≤30 行小文件合并 + 纯 `export *` 壳 −40~60；三包 test-support 大纲种子 / `OutlineSeedNode` 单份化 −25~35；`routes/trash.ts` 祖先软删判定与 `outline-ops` 单源 −8；`mentions.ts` 本地 5 个 interface 改 shared `z.infer` −18；`routes/entity.test.ts` 66 处 json 断言改走 `api()` −30~50；T08 可选低价值纯展示镜像测试 −40~60 须 oracle 签核），不得以空行 / 无意义单行化等纯格式压缩凑数
- **改动范围**：`CHANGELOG.md`、`docs/design/build.md`、`AGENTS.md`（仅必要）
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；七个包 `pnpm --filter @whispering233/ai-editor-shared test`、`@whispering233/ai-editor-db`、`@whispering233/ai-editor-tools`、`@whispering233/ai-editor-agent`、`@whispering233/ai-editor-server`、`@whispering233/ai-editor-client`、`ai-editor-desktop` 全绿（Windows 既有红按 `build.md`「本地开发」排除）；最终 `pnpm -r --workspace-concurrency=1 test` 无新增红
  2. 计量面 `git diff --numstat 281c2182 HEAD -- 'packages/*/src' 'scripts'` 按扩展名过滤后净减 ≥ 4,624 行（贴原始汇总）；`pnpm knip` 无新增未用导出 / 依赖；`npx --yes jscpd@5.4.3 --min-tokens 70 --min-lines 10` 记录改前（`281c2182` 的 worktree 读）改后克隆行数，不写入 `package.json`
  3. `docs/design/build.md` 装配表与实际 `test-support` / `test-fixtures` 一致；`docs/db/` 与迁移源未变；`CHANGELOG.md` 无任务卡编号；全仓无新增 `.only` / `.skip` / `it.todo`
- **回滚**：无独立代码改动（各卡单独 `git revert`）；文档回退本 commit
- **参考**：`docs/design/build.md`「度量」「测试装配（test-support）」、`CHANGELOG.md` 头部格式说明
