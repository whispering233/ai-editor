# 写作陪伴与诊断：2025–2026 竞品调研

> **本文档职责**：记录「作品体检 / 写作陪伴 / 上手导入」三条候选主线的竞品依据与取舍，供排期与设计引用。只保留结论、关键证据与被否候选的一句话理由；完整抓取过程不入库。
> 关联：作品体检设计见 [`../design/85-diagnostics.md`](../design/85-diagnostics.md)；候选登记见 [`../design/backlog.md`](../design/backlog.md)。

## 1. 口径

- 只核对**与「AI 是创作顾问，不是代笔」相容**的能力：结构化故事库、上下文控制、诊断 / 审稿视图、写作陪伴；不把「AI 写整章」当候选。
- 竞品功能以官方页面 / 文档 / 更新日志为准；应用商店页与百科只作旁证，标「二手」。
- 抓取时点：2026-12。GitHub 直连在本机被代理判为内网地址，仓库 license 主要来自 npm registry 与镜像 README，**未读仓库 LICENSE 原文**。

## 2. 竞品核对

| 产品 | 相关能力（官方证据） | 对我们的意义 |
| :--- | :--- | :--- |
| **Novelcrafter**（EN） | Codex（Relations / Mentions / Progressions / Tracking / Aliases）、Plan（Grid / Matrix）、Review 页的 **Appearance Heatmap / Characters per Scene**、按场景「Exclude from AI」、AI Scene Summarization、Prompt Preview。来源：[features](https://www.novelcrafter.com/features)、[changelog](https://www.novelcrafter.com/changelog) | 与我们结构最像：Codex ≈ 七类实体 + 关系；Progressions ≈ Delta；Review ≈ 体检 + 出场矩阵；「Exclude from AI」≈ 可见性控制 |
| **Sudowrite**（EN） | Story Bible（synopsis / genre / style / characters / worldbuilding / outline / scenes）、Series 共享 Characters / Worldbuilding、Visibility Settings（卡片级 / trait 级隐藏）、Chat 可留评论 / 高亮段落。来源：[Chat docs](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/chat/5vbuELXf6LZQnGfVzsEXCV.md)、[Visibility](https://write.helpkit.so/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/visibility-settings/4KL8gFeLZP6ep8keUhKVGp)、[Series](https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/series-support/3vfbZPCB1ANLm75FXmJf28.md) | 它最强的一条（AI 可改文档）正是我们的非目标；可借「段落级评论锚定」与「上下文可见性开关」 |
| **NovelAI**（EN） | Memory / Author's Note / Lorebook（激活词触发）、Context Viewer（最终上下文可视化）。来源：[Advanced Settings](https://docs.novelai.net/en/text/editor/advancedsettings) | 上下文可解释性我们已更彻底（调试页上下文报告 + prompt diff），不新增 |
| **作家助手**（阅文，CN） | 大纲总纲 / 章纲、伏笔可挂正文段落、角色卡回溯提及章节、自动纠错、历史版本、全书查找；2025-02 集成 DeepSeek-R1「辅助推演剧情走向」。来源：[百科（二手）](https://baike.baidu.com/item/%E4%BD%9C%E5%AE%B6%E5%8A%A9%E6%89%8B/24145019)、[品玩报道](https://www.pingwest.com/w/302142)、[版本页（二手）](https://www.wandoujia.com/apps/6923293/history_v15622) | 中文网文工作流的三件刚需：伏笔挂段落、角色提及、纠错；「发布 / 拼字」是平台生意，不做 |
| **橙瓜**（CN） | 大纲助手、人物卡片、时光机（历史版本）、文字校对、敏感词检测、起名。来源：[App Store](https://apps.apple.com/hr/app/%E6%A9%99%E7%93%9C/id1042545642?l=hr) | 「校对 / 敏感词」是中文作者的真实卡点，且可纯本地规则完成；词表维护责任要单独评估 |
| **彩云小梦**（CN） | 一次给三条故事走向、世界设定 + 人物词条 + 关系、故事线回溯。来源：[小米商店页](https://r.app.xiaomi.com/details?id=com.dreamilyai.app) | 与我们的「三路推演」同构；它的「直接续写」是反面参照 |
| **Campfire**（EN） | 模块化世界观、Timeline 可接自定义历法。来源：官方页连续两次抓取失败，**未逐项核对**（仅搜索摘要） | 虚构历法是我们完全没有的一层，但不在本轮范围 |

## 3. 可借的三条方向

1. **把评论钉在正文位置上**：Sudowrite Chat 可留评论 / 高亮段落，Novelcrafter 有 Marker / Highlighter。我们的 AI 目前只在聊天里说话；把「建议」锚定到段落（作者可回复 / 关闭，AI 不改正文）是最贴合定位的下一步。
2. **让作者掌控 AI 看到什么**：Sudowrite Visibility、Novelcrafter「Exclude from AI」。我们已有 `scope` 收窄与书级提示词，但缺少**实体级 / 章级**的可见性开关。
3. **把已有的结构数据变成判断**：Novelcrafter Review 的出场热力图、Progressions 的按章状态；作家助手的角色提及回溯。我们的对应数据（`appears_in` / mentions / Delta / hooks）已经存在，缺视图。

## 4. 候选清单（按量级）

| 候选 | 价值 | 量级 | 需新表 / 新端点 / 新依赖 |
| :--- | :--- | :--- | :--- |
| **作品体检**（v1：关系 / 档案 / 孤立 / 伏笔） | 让「发现矛盾」从聊天里的偶然变成产品能力 | M | 无新表；1 个只读端点；无新依赖 |
| **内联实体高亮**（人物 / 设定 / 地点名，只读装饰 + 悬停卡） | 写作时不离开正文就能查设定 | S | 无表；可能 1 个只读名录端点；无新依赖 |
| **工具结果引用卡**（`search_manuscript` / `search_entities` / `get_entity` → 可点章 / 实体） | 把 AI 的断言降级为可核查引用 | M | 无表；改 tools 返回值 + 客户端卡片；无新依赖 |
| **AI 可见性开关**（实体级 / 章级 hide-from-AI） | 作者掌控上下文；给未登场人物 / 草稿一个出口 | S–M | 加列 + 迁移；装配处过滤；无新依赖 |
| **人物 × 章出场矩阵** | 一眼看出「某人 30 章没出场」 | M | 无表；1 个只读端点；无新依赖（正文扫描成本需实测） |
| **按章状态快照**（第 N 章时这个人物是什么状态） | `computeState` 已有，缺「按任意章查看」 | M | 无表；1 个只读端点；无新依赖 |
| **中文校对 / 敏感词自检** | 发布前自检，纯本地、不调 LLM | M | 无表；1 个只读端点；词表维护责任是决策点 |
| **AI 批注层**（段落级锚点，作者可回复 / 关闭） | 最贴合「顾问」的下一步 | ~~L~~ → **M（2026-12 复核）** | 新表 + 新端点 + 装饰 UI。**两处修正**：① 锚点**不能用块 id**——块 JSON 不进模型上下文（`../api/tool-calling.md`），只能用引用原句；② `@blocknote/core` 已装 comments 体系（`ThreadStore` / `CommentMark` / 侧栏），但为「不改正文」最终弃用，见 `../design/95-annotations.md` |

> 另：书内碎片笔记（Snippets / 灵感便签）在 Novelcrafter、橙瓜、作家助手中都有；我们需要新表 + 新检索入口，当前收益低于上表，暂不列。

## 5. 开源 / 组件参考

| 项目 | License | 可用点 | 不适用点 |
| :--- | :--- | :--- | :--- |
| [novelWriter](https://github.com/vkbo/novelWriter) | GPLv3（镜像 README） | 纯文本 + 元数据语法 + 项目树 + 交叉引用 | Python/Qt、GPL、无块结构；只借引用模型 |
| [Manuskript](https://github.com/olivierkes/manuskript) | GPL-3.0（README） | Plots 作为一等实体（推进 / 解决状态） | GPL、Python/Qt、无 AI |
| [inkos](https://github.com/Narcooo/inkos) | AGPL-3.0（GitHub API 元数据，未读 LICENSE 原文） | 多阶段「写→审→改」编排 | AGPL 不可并入；自主生成正文与定位相反 |
| `pinyin-pro` | MIT | 中文实体按拼音 / 首字母排序，绕开 ICU 平台差异 | 只解决排序，不做分词 |
| `jieba-wasm` | MIT | 若分词质量被真实投诉，可不引原生依赖升级 | ≈16MB、与既定分词口径冲突，现在不引 |
| `cytoscape` / `vis-timeline` | MIT / Apache-2.0 OR MIT | 通用图 / 时间轴渲染 | 与现有 `@xyflow/react` / 自绘时间轴重复；包体大，不引 |

## 6. 明确不采纳

1. **AI 整章初稿 / 一键续写整段剧情**（Sudowrite Draft、Squibler 整本生成、彩云小梦直接续写）：与「无正文写工具」的结构性边界冲突；唯一例外是段落级灰字提议（`90-inline-completion.md`），必须守住「一段」。
2. **导入旧稿并自动抽取大纲 / 人物 / 设定**：明确非目标；抽取质量不可控，会污染后续所有分析。**注意区分**：把已有正文按章导入（不抽取要素）是另一个能力，需在 `00-master-design.md`「批量导入边界」里单独写清。
3. **平台账号 / 社群 / 发布 / 拼字**：与本地优先和「不做平台账户与社群」冲突，且会引入运维面。

## 7. 未验证 / 来源质量

- Campfire 官方页连续两次抓取失败 → 模块清单与历法细节**未逐项核对**。
- GitHub 直连不可用 → `inkos` / `novelWriter` / `Manuskript` 的 license 来自 npm registry、镜像 README、搜索摘要，**未读仓库 LICENSE 原文**。
- 中文竞品的 AI 边界（描写润色是否直接替换正文、三条走向是否可直接采纳）只读到应用商店文案，**未读官方交互说明**。
- Sudowrite Chat 的「可编辑文档」是官方 docs 直述，与「顾问」定位冲突；我们只借「评论 / 高亮锚定」，不借写入能力。

## 8. 来源

- Novelcrafter: <https://www.novelcrafter.com/features>、<https://www.novelcrafter.com/changelog>
- Sudowrite: <https://docs.sudowrite.com/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/chat/5vbuELXf6LZQnGfVzsEXCV.md>、<https://write.helpkit.so/using-sudowrite/1ow1qkGqof9rtcyGnrWUBS/visibility-settings/4KL8gFeLZP6ep8keUhKVGp>
- NovelAI: <https://docs.novelai.net/en/text/editor/advancedsettings>
- 作家助手: <https://baike.baidu.com/item/%E4%BD%9C%E5%AE%B6%E5%8A%A9%E6%89%8B/24145019>、<https://www.pingwest.com/w/302142>
- 橙瓜: <https://apps.apple.com/hr/app/%E6%A9%99%E7%93%9C/id1042545642?l=hr>
- 彩云小梦: <https://r.app.xiaomi.com/details?id=com.dreamilyai.app>
- 开源 / npm: <https://github.com/vkbo/novelWriter>、<https://github.com/olivierkes/manuskript>、<https://github.com/Narcooo/inkos>、<https://registry.npmjs.org/pinyin-pro/latest>、<https://registry.npmjs.org/jieba-wasm/latest>
