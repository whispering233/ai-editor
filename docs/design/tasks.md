# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T01 Ctrl+S 不再抢在在途保存之前

- **目标**：保存进行中按 Ctrl+S 不会生成缺少这次改动的存档；长按 Ctrl+S 不再漏出浏览器原生保存框。
- **改动范围**：`packages/client/src/lib/save-shortcut.ts`（`preventDefault` 提到 `e.repeat` 判断之前）、`packages/client/src/lib/save-shortcut.test.ts`、五处「保存中」门禁改为 `return false`：`pages/OutlineDetail.tsx`、`pages/EntityDetail.tsx`、`pages/TimelineDetail.tsx`、`pages/ReferenceDetail.tsx`、`components/character/character-detail.tsx`；不改 `SaveHandler` 契约、不改各页失败 UI。
- **依赖**：无
- **验收**：
  1. `pnpm --filter @whispering233/ai-editor-client test` 全绿；`save-shortcut.test.ts` 新增「handler 返回 `undefined` 时不触发存档」「`e.repeat` 帧也 `preventDefault`」两条用例。
  2. 五处门禁分支返回 `false`：`rg "if \(.*saving\) return false" packages/client/src` 命中 5 处，`rg "if \(.*saving\) return;" packages/client/src` 命中 0 处。
- **回滚**：`git revert <sha>`
- **参考**：`docs/ui/DESIGN.md` §Components `save-status`；`docs/design/backlog.md`「Ctrl+S 存档」

### T02 浏览器形态关窗 / 刷新提示未落盘改动

- **目标**：浏览器形态下有未落盘改动时，刷新 / 关标签页被浏览器原生提示拦一次；桌面形态行为不变（仍走 flush 握手）；无改动时不打扰。
- **改动范围**：新增 `packages/client/src/lib/unsaved-changes.ts`（多来源登记 + `hasUnsavedChanges()` + 仅浏览器形态挂 `beforeunload`，source 键避免多处互相覆盖）及其测试；`packages/client/src/hooks/use-leave-guard.ts` 在 dirty 变化时同步 `setUnsavedChanges("guard", dirty)`；`packages/client/src/components/manuscript/chapter-editor.tsx` 按 `saveState ∈ {pending, saving}` 上报（四态单源 = `components/ui/save-status.tsx`）。不改桌面主进程 / preload / flush 通道；练习稿与自由练习不在本批（已登记 `backlog.md`）。
- **依赖**：无
- **验收**：
  1. `unsaved-changes.test.ts`：多源任一脏即真、全干净为假、源撤销后回落；源码断言「`beforeunload` 只在 `desktopBridge() === null` 时注册」。
  2. 浏览器实测（`pnpm -r build` 后整页重载）：写作页输入后直接刷新 → 出现原生离开提示；等自动保存落盘后再刷新 → 不提示；桌面形态不出现该提示。
- **回滚**：`git revert <sha>`
- **参考**：`docs/ui/DESIGN.md` `settings-leave-guard`（关窗 / 刷新分形态）；`docs/design/50-desktop.md` §1.1

### T03 大纲树搜索（定位型，共享纯函数）

- **目标**：千章书里按标题 / 摘要找到卷、章、场并跳到该节点（选中 + 展开祖先 + 3s 高亮），不改变树的可见性与折叠基线。
- **改动范围**：新增 `packages/client/src/lib/outline-search.ts`（`matchOutlineNodes(nodes, query, options?)`：匹配 title + summary、大小写不敏感、跳过 `deleted`、`options.types` 收窄、返回 `{ id, type, title, path, field }`、最多 8 条）及测试；`packages/client/src/pages/Outline.tsx`（rail header 下搜索行 + 内联命中列表 + 复用 `focusOutlineNodeId`）。不改 `lib/outline-tree.ts` 的筛选语义、不改树结构编辑。
- **依赖**：无
- **验收**：
  1. `outline-search.test.ts`：标题 / 摘要命中、大小写、空查询空结果、跳过软删、`types` 收窄、路径可用于展开祖先。
  2. 浏览器实测：输入章名 → 点命中项 → 树展开祖先 + 高亮 + URL 变 `#/outline/:id`；清空搜索不移动滚动、不改折叠；筛选生效时只在筛选结果内命中并显示提示行。
- **回滚**：`git revert <sha>`
- **参考**：`docs/ui/DESIGN.md` `outline-page`「rail 搜索行」、`search-input`

### T04 写作页卷章栏搜索（定位型，点选才跳）

- **目标**：写作页 rail 能按卷名 / 章名找到章；逐字输入不切章，点命中项才跳。
- **改动范围**：`packages/client/src/components/writing/chapter-rail.tsx`（搜索行 + 命中列表，状态由页面传入）、`packages/client/src/pages/Writing.tsx`（state + `matchOutlineNodes(outline.children, q, { types: ["volume", "chapter"] })` + 点卷命中展开卷、点章命中 navigate）。
- **依赖**：T03
- **验收**：
  1. 命中按阅读序；章命中带卷号、卷命中带「N 章命中」；点卷只展开不 navigate。
  2. 浏览器实测：逐字输入时不产生 `GET /manuscript/*`；点章命中才切章。
- **回滚**：`git revert <sha>`
- **参考**：`docs/ui/DESIGN.md` `writing-page`「卷章导航栏 · 搜索行」

### T05 大纲画布搜索（定位型，fitView）

- **目标**：画布按章名定位卡片：点命中项后视口 fit 到该卡并选中，不改变筛选与摆位。
- **改动范围**：`packages/client/src/pages/OutlineCanvas.tsx`（左上工具条顶部搜索格 + 命中列表 + `useReactFlow().fitView({ nodes: [{ id }], maxZoom: 1 })` + 选中态）。
- **依赖**：T03
- **验收**：
  1. 命中按阅读序；空查询不改视口、不改筛选。
  2. 浏览器实测：点命中项后该卡进入视口且带选中描边；刷新后视口停在该卡（fit 与手动平移等价，写回 `ai-editor:canvas:{projectId}`）。
- **回滚**：`git revert <sha>`
- **参考**：`docs/ui/DESIGN.md` `outline-canvas`「搜索」

### T06 时间轴按名过滤

- **目标**：时间轴可按事件名 / 时间点标签过滤，与现有标签筛选 AND 叠加，清空即复原。
- **改动范围**：`packages/client/src/lib/timeline.ts`（新增按名过滤纯函数，与 `filterEventsByTag` 组合）、`packages/client/src/pages/Timeline.tsx`（控件行最左加 `search-input`）、对应测试。
- **依赖**：无
- **验收**：
  1. 纯函数用例：事件名命中、时间点名命中、与标签 AND、空查询等于未筛、大小写不敏感、空组隐藏。
  2. 浏览器实测：输入后列表只剩命中项，清空复原；控件行窄幅折行不裁切（像素核对）。
- **回滚**：`git revert <sha>`
- **参考**：`docs/ui/DESIGN.md` `search-input`（过滤型）、`docs/design/backlog.md`「定位入口族」
