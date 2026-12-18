# 小说分析：技术调研（2026-11）

> **本文档职责**：记录「小说分析」页面的**决策依据**——分词方案、词云实现、关键词算法与停用词选型、竞品指标取舍。只保留结论、关键实测、来源与被否候选的一句话理由；完整调研过程（含未采用候选的长篇论证）不入库。
> 设计口径见 [`../design/80-text-analysis.md`](../design/80-text-analysis.md)；端点见 [`../api/150-api-analysis.md`](../api/150-api-analysis.md)。

**标注约定**：`【直证】`= 读到的官方文档 / 源码 / registry 元数据；`【实测】`= 本机跑出来的数字；`【推断】`= 基于前两者的工程判断。

---

## 1. 中文分词选型

### 1.1 结论

采用 **`Intl.Segmenter("zh-CN", { granularity: "word" })` + 本书实体词典最长匹配覆盖**，不引入中文分词依赖。

### 1.2 候选对比

| 候选 | 原生 / 编译 | Electron 打包 | 中文质量 | 用户词典 | License | 体积 | 结论 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`Intl.Segmenter`（ICU）** | 内置，零依赖 | **零风险** | 通用词正确；人名 / 自造复合词会碎 | ✗（需自己做覆盖层） | 随运行时（Unicode License） | 0 | **采用** |
| `@node-rs/jieba` | N-API 预编译（含 win32-x64） | 与 `npmRebuild:false` 相容，但要求打包器**不 inline**、`.node` 需 unpack | 优于 ICU | ✓ `loadDict`（合并语义） | MIT | +12.5MB（dict 5.07MB + idf 6.2MB） | 备选升级项，本次不引 |
| `jieba-wasm` | 纯 WASM | 低风险 | 同 jieba-rs | ✓（全局单例） | MIT | +16MB | 不引（体积大、无 TF-IDF） |
| `nodejieba` | node-gyp / 按 Node ABI 发预编译 | **高风险**（Electron 下回落编译，Windows 需 VS） | 同 jieba | ✓ | MIT | +20.9MB | 淘汰 |
| `segmentit` / `node-segment` | 纯 JS | 零风险 | 盘古词库较旧 | ✓ | MIT / 字段与文件矛盾 | +15.7MB / +3.5MB | 淘汰（停更、无关键词） |
| `novel-segment` | 纯 JS | 零风险 | 面向小说语料 | ✓ | ISC | +35.5MB + 重依赖树 | 淘汰（体积与依赖树不划算） |
| `tiny-segmenter` | — | — | **日语分词器** | ✗ | 非标准 | — | 淘汰（不是中文） |
| HanLP JS 端口 | JVM 桥 | 不可行 | 高 | ✓ | Apache-2.0 | 100MB+ | 淘汰（违背离线） |

### 1.3 关键事实

- **`Intl.Segmenter` 在 Electron 可用**【直证】：Electron 的 `BUILD.gn` 把 Chromium 的完整 ICU 数据 `icudtl.dat` 打进框架资源；ICU User Guide 明确中日泰是**词典法**切词。网上"`Intl.Segmenter` 对中文只按字切"的文章与官方文档和【实测】都冲突，判为不可靠。
- **词典覆盖的收益是决定性的**【实测】：ICU 把人名切碎（裴初霁 → 裴 / 初 / 霁），单字过滤会把角色名整体吃掉；叠加实体词典后，千章测试书里 10 个人物名全部整词命中（如「裴无咎」226 次）。
- **词典覆盖的成本可忽略**【实测】：单次扫描的正则交替集，1.57M 字下 65 条词典 4ms、5,506 条词典 9ms（无退化）。
- **未建档的生词仍是短板**【实测】：正文里反复出现但没建成实体的自造词（骨笛 / 符纹）依旧会碎（骨 + 笛），因为 ICU 词典里没有它们。

### 1.4 被否方案的一句话理由

