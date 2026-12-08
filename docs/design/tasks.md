# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 `PUT /manuscript` 支持 `force_snapshot`
- **目标**：请求带 `force_snapshot: true` 时，该次保存为**被覆盖的正文**强制压一份章快照；省略或默认行为不变；内容未变 / 409 时不产生快照。
- **改动范围**：`packages/shared/src/types/api.ts`（`manuscriptSaveReqSchema` 加可选布尔）、`packages/server/src/routes/manuscript.ts`（PUT 透传 `forceSnapshot`）、`packages/server/src/routes/manuscript.test.ts`；不改表结构。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-server test` 全绿；新增用例：两次不同内容保存的间隔小于 `CHAPTER_SNAPSHOT_MIN_INTERVAL_MS`，第二次带 `force_snapshot` → 快照 +1；不带 → 0 增量。
  2. 内容未变、`base_updated_at` 不一致（409）→ 快照份数不变。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/api/110-api-manuscript.md` §PUT、`docs/design/97-find-replace.md` §4

### T02 查找条与只读查找
- **目标**：章正文与参考资料正文的工具条可展开查找条；`Ctrl/Cmd+F` 只在编辑器焦点内接管；命中计数、上下跳、`Esc` 关闭并还焦点可用；本卡不写入正文。
- **改动范围**：`packages/client/src/lib/find-replace.ts`（新）、`packages/client/src/components/blocknote/find-replace.ts`（新）、`find-bar.tsx`（新）、`document-editor.tsx`、`editor-toolbar.tsx`、`AGENTS.md`（§数值单源登记 `FIND_*` 与 `isEditorTarget`）；不改数据库。
- **依赖**：无
- **验收**：
  1. 纯函数单测：大小写两态、空查询、单块内不跨块、`FIND_MAX_MATCHES` 截断、连续调用无残留状态。
  2. `isEditorTarget` 只认 `.bn-container`（写作 rail 搜索框 / 页头输入不接管）；条已开时再按 `Mod+F` = 聚焦全选。
  3. `pnpm --filter @whispering233/ai-editor-client test` 全绿；1280 / 360 两档浏览器核对：条不裁切、不与库 tooltip 互裁、`Esc` 关条不退专注（无灰字时仍退专注）。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/97-find-replace.md` §2–§3、`docs/ui/DESIGN.md` `writing-toolbar`

### T03 替换与强制留档接线
- **目标**：单次替换与全部替换各为一个事务（一次撤销回退）；章正文「全部替换」的那次保存带 `force_snapshot` 且一次性清除；`saving` 期间禁用全部替换；参考资料页不发该字段。
- **改动范围**：`packages/client/src/lib/find-replace.ts`、`components/blocknote/find-replace.ts`、`find-bar.tsx`、`chapter-editor.tsx`、`document-editor.tsx`；不改表结构。
- **依赖**：T01、T02
- **验收**：
  1. 单章 20 处全部替换 → 一次 `Ctrl+Z` 逐字回原文；单次替换各自一步。
  2. 全部替换 + 自动保存 → 历史 +1；防抖窗口内撤销 → 不增；409 → 不增。
  3. 参考资料页全部替换的请求体不含 `force_snapshot`（断言请求体）。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/97-find-replace.md` §4

### T04 页头动作重排（AI 辅助 Popover + 折叠 + 更多）
- **目标**：宽列动作全部直接展示；正文列窄于阈值时五枚低频动作改由「更多」承载且全部可达；三个本机开关收进「AI 辅助」Popover；页头不再有文字型控件、按钮不被裁切。
- **改动范围**：`components/manuscript/chapter-editor.tsx`、`hooks/use-element-width.ts`（新，`ResizeObserver` 单源）、`lib/chapter-header.ts`（新，阈值 + 折叠纯函数）、`AGENTS.md`（§数值单源登记新常量）；`components/ui/panel-header.tsx` **不改**。
- **依赖**：无
- **验收**：
  1. 1280（rail + 右栏展开）与 1024（会话宽 960 持久化）：页头无裁切，五枚动作均可从「更多」触发，且与按钮产生同一请求 / 同一 toast、`disabled` 同源。
  2. 拉宽窗口后自动恢复直接展示；`ai-editor:*` 无新增 key（折叠态不持久化）。
  3. `WRITING_HEADER_FOLD_MIN_WIDTH` 与 `DESIGN.md` 同值断言。
- **回滚**：`git revert <sha>`；无持久化残留。
- **参考**：`docs/ui/DESIGN.md` `writing-page`「页头动作组与『更多』」「页头按正文列宽折叠」

### T05 中栏内部保底与 rail 瞬态让位
- **目标**：默认态正文列不小于 `WRITING_CONTENT_MIN_WIDTH`；rail 拖拽上限随中栏宽收敛；放不下时 rail 瞬态让位、宽度恢复后自动回来且不写偏好。
- **改动范围**：`hooks/use-writing-rail.ts`、`lib/writing-rail.ts`（或同层纯函数）、`pages/Writing.tsx`、`hooks/use-element-width.ts`（与 T04 共用）、`AGENTS.md`（§数值单源登记新常量）；不改表结构。
- **依赖**：T04（共用测量 hook）
- **验收**：
  1. 1024 + 会话宽 960：打开写作页 rail 默认让位、正文列 ≥ 最小宽；拉宽视口后 rail 自动恢复。
  2. 让位期间点左钮 = 手动展开（取消自动态）；`ai-editor:writing-rail` 未被让位改写（前后 JSON 相等）。
  3. 纯函数单测覆盖 `rail 偏好宽 + 最小宽` 与 `+ 回差` 两档边界。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/ui/DESIGN.md`「宽度与收起」、`docs/design/97-find-replace.md` §1
