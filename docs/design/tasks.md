# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T04 实体悬停卡与浏览器核对
- **目标**：悬停实体名显示档案卡（类型 / 名字 / 别名 / 摘要 / 「查看档案」），位置由纯函数 clamp；链接到达对应详情页；浏览器核对通过。
- **改动范围**：`packages/client/src/components/manuscript/entity-hover-card.tsx`（新）、`packages/client/src/lib/entity-card.ts`（新，位置 + 摘要纯函数）、`components/manuscript/chapter-editor.tsx`（卡片状态 / 鼠标宽限 / 关闭时机）、相关测试。不改 shared / server / db / 名录端点。
- **依赖**：T03。
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；新增测试覆盖 `entityCardPosition` 下翻 / 上翻 / 左 clamp / 右 clamp、三类摘要派生、链接 = `entityDetailPath`、关闭时机（纯函数 / 源码）。
  2. `pnpm -r build && pnpm typecheck && pnpm lint` 绿；`ui-verifier` 在 1 本书 / 1 章（`ch-s01`，主会话临时插 3 条实体：温河清 / 符纹 / 无相塔）核对：三类点状下划线可见、悬停卡字段与链接、「查看档案」到达详情、关闭开关后下划线消失且悬停无卡、console 0 error、窄列页头不溢出（记录实测列宽 / actions 宽）；核对后清理夹具。
  3. 变异探针：把卡片位置 clamp 改坏、把开关关闭仍渲染卡片，测试或 UI 核对红一次。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/96-entity-highlight.md` §5 / §9、`docs/ui/DESIGN.md` `writing-page`。
