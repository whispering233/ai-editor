/**
 * 共享样式常量（「样式书写规范」）：仅提取重复 ≥3 处的纯样式字符串，短类（≤4 token）不提取；只允许 token 类，硬编码色类（zinc / white 等）一律**禁止**。
 * 常量只含「稳定不变」的类，易变属性（宽度 / 间距 / 圆角）由调用点决定——⚠ Tailwind 4 同属性类按值排序、CSS 中后者胜
 *（实测 py-12 排在 py-10 后并压掉它）⇒ 常量含有的类，调用点无法用「排序更早」的类覆盖（对话框 max-w 同款坑）。
 */

/** 骨架占位（区块级 animate-pulse bg-muted）；⚠ radius 可覆盖——rounded-lg / rounded-md 排序在 rounded 之后 */
export const skeletonClass = "animate-pulse rounded bg-muted";
