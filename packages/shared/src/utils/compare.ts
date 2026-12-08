// 排序比较器（**唯一实现**）：码元序，平台无关。
//
// 为什么不用 `localeCompare`：结果取决于 ICU（Windows zh-CN 与 Linux/CI 的 C locale 不同），
// 一旦进入接口契约（列表顺序）或测试断言就会红；中文名排序只允许出现在纯展示层且不被测试固定。
// 本函数同时用于词典「最长优先 + 同长码元序」、词表 / 主题榜的并列排序与目录 / 列表的稳定次序。

/** 码元序比较（`-1` / `0` / `1`） */
export function compareCodeUnit(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
