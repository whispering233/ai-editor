# 项目概览页：竞品参考与书级故事字段（2026-12）

本文件只记录**决策依据**：概览页为什么这么切、书级三个故事字段为什么这样分工。落地方案见 `../ui/DESIGN-pages.md`「项目概览页」与 `../design/10-data-model.md` §17。

## 1. 概览 / 首页布局参考

| 产品 | 事实 | 可借鉴 |
| :--- | :--- | :--- |
| Scrivener | 无项目首页；Corkboard 卡片只放 title + synopsis，Inspector 放单条详情，统计另开窗口 | 概览不承载长文编辑 |
| Novelcrafter | 进书落 Plan 视图；书本级元数据只有标题 / 作者 / 系列 / 语言 / 封面，故事资料在 Codex | 概览只放导航 + 少量元信息 |
| Plottr | Project 页 = Name / Genre / Premise / Theme 四个**短字段** + 书列表 | 字段做成「标签 + 值」紧凑行，而不是一字段一张大卡 |
| Sudowrite | Story Bible 竖排固定顺序（Braindump → Synopsis → Genre → Characters → Worldbuilding → Outline → Scenes），**明确写「AI 会读」**，Synopsis 空则下游回落 Braindump | 字段顺序即语义层级；长文在上游、短摘要在下游 |
| Dabble | 无首页；右栏 Goals & Stats 放目标、截止日、近 30 天柱图 | 统计做成小面板，而不是四张大卡 |
| Linear Home | 聚合待办 / 近期活动 / 项目更新（二手教程，UI 变动快，落地前需人工复核） | 按「我接下来做什么」排序，而非按数据类别 |

### 采纳的三条规则

1. **一卡一事、面积即优先级**：一屏只留一张跨列主卡；全等大卡等于没有主角。
2. **一套栅格一套间距**：跨列卡只用 2 列宽（`2×1` / `2×2`）、横向成对出现，gap 单值——两列网格右侧留空的根因就是两张跨列卡。
3. **密度靠层级**：可密，但要有强弱对比、一致对齐与渐进披露；验收 = 单屏放完最重要信息。

**三个反模式**：四张同尺寸计数大卡；每区块自带内距 / 圆角 / 标题字号（「没对齐」的真因）；首页默认展开长文编辑框。

## 2. 书级故事字段的语义层级

行业惯例是**单向收敛链**：concept → premise → logline → synopsis。

- **LMU 编剧指南**（已核对原文）：hook（≈6 词）→ **logline（1–3 句）→ premise（比 logline 再进一步，含人物与冲突）** → synopsis（3 段）→ treatment（5–20 页）。
- **PAGE Awards**：logline ≤ 50 词、只给 hook 不铺情节——与 LMU 的「premise 更长」不是同一套口径。
- **Plottr**：premise 与 theme 是书级两个并列短字段。
- **Sudowrite**：Braindump（自由长文）→ Synopsis（人物 / 目标 / 冲突 / 起止 / 主题），并明确 Synopsis 会被 AI 读取、为空时下游回落 Braindump。

**结论**：`premise` 不能承诺「一句话」（两派口径冲突），保持本仓既有用法（一段）最省事；新字段命名为 `logline`（一句话主线，最短、进提示）与 `storyConcept`（故事构思，最长、不进提示）。**不做自动同步**：静默覆盖原文会丢稿，且每次改写都会让提示词前缀漂移一次。

**不采纳**：「Synopsis 空则回落 Braindump」——让提示词内容随两个字段联动，前缀不再稳定；`storyConcept` 每轮注入——长文成本与「上限 1000 字」的既有预算判断直接冲突（该字段现仅存库、不进系统提示，现行上限 `MAX_PROJECT_STORY_CONCEPT_CHARS` = 5000）。

## 3. 证据等级

- **已核对原文**：LMU LibGuides · Screenwriting；Sudowrite · What is Story Bible；Plottr · Project (Series) Overview。
- **仅转述**：Scrivener 3 手册、Novelcrafter 官方教程、Dabble 帮助中心、Linear Home 教程。
- **未核实、已剔除**：Campfire 项目首页（抓取被拦）；第三方教程称 Novelcrafter 建书需填 logline（与官方文档不符）。

### 来源

- <https://libguides.lmu.edu/c.php?g=324079&p=2174142>
- <https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/what-is-story-bible/jmWepHcQdJetNrE991fjJC>
- <https://docs.plottr.com/article/99-project-series-overview>
- <https://www.literatureandlatte.com/docs/Scrivener_Manual-Mac.pdf>
- <https://www.novelcrafter.com/courses/ultimate-beginners-guide/create-novel>
- <https://help.dabblewriter.com/en/articles/4467421-the-right-hand-nav-menu>
- <https://www.storylane.io/tutorials/how-to-use-linears-home-view>
- <https://pageawards.com/ezine/logline_screenwriters_ezine_issue4.pdf>
