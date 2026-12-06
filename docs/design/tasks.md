# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，未排期项进 `backlog.md`，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T04 backlog 卫生与 lint 纪律
- **目标**：backlog 只留未排期项——已交付条目删掉或只留未做项；设计文档不再留跑不了的 lint 纪律。
- **改动范围**：`docs/design/backlog.md`、`docs/ui/DESIGN.md`；不改代码。
- **依赖**：无
- **验收**：
  1. 删 2 条纯已交付（「关联页端点类型徽标的中文名」「~~分离运行时释放与提案仓清理~~」），7 条改写为只留未做项（写作 rail 扩展 / 大纲树筛选 / 伏笔已写未回收 / 命令面板 / 来源卡落库 / Windows 自动更新闭环 / 参考资料正文检索）；`grep -c "^- \*\*" docs/design/backlog.md` 相比执行前下降。
  2. `pnpm dlx --package @google/design.md designmd lint docs/ui/DESIGN.md` 输出 `errors: 0`，与 `DESIGN.md` 两处写法逐字一致；backlog 不再含 `designmd lint` 条目。
  3. `grep -n "已交付\|✅" docs/design/backlog.md` 的命中全部落在「有意保留」「测量工具」两节内。
- **回滚**：`git revert <sha>`；无数据迁移。
- **参考**：`docs/design/backlog.md` 文首纪律、`docs/ui/DESIGN.md` §Iteration Guide。
