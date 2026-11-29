# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡，完成后清卡（历史见 `CHANGELOG.md`）；未排期项进 `backlog.md`；执行纪律见 `AGENTS.md`「协作流程」。

## 当前

**无进行中的任务卡。**

未排期项与有意不做的能力项见 `backlog.md`。

## 上一轮

小说分析（纯本地文本统计，5 张卡串行，逐卡 commit + 独立复核后合入本分支）：

1. **统计内核**：`analysis/{constants,order,dictionary,tokenize,aggregate,stopwords}` + `chapters`；实体词典最长匹配（name + 假名、未软删、长度 ≥ 2）；L1–L7 清洗（保留词白名单优先）；次数 / 章级 df / 主题词覆盖率 + `min(N,…)` 门槛 + 实体豁免；db 新增 `listDocumentTexts`。测试 28 条。
2. **端点**：shared `textAnalysisResSchema` / `TextAnalysisRes`；`GET /api/v1/analysis/text`（`requireKind("novel")`、无参数、不落库、`okParsed` 自检）；db 新增 `listEntityNames`；kind 守卫探针同步。测试覆盖空书 / 软删章 / 假名整词 / 409。
3. **页面壳**：左栏第 13 项「小说分析」+ 路由 + 页头 + 二级 tab（页面 state）+ 词频表（真 `<table>` + 搜索 + 类型筛选）+ 关键词两组卡；`lib/analysis` 纯函数（筛选 / 覆盖率除零 / 覆盖率详情）。
4. **词云**：精确 pin `d3-cloud@2.0.1`；effect 内布局（SSR 空壳）、`overflow(false)`、固定种子、精灵图缓存、字体串单源；点击词切词频并填搜索；`sr-only` 等价列表、词不做 Tab 停靠点；词云为默认 tab。
5. **收口**：CHANGELOG `Unreleased`、清卡、DESIGN/设计文档与实现常量对账、backlog 补窄屏边界。

**验证口径**：`pnpm -r build` + `pnpm typecheck` + `pnpm lint` + 受影响包 `test` 全绿；端点用真实千章书实测（1000 章 / 1,573,252 字）；UI 由 `ui-verifier` 子代理实测 6 条（词云渲染 / `<title>` / 点击联动 / 关键词两卡 / 320 视口披露行 / 无横向溢出）。Windows 本机 server 全量测试剩余红为既有平台基线（EPERM / 0600 / 本地 WebDAV 403），见 `backlog.md`「开发环境」。

## 再上一轮

桌面版「帮助 → 关于」与版本更新说明（6 张卡，逐卡 commit + 独立 oracle 验证后合入本分支）：

1. **shared**：`extractReleaseNotes`（裸 semver 口径、跳过 `Unreleased`、缺 `### Highlights` 给空数组、容忍 v0.0.58 的历史坏样本）+ `releaseTagUrl` / `releaseNotesPageUrl` / `isCurrentVersion` + 项目常量（`REPO_URL` / `RELEASES_PAGE_URL` / `ABOUT_RELEASE_NOTE_LIMIT`）。
2. **desktop 关于能力**：`about-info.ts` 纯函数（零 electron 依赖）+ 菜单「关于」→ `desktop:open-about` 推送（`isDestroyed` 守卫）+ `desktop:get-about-info`（注册在 `openWindow` 内、`loadURL` 之前）+ preload 两能力。
3. **desktop 更新提示**：三枚按钮（安装 / 查看说明 / 稍后，默认与 Esc = 稍后，越界不自动安装）+ 外链走 `main.ts` 同一条 `openExternal`。
4. **client 构建内联**：vite 读仓库根 `CHANGELOG.md` → `define __RELEASE_NOTES__`（缺文件即构建红）+ `initiallyExpandedVersion`（当前版本优先，匹配不到展开第一条）。
5. **client UI**：`about-dialog.tsx`（`AboutBody` 内容体 + 弹窗外壳两半，手风琴单开、占位、环境块、外链）+ `use-about-request` + `AppShell` 挂载 + `DesktopBridge` 两能力类型。
6. **收口**：CHANGELOG（头部 `### Highlights` 约定 + 本批条目 + 回填最近 5 个已发布版本的要点）、AGENTS preload 能力面与「关于只构建期抽取」硬约束、DESIGN 的 `about-dialog` 条目、backlog 验证残留（打包态 / 真机三按钮 / 200% 缩放）、清卡。

**验证口径**：`pnpm -r build` + `pnpm typecheck` + `pnpm lint` + 受影响包 `test` 全绿；关于页像素核对走「浏览器形态 + 注入假 preload 桥」路径（真实组件与 token，真实菜单点击待下次 Windows 真机验收，已登记 `backlog.md`）；「新版本已下载」三按钮只有纯函数单测（需 win32 安装态，已登记）。

再上一轮：工具阻塞项治理（4 张卡，已全部合入）：`relation.ts` 三处无投影断言补 `SAFETY:`；`migration.ts` / `consistency.ts` / `consistency.test.ts` 四处 SQL 插值注明来源并抑制误报；`http-dispatcher.ts` 两处 `object` 参数注明与 undici `factory` / `clientFactory` 签名对齐。
