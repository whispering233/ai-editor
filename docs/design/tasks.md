# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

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
