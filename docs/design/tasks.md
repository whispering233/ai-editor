# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T02 豁免账目与门禁收口

- **目标**：路由层不再存在裸 `ok()` 出口——每条响应要么过运行时 schema，要么由 shared 类型在编译期保证（且类型实参必须在调用点写出）；按判据豁免的端点在调用点自证理由；新增的手写信封被源码守卫拦住。
- **改动范围**：`packages/server/src/middleware/{error.ts,error.test.ts}`、`packages/server/src/routes/{manuscript,hook,project,relation,cloud,outline}.ts`、`packages/server/src/index.ts`、`packages/server/src/response-contract.test.ts`、`packages/server/src/routes/{kind-guard,smoke}.test.ts`、`packages/shared/src/types/api.ts`（新增 7 个 `*ResSchema` + `healthResSchema`）、`docs/api/api-public.md`、`AGENTS.md`、`docs/research/21-code-metrics.md`（收尾 §9「另案处理」措辞）。不改端点路径与响应字段名、不改数据库。**新守卫扫描面 = `packages/server/src/routes/**`**（`middleware/error.ts` 自身含 `{ success: true, … }`，不在扫描面内）。
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck` 绿；`pnpm --filter @whispering233/ai-editor-server test` 绿（仅剩本机已知红）
  2. 守卫自测通过：路由层出现 `c.json(ok(`、手写 `{ success: true, … }` 信封、或 `okShared(` 未紧跟 `<` 类型实参时判为违规；`middleware/error.ts` 导出面已不含 `ok`，且 `okShared<T = never>(payload: NoInfer<T>)` 在省略类型实参时编译不过
  3. `docs/api/api-public.md` 写明两条出口（运行时 schema / 编译期 shared 类型）的判定准则与豁免账目（cloud 5 处、project 备份与配置 4 处、大纲树 1 处，各附理由）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/api/api-public.md#响应自检与坏值兜底`、`AGENTS.md`「API / 工具 / SSE」
