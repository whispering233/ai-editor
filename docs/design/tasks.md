# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

本批 = **章正文行内补全**（设计见 `docs/design/90-inline-completion.md`）。串行拆分。

### T07 自动触发与两个开关
- **目标**：页头两个滑动开关（补全 / 自动，默认关、后者依赖前者）生效；自动模式在光标停顿时按阈值出现、按冷却与位置规则节流；专注模式下自动暂停、手动可用。
- **改动范围**：`packages/client/src/hooks/use-inline-suggestion-prefs.ts`（新建）、`packages/client/src/lib/inline-suggestion-trigger.ts`（新建）、`packages/client/src/components/manuscript/chapter-editor.tsx`、`packages/client/src/components/blocknote/command-help.tsx`、对应 `*.test.ts(x)`（与 T06 同文件，**必须串行**）
- **依赖**：T06
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 绿；触发判据用例矩阵：开关组合 / 专注模式 / 选区非折叠 / IME / 同一位置第二次 / 冷却未到 / Esc 后位置未变 —— 逐一断言
  2. 浏览器实测（子代理）：两开关位置在「上一章」左侧且默认关；打开后开关立即生效（不刷新、光标不丢）；关掉后灰字消失且 `Tab` 恢复缩进
  3. `Esc` 语义：有灰字时只丢灰字不退专注；无灰字时退出专注
- **回滚**：`git revert <sha>`；无数据迁移（本机偏好 key 可残留，读侧宽容）
- **参考**：`docs/design/90-inline-completion.md#5-触发与节流`、`docs/ui/DESIGN.md#components`（`inline-suggestion`）

### T08 离线评测脚本与研究结论
- **目标**：一条命令跑完「1 本书 × 12 样本 × 2 臂」并产出对比表；据此给出 C 臂（带只读工具）是否值得做成设置项开关的结论。
- **改动范围**：`scripts/eval-inline-completion.mjs`（新建）、`docs/research/11-inline-completion.md`；不改 `packages/**`
- **依赖**：T06
- **验收**：
  1. `--capture` 能在本机一本书上取 12 处快照并落到 `test-project/` 或临时目录（**不写进仓库**）；`--run` 完成 ≤ 24 次调用并输出 markdown 表
  2. 表含：首字延迟 / 总耗时 / 输入输出 token / 成本 / 四条自动判据（跨段 · 超限 · 尾部重复 · 格式洁净度）/ 人工分列
  3. `docs/research/11-inline-completion.md` 有结论段（C 臂去留 + `INLINE_SUGGESTION_AUTO_COOLDOWN_MS` 的建议值）
- **回滚**：`git revert <sha>`；无数据迁移（脚本与报告都是新增文件）
- **参考**：`docs/design/90-inline-completion.md#9-评测与调优闭环`

### T09 收尾：CHANGELOG 与文档一致性
- **目标**：用户可见变更进 `CHANGELOG.md`（`[Unreleased]` 的 Highlights 一句话说明「AI 补全默认关闭、按 Tab 才落笔」）；`AGENTS.md` 与实现逐条对上（四份提示词 / 两个开关例外 / 六个常量）。
- **改动范围**：`CHANGELOG.md`、`AGENTS.md`、`docs/design/backlog.md`（迁移已由 T08 决定去留的条目）；不改 `packages/**`
- **依赖**：T07、T08
- **验收**：
  1. `CHANGELOG.md` 的 `[Unreleased]` 有该功能条目，且不含任务卡编号
  2. 逐条核对 `AGENTS.md` 新增约束与代码一致（不一致的以代码为准改文档），核对记录写在交付说明里
  3. 仓库根 `pnpm lint` + `pnpm typecheck` + `pnpm -r test` 绿（已知 Windows 本机红不算基线，见 `backlog.md`「开发环境」）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`CHANGELOG.md` 头部格式说明、`AGENTS.md`「代码级硬约束」
