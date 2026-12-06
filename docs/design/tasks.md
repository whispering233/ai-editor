# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T06 时间轴按名过滤

- **目标**：时间轴可按事件名 / 时间点标签过滤，与现有标签筛选 AND 叠加，清空即复原。
- **改动范围**：`packages/client/src/lib/timeline.ts`（新增按名过滤纯函数，与 `filterEventsByTag` 组合）、`packages/client/src/pages/Timeline.tsx`（控件行最左加 `search-input`）、对应测试。
- **依赖**：无
- **验收**：
  1. 纯函数用例：事件名命中、时间点名命中、与标签 AND、空查询等于未筛、大小写不敏感、空组隐藏。
  2. 浏览器实测：输入后列表只剩命中项，清空复原；控件行窄幅折行不裁切（像素核对）。
- **回滚**：`git revert <sha>`
- **参考**：`docs/ui/DESIGN.md` `search-input`（过滤型）、`docs/design/backlog.md`「定位入口族」
