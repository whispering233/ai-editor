# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

- 上一批次（减代码治理，v0.0.91 收口）的实测结果、逐卡净减与「已测量、暂不做」的候选，见 `backlog.md`「减代码治理（2026-12 调研登记，未排期）」。

### T01 契约归位：设计文档收回被寄存的不做口径

- **目标**：9 处「把不做理由 / 升级路径 / 触发条件寄存在 `backlog.md`」的引用点，改成文档自身小节有真实内容——`40-cloud-sync.md` 不做表的「升级路径」列写出真实路径（元数据 CAS、一文件一对象布局）、`60-practice.md` / `70-deduction.md` / `97-find-replace.md` / `50-desktop.md` / `10-data-model.md` / `85-diagnostics.md` / `20-context.md` / `DESIGN.md` 同理；`00-master-design.md` 新增「不做的能力」表（收非 UI 域否决），`DESIGN.md §Rejected` 的门禁句改为「UI 与前端依赖进本节，非 UI 进 `00-master-design.md`」。
- **改动范围**：`docs/design/{00-master-design,10-data-model,20-context,40-cloud-sync,50-desktop,60-practice,70-deduction,85-diagnostics,97-find-replace}.md`、`docs/ui/DESIGN.md`；不改代码、不改 `backlog.md`。
- **依赖**：无
- **验收**：
  1. 9 处寄存点逐条给出前后对照：目标小节已含「不做理由 + 升级路径或触发重评」，且不再以 `backlog.md` 作为唯一说明
  2. `pnpm --filter @whispering233/ai-editor-client test` 绿（合同文档禁批次代号 / 行号守卫）
  3. `grep -rn "backlog\.md" docs/design docs/ui` 只剩泛引（不再有指向具体条目或小节的寄存）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/ui/DESIGN.md` §Rejected 门禁句、`docs/design/40-cloud-sync.md` §1「明确不做」

### T02 环境与实测归位：build.md + research + CHANGELOG

- **目标**：16 条环境 / 真机验收类内容在 `build.md` 有唯一去处（新增 `## 只能人工验的清单`，`## 本地开发` 与 `## 桌面版打包坑记录` 增 `⚠` 段）；13 条实测数据中「可复用口径」进新建 `docs/research/20-ui-scale.md`、`docs/research/21-code-metrics.md`，「逐卡净减与过程事实」补进 `CHANGELOG.md` 的 v0.0.91 段（`docs/` 不留历史）。
- **改动范围**：`docs/design/build.md`、`docs/research/20-ui-scale.md`（新建）、`docs/research/21-code-metrics.md`（新建）、`CHANGELOG.md`（仅 v0.0.91 段）、`docs/design/tasks.md`（仅上一批次指针那一行）；不改代码、不改 `backlog.md`。
- **依赖**：无（与 T01 改动范围无交集，可并行）
- **验收**：
  1. 16 条逐条对照：能在指定小节找到，且搬迁文本不含批次代号与行号
  2. `grep -n "3,594\|1\.85%" CHANGELOG.md` 命中；`grep -rn "净减" docs/research` 0 命中（数字只在历史正位）
  3. `pnpm --filter @whispering233/ai-editor-client test` 绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md` 既有 `⚠` 文体、`docs/docs-map.md` §状态与演进

### T03 重写 backlog + 守卫（同一 commit）

- **目标**：`backlog.md` 只剩一行一条的未排期待办（8 个稳定工作面 + 目录 + 判据头部 + 归属判定规则），8 条已失效条目与 57 条纯整洁条目删除；新增 `packages/client/src/backlog-ledger.test.ts`（行数上限、每条含 `触发：`/`落点：`、标题唯一且禁日期·批次号·优先级标记、全文禁修复史词、`backlog.md` 引用标题集合 ⊆ 现条目标题集合）；commit message 附 267 条「旧标题 → 保留/合并/删除」映射表（`docs/` 不留历史）。
- **改动范围**：`docs/design/backlog.md`、`packages/client/src/backlog-ledger.test.ts`（新建）、`docs/docs-map.md`（4 处）、`AGENTS.md`（等长改写，净增 0 行）、`docs/research/{11-inline-completion,12-writing-companion}.md`、`scripts/eval-inline-completion.mjs`（错误文案）、代码注释 7 处（`shared/src/utils/{object,novel-export}.ts`、`shared/src/constants/outline.ts`、`client/src/lib/{save-shortcut,relation-types,hook-panel}.ts`、`client/src/pages/HookPanel.tsx`、`client/src/design-discipline.test.ts`）。
- **依赖**：T01、T02
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 绿（含新守卫）
  2. 四例变异各自变红：缺 `触发：` / 出现修复史词 / 重复标题 / 引用指向不存在的标题
  3. `wc -l docs/design/backlog.md` ≤ 交付行数 + 15；`grep -c "^- \*\*"` 落在 90–110
  4. `pnpm typecheck` 与 `pnpm lint` 绿
- **回滚**：`git revert <sha>`；被删条目的原文见该 commit 的映射表与父提交
- **参考**：`docs/design/backlog.md` 分级结论（KEEP 83 / MERGE 35→17 / DROP 65）、`packages/client/src/comment-ledger.test.ts`（守卫范式）
