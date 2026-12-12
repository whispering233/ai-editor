# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 响应自检语义收口与 56 处接线

- **目标**：shared 里已存在 schema 的 56 个响应点接入运行时自检；`okParsed` 改为「只校验、不改数据」。完成后可观察：`POST /project/open` 的条件字段 `rebuilt` / `fromVersion` / `migrated` 在接线后仍原样出网；`GET /practice/samples/:id` 与 `GET /practice/free/:id` 在 `feedback` 为 `{}` 时仍 200 并原样透传；entity / outline / relation / delta 四个创建端点仍返回 201；全量测试与 typecheck 绿。
- **改动范围**：`packages/server/src/middleware/error.ts` 与 `error.test.ts`、`packages/server/src/routes/{cloud,delta,entity,hook,manuscript,names,outline,practice,project,proposal,relation,trash,writing-stats}.ts`、`packages/shared/src/types/api.ts`（`practiceSampleDetailResSchema` 与 `practicePieceDetailResSchema` 的 `feedback` 改为读取侧宽松形状、`projectOpenResSchema` 补 3 个条件字段；其余 schema 不动）、`docs/api/api-public.md`（补「校验不改数据」）、`docs/research/21-code-metrics.md`（§9 数字改为单行 61 / 实际 74 的换算，并注明 74 = T01 56 + T02 18）。不改数据库、不改端点路径与响应字段名、不改 `ok` 的导出面。**不符处置**：schema 与真实载荷不符时以 `docs/api` 为准判定谁错——schema 偏离文档就改 schema，路由或存量数据偏离文档就停卡上报（不得为过校验放宽契约或改载荷）。
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck` 绿；`pnpm --filter @whispering233/ai-editor-server test` 绿（仅剩本机已知红 `webdav.integration` 一类）
  2. `middleware/error.test.ts` 有用例证明三件事：schema 未声明的多余字段**原样出网**、schema 判失败仍是 500 `INTERNAL_ERROR`、非 200 状态码原样透传
  3. `routes/practice.test.ts` 的「`{}` 也照原样返回」用例仍绿（证明读取侧形状已按文档改对）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/api/api-public.md#响应自检与坏值兜底`、`docs/api/120-api-practice.md#点评卡`、`AGENTS.md`「API / 工具 / SSE」

### T02 豁免账目与门禁收口

- **目标**：路由层不再存在裸 `ok()` 出口——每条响应要么过运行时 schema，要么由 shared 类型在编译期保证（且类型实参必须在调用点写出）；按判据豁免的端点在调用点自证理由；新增的手写信封被源码守卫拦住。
- **改动范围**：`packages/server/src/middleware/{error.ts,error.test.ts}`、`packages/server/src/routes/{manuscript,hook,project,relation,cloud,outline}.ts`、`packages/server/src/index.ts`、`packages/server/src/response-contract.test.ts`、`packages/server/src/routes/{kind-guard,smoke}.test.ts`、`packages/shared/src/types/api.ts`（新增 7 个 `*ResSchema` + `healthResSchema`）、`docs/api/api-public.md`、`AGENTS.md`、`docs/research/21-code-metrics.md`（收尾 §9「另案处理」措辞）。不改端点路径与响应字段名、不改数据库。**新守卫扫描面 = `packages/server/src/routes/**`**（`middleware/error.ts` 自身含 `{ success: true, … }`，不在扫描面内）。
- **依赖**：T01
- **验收**：
  1. `pnpm -r build && pnpm typecheck` 绿；`pnpm --filter @whispering233/ai-editor-server test` 绿（仅剩本机已知红）
  2. 守卫自测通过：路由层出现 `c.json(ok(`、手写 `{ success: true, … }` 信封、或 `okShared(` 未紧跟 `<` 类型实参时判为违规；`middleware/error.ts` 导出面已不含 `ok`，且 `okShared<T = never>(payload: NoInfer<T>)` 在省略类型实参时编译不过
  3. `docs/api/api-public.md` 写明两条出口（运行时 schema / 编译期 shared 类型）的判定准则与豁免账目（cloud 5 处、project 备份与配置 4 处、大纲树 1 处，各附理由）
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/api/api-public.md#响应自检与坏值兜底`、`AGENTS.md`「API / 工具 / SSE」
