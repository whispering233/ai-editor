// 章正文行内补全的数值单源（契约见 docs/design/90-inline-completion.md §8）
//
// 六个常量各自服务一件事，**不要合并**：单次输出上界 / 光标前输入上界 / 上章结尾注入长度 /
// 实体名录条数 / 自动触发的空闲阈值 / 两次自动触发的最小间隔。
//
// 纪律（根 AGENTS.md「数值单源」）：
// - 散文与注释只引常量名，不复述数字；模型需要看到的量由常量插值进注入段。
// - `INLINE_SUGGESTION_IDLE_MS` **不得**借 `AUTOSAVE_DELAY_MS`：同值不同概念（一个是落盘节流，
//   一个是「停手多久算停住」），合并改一个会静默改掉另一个的行为。

/**
 * 单次提议的**字面上限**（字符）。
 *
 * 语义上限另有一条：**不跨自然段**（输出里出现换行即截到第一段）。两条必须同时生效——
 * 「不跨段」同时是红线边界（`00-master-design.md`「正文边界」）与实现前提（接受动作永远是行内插入，
 * 不需要拆块 / 合并块）。
 */
export const MAX_INLINE_SUGGESTION_CHARS = 240;

/** 光标前正文的上限（字符）：客户端截断留尾，服务端越界即 400（只校验不夹逼） */
export const INLINE_SUGGESTION_BEFORE_CHARS = 2000;

/** 上一可见章结尾注入长度（字符）：只为接缝处通顺，不是给模型看前情 */
export const INLINE_SUGGESTION_PREV_TAIL_CHARS = 300;

/** 本章出场实体名录的条数上限（只给名字 / 别名，不含档案） */
export const INLINE_SUGGESTION_MAX_ENTITIES = 20;

/** 自动触发的空闲阈值（毫秒）：光标停住多久算「停下来了」 */
export const INLINE_SUGGESTION_IDLE_MS = 2000;

/**
 * 两次**自动**触发之间的最小间隔（毫秒，跨光标位置）。
 *
 * 没有它，每写两个字停一下就是一次全量前缀调用。真实取值由离线评测的单位成本决定
 * （`../research/11-inline-completion.md` §2），调整只改这一处。
 */
export const INLINE_SUGGESTION_AUTO_COOLDOWN_MS = 8000;
