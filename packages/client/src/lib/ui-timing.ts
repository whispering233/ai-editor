// UI 时长常量（**单源**：列表高亮 / 搜索防抖）
//
// 这两个值此前作为字面量散在 8 处 setTimeout 里（3000 × 4、300 × 4）。它们不是「随手一写的延迟」而是
// 交互口径：改一个漏一个就会出现「某个列表的高亮比其他列表早消失」这类说不清的观感不一致。
// 与 toast 时长（stores/ui.ts 的 TOAST_DURATION_MS）**不是同一概念**，不要合并。

/** 列表项「刚新建 / 刚定位」的高亮存活时长（ms）——到时清空 highlightedId / newItemId / focusedNodeId */
export const HIGHLIGHT_CLEAR_MS = 3000;

/** 搜索输入防抖（ms）——输入停止后才提交到查询态（列表 / 选择器共用同一手感） */
export const SEARCH_DEBOUNCE_MS = 300;