- `@node-rs/jieba`：换来的精度提升覆盖不到本次唯一的产品级痛点（人名 / 设定词），而那已经由实体词典解决；代价是 +12.5MB、打包 externals 与 `.node` unpack、pnpm 路径坑。
- `nodejieba`：预编译件按 Node ABI 命名，Electron 下回落源码编译，Windows 需要 VS + Python。
- `segmentit` / `node-segment` / `novel-segment`：停更或体积 / 依赖树不划算，且都没有比 ICU + 词典覆盖更好的性价比。
- `tiny-segmenter`：日语分词器（npm `keywords: Japanese`），被中文"教程"误传。

---

## 2. 词云实现

### 2.1 结论

采用 **`d3-cloud@2.0.1`（精确 pin）只做布局**：它输出坐标，渲染 / 配色 / 交互全部自写。这是「图表不引第三方库」契约的**唯一例外**，理由 = 它是布局算法而非图表库（无渲染、无主题、无坐标轴、0 运行时依赖、5.5KB gzip）。

### 2.2 候选对比

| 候选 | License | 体积 | React 19 | 结论 |
| :--- | :--- | :--- | :--- | :--- |
| **`d3-cloud` 2.0.1** | BSD-3 | 14.5KB min / 5.5KB gzip，0 依赖 | 无关（无 React 依赖） | **采用（精确 pin）** |
| 纯 CSS 权重云 | — | 0 | 原生 | 基线备选（窄栏可读性更好，观感不是"云"） |
| 自写螺旋 + 包围盒碰撞 | — | ~2–3KB 源码 | 原生 | 备选（零依赖，但要自己维护布局与降级口径） |
| `@visx/wordcloud` | MIT | 8.2KB | peer 支持 19 | 淘汰（只是 d3-cloud **v1** 的 30 行胶水） |
| `wordcloud2.js` | MIT | 11.5KB | 无关 | 淘汰（**不返回坐标**，只能它自己画；模块顶层摸 `window`） |
| `react-wordcloud` | MIT | 107KB | peer 锁 React 16 | 淘汰（2020 年停更） |

### 2.3 关键事实

- **窄栏放不下是硬约束**【实测 + 直证】：d3-cloud 官方基准中 320 词 @512×384 平均只放下 29 个；我们在 320px 宽下实测（当时候选数 = 60）：320×240（字号 40→12）放 **27/60**、320×320（字号 34→11）放 **43/60**、640×480 放 **60/60**。
- **中文字形不会压字**【实测】：精灵图与 SVG 渲染使用同一字体串（实测当时以 `Microsoft YaHei` 打头；现行 `WORD_CLOUD_FONT_FAMILY` 以 `PingFang SC` 打头）时，320px 密排下逐字检查无重叠；汉字满格等宽、无 kerning，包围盒 / 掩码与实际字形几乎重合。
- **坐标系**【直证】：布局坐标以 0 为中心；文字位置是**水平中心 on alphabetic baseline**（不是几何中心）⇒ SVG 要 `text-anchor="middle"`，不要用 `dominant-baseline="central"`。
- **字体一致性**【直证】：v2 用 canvas 掩码做碰撞，文档要求"精灵图与渲染用同一字体族 / 字重 / 字号"；字体串不一致会静默压字。v2 在字体无法解析时会直接抛错（早失败）。

### 2.4 被否方案的一句话理由

- 纯 CSS 权重云：观感不是"词云"；作为**无障碍兜底列表**保留（词云卡内的 `sr-only` 有序列表）。
- 自写螺旋：中文包围盒近似无损、实现约 150–250 行，是零依赖路线里唯一可接受的空间云；本次选 d3-cloud 省掉这部分，登记为备选。
- `@visx/wordcloud` / `wordcloud2.js` / `react-wordcloud`：前者锁在 v1、中者不返回坐标、后者停更且锁 React 16。

---

## 3. 关键词算法与停用词

### 3.1 结论

- **全书主题词**用「覆盖率 + 次数 + 门槛」，**不用**章级 IDF；分组（专有词 / 普通词），实体词豁免门槛。
- **章级特征词**（BM25 饱和 TF-IDF）留给后续版本，不在本次范围。
- **停用词** = 百度表（过滤后）∪ 自建三表（虚词 / 小说套话 / 语气拟声），保留词白名单优先。

### 3.2 为什么"全书关键词"不能用章级 IDF

