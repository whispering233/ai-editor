# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，不做 / 否决进对应设计文档，协作纪律见 `AGENTS.md`）。

## 当前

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
