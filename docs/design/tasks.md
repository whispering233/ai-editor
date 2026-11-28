# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡，完成后清卡（历史见 `CHANGELOG.md`）；未排期项进 `backlog.md`；执行纪律见 `AGENTS.md`「协作流程」。

## 当前

**无进行中的任务卡。**

## 上一轮

最近一轮（工具阻塞项治理，4 张卡，已全部合入）：`relation.ts` 三处无投影断言补 `SAFETY:`，`entities` 投影断言经 `pnpm typecheck` 实证多余后删除；`migration.ts` / `consistency.ts` / `consistency.test.ts` 四处 SQL 插值注明来源并抑制误报；`http-dispatcher.ts` 两处 `object` 参数注明与 undici `factory` / `clientFactory` 签名对齐。抑制口径已登记进 `AGENTS.md`「测试与验证」；pi-lens 对这 5 个文件 0 diagnostics（2 条为 `pi-lens-ignore` 显式抑制）。

再上一轮两批并行完成：服务端第二轮工程治理（13 张卡，逐卡验证）与前端补漏 + 清账（五张卡：人物详情离开守卫 / 切章卸载 flush 可见 / 样式账本清零 / 失败不伪装成空态 / 错误文案收尾）。变更事实见 `CHANGELOG.md`；契约见 `docs/ui/DESIGN.md`，新增的代码级硬约束（项目上下文正名、聚焦上下文与迁移模块的归属、响应自检与单例自愈单源、备份条目形状、批量计数查询、数值常量单源、注释不写行号）已登记进 `AGENTS.md`。

- 未排期项见 `backlog.md`：§前端/UI（含三条「需要真实失败才能看到」的验证残留）、§服务端工程（`serveStatic` 换芯、对外口径三项、`knip`、软删级联两份、大纲 `summary` 无服务端上限等）。
- 本轮明确不做、已登记能力项：键盘可达性族 / 定位入口族 / 首访外观三件 / 画布右键菜单 / 红淡底与 `bg-muted` 状态标记的对比度。