以章为文档时，`df`（出现在多少章）与"主题性"同向：`df` 高 = 贯穿全书 = 主题词；`df` 低 = 章节局部词。而 IDF 的语义正好相反（`df` 越低权重越高）。两个致命后果：

1. **主角归零**：长篇里主角几乎每章都出现，`ln(N/df) = ln(1) = 0`。
2. **排序噪声爆表**：只出现 1 章的高频碎片（错切的人名、单章集中的招式名）按 `ln(N/1)` 拿到上界分，反超真专名。

平滑 IDF（`ln((N+1)/(df+1)) + 1`）能救数值（N=1000 时值域 1.0–7.21），但**救不了语义错配**——所以主题词用覆盖率，章级才用 IDF。

### 3.3 公式与参数（本次采用的口径）

```text
主题词（全书）
  排序: coverage = chapters / N（主序）；count（次序）；同分按词码元序
  门槛: chapters ≥ min(N, max(最小覆盖章数, ceil(最小覆盖率 × N)))
        count ≥ 最小出现次数
        （三个门槛是配置项，缺省值见 80-text-analysis.md §5.2）
        （min(N, …) 是短书保护：章数不足时不会把榜单整张清空）
  豁免: kind = entity 不受门槛限制

章级特征词（后续版本，BM25 饱和 TF-IDF）
  idf(w) = ln((N + 1) / (df(w) + 1)) + 1
  score  = idf × c·(k1+1) / (c + k1·(1 - b + b·len(ch)/avg_len))
  k1 = 1.2, b = 0.75（章长变异大时 b = 0.6）
  闸门: df ≥ 2, 全书 count ≥ 4, 章内 count ≥ 2
```

**不做 TextRank / YAKE / RAKE**：TextRank 全书一次要建数百万条共现边、且拿不到跨章信息（df 免费提供）；YAKE 的 casing 特征在中文恒为 0、position 特征与章序无因果；RAKE 依赖"停用词 / 标点作短语边界"的拉丁语前提，中文必须先分词。

### 3.4 停用词表（选型与 provenance）

| 表 | 体积 | CJK 条数 | 单字 / 两字 | 授权 | 采用 |
| :--- | ---: | ---: | :--- | :--- | :--- |
| **百度停用词表** | 9,131 B | **842**（过滤 553 条英文 / 符号后） | 174 / 621 | **上游仓库无 LICENSE 文件**（只有文本 + README） | **采用**（主表） |
| 哈工大表 | 5,273 B | — | 含 236 条符号 | 未声明 | 不采用（符号条目在分词后零命中） |
| 四川大学表 | 7,597 B | — | 含长成语 | 未声明 | 不采用（成语是风格特征，删掉丢信号） |
| stopwords-iso `zh` | 4,960 B | — | — | MIT（仅覆盖其编排） | 不采用（`raw/` 内打包上游表，授权追溯不到词条） |
| jieba 自带 `STOP_WORDS` | — | **0**（37 条全英文） | — | MIT | 不采用（中文零覆盖） |
| 自建三表 | < 15 KB | 246 条（94 / 107 / 45） | — | 本项目自写 | **采用**（叠加上去） |

**事实与口径**：

- 百度表**不含** `说道 / 心中 / 不由得 / 微微 / 顿时`【实测】⇒ 自建套话表是必需的，不能只靠公开表。
- 百度表**包含** `了解 / 没有 / 可以 / 有点`【实测】⇒ `了解` 进保留词白名单（合法实词）；`没有 / 可以 / 有点` 按停用词处理（词频榜上纯噪声）。
- 来源仓库 `goto456/stopwords` **没有 LICENSE 文件**【直证】。本仓库的使用口径：**只登记 provenance（来源 URL + 抓取日期 + 我们的过滤 / 增补），不声称词条本身有授权**。

**清洗管线**（详见 `docs/design/80-text-analysis.md` §3.3）：单字丢弃（实体豁免）→ 停用词整词命中（保留词优先）→ 首尾功能字（`的了着过地得`）→ 全功能字 / 数词。**不做字符级替换**——那会毁掉「了解 / 目的 / 着火 / 过道 / 地牢 / 得手 / 的确」。

