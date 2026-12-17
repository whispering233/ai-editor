# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

### T06 UI/Store 条件与事件分派收敛
- **目标**：2 处行为等价重构：`stores/chat.ts` 的 `onEvent` 拆事件分派表并收敛 `isCurrentStream` 守卫；`Outline.tsx` 的 5 层 JSX 条件链拆具名子组件/早退。
- **改动范围**：`packages/client/src/stores/chat.ts`、`packages/client/src/pages/Outline.tsx` 及必要对应测试；不改其他页面。
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm --filter @whispering233/ai-editor-client exec vitest run src/stores/chat.test.ts src/pages/outline.test.tsx src/pages/page-wiring-guards.test.ts src/components/character/character-detail-wiring.test.ts` 全绿。
  2. `pnpm typecheck`、`pnpm lint` 全绿；`git diff` 仅限上述文件，无新增注释。
  3. 独立验证 oracle 复核行为等价（SSE 事件与流身份守卫、停止生成语义、大纲空态/加载/错误/筛选空态分支逐项相同）通过。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/30-agent-loop.md` §5–§6、`docs/ui/DESIGN-layout-components.md` `outline-page`

### T07 许可证迁移为 MPL-2.0
- **目标**：仓库许可证迁移为 MPL-2.0（SPDX `MPL-2.0`），发布包随附许可证文本；不改历史 CHANGELOG、版本号、发布脚本与桌面安装器。
- **改动范围**：根 `LICENSE`；根与 `packages/{agent,client,db,desktop,server,shared,tools}/package.json` 的 `license` 字段；`packages/{shared,db,tools,agent,server}/LICENSE`；`README.md` License 段。
- **依赖**：无
- **验收**：
  1. 根 `LICENSE` 为官方 MPL-2.0 全文；8 个 `package.json` 的 `license` 均为 `"MPL-2.0"`；`README.md` License 段为 `[MPL-2.0](LICENSE) © 2026 whispering233`；5 个发布包 `LICENSE` 与根逐字节一致。
  2. 对 5 个发布包执行 pack 到临时目录，逐一核对 tarball 内 `package/LICENSE` 存在且内容与根一致（若环境受限按实测记录，不编造）。
  3. 独立验证 oracle 复核：除历史 CHANGELOG 与第三方依赖说明外无 MIT 残留；未改动发布脚本、版本号、桌面安装器。
- **回滚**：`git revert <sha>`；无数据迁移
- **参考**：`docs/design/build.md`「正式发布链路」
