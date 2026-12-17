# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

**每卡完成判据（通用）**：本卡有独立 commit（`git log` 可查）+ `git status` 干净 + 汇报附 commit hash 与原始命令输出；无 commit 不许报 PASS。

### T13 终局对账与文档收口
- **目标**：1) 清零本轮新增的 knip 未用导出 / 类型（按实际 `pnpm knip` 输出处理：仅本文件内使用的去 `export`，零消费者的再导出删除该导出项但保留文件内所需类型，不得改运行时行为）：`packages/client/src/hooks/use-entity-highlight-prefs.ts` 的 `readEntityHighlightPrefs`、`packages/client/src/hooks/use-inline-suggestion-prefs.ts` 的 `readInlineSuggestionPrefs`、`packages/client/src/lib/api.ts` 的未用类型再导出 `ChatSessionMessage` / `LlmModelInfo` / `PromptsFileStatus` 与本地 `ResolvedName`、`packages/client/src/lib/free-practice.ts` 的 `FreeSaveFailure`、`packages/client/src/lib/practice.ts` 的 `PracticeSaveFailure`；2) 全仓实测与文档收口：相对本轮起点 `281c2182`（代码计量面 154,124 行）净减 ≥ 4,624 行；3) **追加**（不改写既有条目、不加版本头、不加 Highlights、不写卡号）`CHANGELOG.md` `[Unreleased]` 的 Changed 条目（内部代码整理、用户界面与功能不变 + 测试与文档摘要）；4) 集中同步 `docs/design/build.md`「测试装配（test-support）」装配表与 `AGENTS.md`（仅必要）以匹配实际：db test-support（`legacyDbAt` / 测试侧旧结构 DDL / `row-readers` / `outlineSeed` 软删支持）、tools test-support（`outlineShape` / `proposalFactory` / `abortedSignal` / `relationLinks` / `timepointSeeder`，并移除已不存在的 `OutlineSeedNode` 等再导出描述）、server test-support（`api()` 接受 `ServerHandle | Hono` 且 `ApiResult` 增 `success`、`http.ts` 的 `TEST_AUTH` / `hangingFetch`、`stubStoreDav`、`stubFakeDav` 行移除 `WORK_PATH` / `parentOf` 字样）、client `test-fixtures.tsx` 现有导出清单（`renderHtml` / `stubRailStorage` / `projectConfigFixture` / `minutesAgo` / `textareas` / `buttonHtml` / `expectContains` / `expectMissing` / `outlineChapter` / `outlineVolume` / `outlineTree`，仍 ≤160 行）；核对 `docs/design/tasks.md` 在清卡后不残留卡号；`docs/db/` 与迁移源一致（本轮无 schema 变更，应无 diff）；不得以空行 / 无意义单行化等纯格式压缩凑数。
- **改动范围**：`CHANGELOG.md`、`docs/design/build.md`、`AGENTS.md`（仅必要）、`docs/design/tasks.md`（清卡）；及上述 5 个 client 文件（仅删除 / 收窄未用导出与类型导出，不改运行时）
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；七个包 `pnpm --filter @whispering233/ai-editor-shared test`、`@whispering233/ai-editor-db`、`@whispering233/ai-editor-tools`、`@whispering233/ai-editor-agent`、`@whispering233/ai-editor-server`、`@whispering233/ai-editor-client`、`ai-editor-desktop` 全绿（Windows 既有红按 `build.md`「本地开发」排除）；最终 `pnpm -r --workspace-concurrency=1 test` 无新增红
  2. 计量面 `git diff --numstat 281c2182 HEAD -- 'packages/*/src/**' 'scripts/**'` 按扩展名过滤后净减 ≥ 4,624 行（贴原始汇总；当前 4,646，清理未用导出不得回落到 4,624 以下，若回落须说明）；`pnpm knip` 仅余既有 2 条 `Duplicate exports`（按口径保留）且无未用导出 / 未用类型 / 依赖；`npx --yes jscpd@5.4.3 --min-tokens 70 --min-lines 10` 记录改后克隆行数（改前 `281c2182` = 40 克隆 / 601 行 / 0.39% / 956 文件），不写入 `package.json`
  3. `docs/design/build.md` 装配表与实际 `test-support` / `test-fixtures` 一致；`git diff 281c2182..HEAD -- docs/db/` 为空且迁移源未变；`CHANGELOG.md` 无任务卡编号；全仓无新增 `.only` / `.skip` / `it.todo`；`docs/design/tasks.md` 清空（重置为「（无进行中的任务卡）」）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「度量」「测试装配（test-support）」、`CHANGELOG.md` 头部格式说明、`AGENTS.md` 协作流程