### 3.5 伪关键词陷阱（本次已规避的）

| 现象 | 成因 | 对策 |
| :--- | :--- | :--- |
| 榜首是「说道 / 心中 / 不由得」 | 套话词性是 `v/n/d`，POS 与公开停用词表都挡不住 | 自建小说套话表 |
| 主角名排不进榜 | 别名分散 + 分词切碎 | 实体词典覆盖 + 单值 alias；称谓级变体 v1 不归一 |
| 「慕容」这类碎片霸榜 | 生僻名被切成两半 | 实体词典覆盖 + 单字过滤 |
| 「她的 / 着了 / 了三」进榜 | 字级 n-gram 或字符级替换 | 整词判定 + 首尾功能字规则（实测能清掉 `了三 / 下了 / 快得`） |
| 一次性招式名霸榜 | 单章集中出现 | 覆盖率门槛 `df ≥ 3`（实体豁免） |
| 代词占榜首 | 对白密度高 | 停用词表（代词全收） |

---

## 4. 竞品与指标取舍

### 4.1 事实：中文商业写作工具没有"文本分析页"

- 番茄作家助手 / 阅文作家助手的「数据分析」= **平台表现数据**（读完率 / 追读率 / 流失率 / 收益），文本侧只有错字检测与码字日历【直证：官方商店描述 + 官方更新说明转载】。
- 纯码字工具（墨者 / 橙瓜 / 灯果 / 壹写作）只有**字数 / 速度 / 码字日历**【直证：下载站功能清单，非官方页】。
- 真正做中文文本统计的是第三方"拆书"工具与开源库（HarvestText 2.6k★ 一类），指标高度一致：章节字数、句长、对话占比、高频词 / 重复词、人物出场次数。

### 4.2 英文工具的纯文本统计收敛到同一小撮

| 产品 | 与纯统计相关的能力 |
| :--- | :--- |
| Scrivener | 章节最短 / 最长 / 平均长度（找失衡）；词频工具**只统计当前视图** |
| ProWritingAid | Overused Words / All Repeats / Echoes（近距重复）/ Sentence Length；**没有情感曲线报告**，最接近的是 Pacing |
| AutoCrit | dialogue 占比（并与已出版作品对比）、strong writing、repetition、pacing |
| Novelcrafter | Review 页：字数 + 按场景字数 + 人物出场热力图（官方标 **experimental**） |

### 4.3 用户侧最有信息量的两条证据

1. Scrivener 论坛用户对词频工具的真实评价：**"我在用，但必须先能过滤常用词"**、会按次数排序并从低频往上扫抓错别字【直证：论坛帖】⇒ **裸词频榜没人用，可过滤 / 可排序 / 可定位的词频有人用**。
2. 一个作者自建的分析工具在三个版本里**主动删掉了中文分词、矩形树图、散点图**，保留统计 + 高频字串 + 目标词追踪【直证：README 的版本演进】⇒ **图表种类不是价值来源**。

### 4.4 反面清单（本次不做，理由）

| 指标 | 不做的理由 |
| :--- | :--- |
| 情感曲线 / 节奏评分 | 无 ground truth、不可行动化、成本不是一次性；厂商自己的降级路径承认"<500 字跳过节奏建模只做基础词频" |
| 句法复杂度 / 九类句式 | 需要句法分析；产出是"文风指纹"，用户拿不到可执行动作 |
| 可读性评分 | 中文无公认口径，自造 0–100 分等于发明一把没校准的尺子 |
| 平台数据（读完率 / 追读率） | 无公开 API，规划了就是永远做不完的爬虫 |
| 词云（作为唯一指标） | 是展示层不是指标：不排序、不定位；必须配精确清单（本次已配词频表 + 交叉跳转） |

### 4.5 本次范围之外的候选

章节字数分布（最长 / 最短 / 平均、异常章）、对话占比、句长分布、近距重复词 / 口头禅、人物出场统计——全部纯计数、竞品里真正被用，但需要新 tab 与新的交互（选章 / 阈值榜），不属于"三个视图"的范围。

---

## 5. 来源

### 分词

