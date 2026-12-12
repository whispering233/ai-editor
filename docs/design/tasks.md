# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 拆守卫的注释派生探针 + 清 db/shared/tools/agent 注释
- **目标**：`db` / `shared` / `tools` / `agent` 四包的代码零注释（白名单除外），且注释守卫不再依赖注释存在
- **改动范围**：`packages/{db,shared,tools,agent}/src/**`；`packages/client/src/comment-ledger.test.ts` 的 `pointerLines > 80` 探针（`docIndex` 两条自检并入相邻用例）。不改客户端其它文件
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 全绿
  2. 四个包 `src/**` 的注释块数 = 0（白名单块除外），且白名单行数与清理前逐项相等
  3. `git diff --numstat` 在四包内**新增的空白行 = 0**（注释独占行必须整行删除），非空新增行只能是「去掉行尾注释后的同一行代码」
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7

### T02 清 server/desktop/脚本/配置注释
- **目标**：服务端、桌面端、全部脚本与构建配置的代码零注释（白名单除外），shebang 逐字保留
- **改动范围**：`packages/{server,desktop}/src/**`、`packages/*/scripts/**`、`packages/*/vite.config.ts`、`scripts/**`、`eslint.config.js`；不含 `.yml` / `.nsh` / `.svg`
- **依赖**：T01
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 全绿
  2. 上述范围内注释块数 = 0（白名单除外）；8 个带 shebang 的文件首行逐字未变（含 `packages/server/src/index.ts`）
  3. `git diff --numstat` 新增行只能是空行或去尾注释后的同一行
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7

### T03 清 client 注释（含 JSX）
- **目标**：`client/src` 零注释（白名单除外），`{/* … */}` 花括号组整体撤销且无残留空表达式
- **改动范围**：`packages/client/src/**`（`comment-ledger.test.ts` 除外，归 T04）
- **依赖**：T02
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 全绿
  2. `client/src` 注释块数 = 0（白名单除外）；`{/*` 残留 0；全部 `.tsx` 解析无错
  3. `git diff --numstat` 新增行只能是空行或去尾注释后的同一行（JSX 花括号组按整组删除计）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7

### T04 守卫改写为零注释 + 清失效指针
- **目标**：守卫能判定「代码文件里除白名单外不得有注释」，且失效的注释指针与批次代号清零
- **改动范围**：`packages/client/src/comment-ledger.test.ts`；`packages/*/src/**/*.test.ts(x)` 的 `it` / `describe` 标题字面量
- **依赖**：T03
- **验收**：
  1. 新守卫用 parser 取注释（不复用 `commentLines`）、白名单按整块判定、扫描面与 `docs/research/21-code-metrics.md` §7 清单一致（排除 `dist` / `client-dist` / `release` / `.deploy`），变异自检两条（注入普通注释必红、注入 `<human>` / `SAFETY:` 块放行）
  2. 全仓注释 0 命中、测试标题批次代号 0 命中、「见 … 注释」类指针 0 命中
  3. `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 全绿
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7、`AGENTS.md`「代码级硬约束」

### T05 文档终态与 CHANGELOG
- **目标**：文档不再把契约指向源码注释，版本变更如实记录零注释结果
- **改动范围**：`CHANGELOG.md`、`docs/research/21-code-metrics.md`（实测回填）、其余 `docs/` 与 `README.md` 的残余指针
- **依赖**：T04
- **验收**：
  1. 全仓 `docs/`、`AGENTS.md`、`README.md` grep「源码注释 / 常量注释 / 注释里」类表述为 0
  2. `CHANGELOG.md` 的 `[Unreleased]` 条目改为「注释归零」，数字与 `git diff --numstat` 实测一致
  3. `pnpm -r build && pnpm typecheck && pnpm -r test && pnpm lint` 全绿且 `git status` 干净
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/research/21-code-metrics.md` §7–§8
