// 剧情推演常量（docs/design/70-deduction.md / docs/api/140-api-deduction.md）
// 数值单源：上限 / 档位只在本文件出现，散文与注释引用常量名、不复述数字。
//
// 合并纪律：「同值同概念」才复用既有常量——推演名 / 走向标签 / 三列宽度是推演专属概念
// （编辑面与生命周期都不同于实体名、节点剧情线标签），同值也不借用别人的名字。
// **每章摘要上限不新建常量**：候选章摘要提升后就是大纲节点的 `summary`（同一个落库字段、同一个编辑面），
// 属「同值同概念」，直接复用 `constants/outline.ts` 的 `MAX_NODE_SUMMARY_CHARS`。

/** 推演名 / 副大纲名字长上限（字符）：`POST /deduction/sessions`、`POST|PATCH /deduction/drafts` */
export const MAX_DEDUCTION_NAME_CHARS = 100;

/**
 * 「禁忌」一句的字长上限（字符）：`DeductionParams.forbidden` 是**作者写的一句话**
 * （「不要写死主角」/「不要用失忆梗」/「这一轮不要开新卷」），不是实体排除清单——
 * 「排除某几个实体」已被 `must_include` 的对偶语义覆盖，做成实体引用会丢掉这个参数的全部价值。
 * 与 `MAX_NODE_SUMMARY_CHARS` 同值但**不同概念**（那是章摘要），故独立定义、不互相引用。
 */
export const MAX_DEDUCTION_FORBIDDEN_CHARS = 200;

/**
 * 故事前提字长上限（字符）：空卷第 1 卷首轮的唯一开篇输入（`DeductionParams.premise`），
 * 一句话到一段话即可；与「禁忌」同值也不同概念，独立定义。
 */
export const MAX_DEDUCTION_PREMISE_CHARS = 500;

/**
 * 空卷第 1 卷首轮的默认章数：前三章开篇（`DeductionParams.chapter_count` 的客户端默认值）。
 * 与 `DEDUCTION_CHAPTER_COUNT_MIN` 不同概念——这是「开篇三章」的产品默认，不是值域下界。
 */
export const DEDUCTION_OPENING_CHAPTER_COUNT = 3;

/**
 * 走向标签字长上限（字符）：**候选的属性**，不是节点的 `data.tags`
 * （后者 = 剧情线标签，校验单源 = `nodeTagsSchema`；两者不得合并，见 70-deduction.md §4）
 */
export const MAX_DEDUCTION_LABEL_CHARS = 24;

/**
 * 每轮候选数（固定三条 = 对照语义）：提交工具的候选数组长度必须**等于**它，
 * 少于或多于都算工具失败（模型自纠），服务端不补齐也不截断。
 * 同时是「单次输出上界」估算的乘数（70-deduction.md §3.3），改这里即改两侧。
 */
export const DEDUCTION_CANDIDATES_PER_ROUND = 3;

/** 一轮推演的章数下界（含）：`DeductionParams.chapter_count` 的下界 */
export const DEDUCTION_CHAPTER_COUNT_MIN = 1;

/** 一轮推演的章数上界（含）：`DeductionParams.chapter_count` 的上界，也是单次输出硬顶 */
export const DEDUCTION_CHAPTER_COUNT_MAX = 6;

/**
 * 推演注入段「邻近骨架」列出的章数上限：起点所在卷的章清单只列前 N 章（超出时只补一行总章数）。
 * 注入段的预算是输入 token（70-deduction.md §3.3），与 `DEDUCTION_CHAPTER_COUNT_MAX`（一轮产出量）
 * 是两个无关的数——不得合并。
 */
export const DEDUCTION_NEARBY_CHAPTERS_MAX = 8;

/** 三列对照的列宽下限（px）：只由客户端 `grid-template-columns` 消费（`minmax()`），页面不得写死像素 */
export const DEDUCTION_COLUMN_MIN_WIDTH = 260;