- ICU User Guide — Boundary Analysis（中日泰词典法切词）: https://unicode-org.github.io/icu/userguide/boundaryanalysis/
- Electron `BUILD.gn`（`icudtl.dat` 进框架资源）: https://github.com/electron/electron/blob/468c01b8153b99079f3f99f966530ac664c71fea/BUILD.gn
- `@node-rs/jieba` registry（MIT / napi targets / 11.3MB）: https://registry.npmjs.org/@node-rs/jieba/latest
- jieba-rs `load_dict` 文档（合并而非重置）: https://docs.rs/jieba-rs/latest/jieba_rs/struct.Jieba.html
- `nodejieba` registry（按 Node ABI 发预编译件）: https://registry.npmjs.org/nodejieba/latest
- `segmentit` / `node-segment` / `novel-segment` / `tiny-segmenter` registry 元数据（License / 体积 / 发版时间）

### 词云

- `d3-cloud@2.0.1` registry（BSD-3 / 0 依赖 / ESM-only / 自带 index.d.ts / 129KB unpacked）: https://registry.npmjs.org/d3-cloud/2.0.1
- d3-cloud README（sprite 复用、字体一致性、overflow / bounds、SVG 渲染）: https://cdn.jsdelivr.net/npm/d3-cloud@2.0.1/README.md
- d3-cloud BENCHMARKS（220 词 @2048×1536 = 132ms；320 词 @512×384 只放 ~29 个）: https://cdn.jsdelivr.net/npm/d3-cloud@2.0.1/BENCHMARKS.md
- `@visx/wordcloud` 源码（封装 d3-cloud v1）: https://cdn.jsdelivr.net/npm/@visx/wordcloud@4.0.0/esm/useWordcloud.js
- `wordcloud` API.md（不返回坐标、hover / click 回调）: https://cdn.jsdelivr.net/npm/wordcloud@1.2.3/API.md

### 关键词与停用词

- scikit-learn `TfidfTransformer`（平滑 / 非平滑 IDF 公式、sublinear TF）: https://scikit-learn.org/stable/modules/generated/sklearn.feature_extraction.text.TfidfTransformer.html
- jieba `analyse/tfidf.py`（停用词仅英文、`len<2` 丢单字、median_idf 兜底、静态 idf.txt 6.2MB）
- jieba `analyse/textrank.py`（d=0.85 / 固定 10 次迭代 / span=5 / POS 白名单）
- TextRank 原论文（Mihalcea & Tarau 2004, ACL W04-3252）: https://aclanthology.org/W04-3252.pdf
- YAKE 官方站（single-document / language independent）: https://oss.inesctec.pt/yake/
- 百度停用词表（1,395 条 / 9,131 B）: https://cdn.jsdelivr.net/gh/goto456/stopwords@master/baidu_stopwords.txt
- `goto456/stopwords` 仓库文件清单（**无 LICENSE 文件**）: https://data.jsdelivr.com/v1/packages/gh/goto456/stopwords@master
- stopwords-iso LICENSE（MIT，仅覆盖编排）: https://raw.githubusercontent.com/stopwords-iso/stopwords-iso/master/LICENSE

### 竞品

- 番茄作家助手官方商店描述（统计 = 作品数据 + 收益）: https://app.mi.com/details?id=com.bytedance.writer_assistant_flutter
- Scrivener 官方手册（Project Statistics 两段、词频只统计当前视图）: https://www.literatureandlatte.com/docs/Scrivener_Manual-v2-Mac.pdf
- ProWritingAid 报告清单: https://prowritingaid.com/features/writing-reports
- AutoCrit 结果解读（dialogue 对比已出版作品）: https://www.autocrit.com/support/interpreting-autocrit-results/
- Novelcrafter changelog（Appearance Heatmap，官方标 experimental）: https://www.novelcrafter.com/changelog/march-30th-2024
- text-compare-workbench README（三版删掉分词与花哨图表）: https://github.com/MathematicsAndCode/text-compare-workbench/blob/main/README.md
- Scrivener 论坛词频讨论（"要能过滤常用词"）: https://forum.literatureandlatte.com/t/frequency-of-words/149861/1
