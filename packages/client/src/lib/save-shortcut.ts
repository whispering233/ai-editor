// 保存快捷键（B2，用户反馈 #5：Ctrl/Cmd + S 保存当前修改的内容；2026-12 收口为「只保存」）
// 结构：
// - isSaveShortcut：纯谓词（Ctrl/Cmd + S，不带 Shift/Alt；大小写不敏感）——主键 = SAVE_SHORTCUT_KEY
//   （设置页「快捷键」清单引用同一常量，键位改了清单跟着改，禁止两处各写一份字面量）
// - 注册栈 registerSaveHandler：后注册者优先——行内编辑组件晚于页面级保存按钮挂载，
//   编辑中按 Ctrl+S 即「提交当前编辑」；返回注销函数（hook cleanup 调用）
// - 全局唯一 keydown 监听在模块加载时挂载（仅浏览器环境）；SSR/测试环境无 window 时跳过
//   keydown 顺序 = preventDefault（**含长按的重复帧**）→ 只触发栈顶保存动作
// - 快捷键**不生成存档、不触发云端推送**：备份入口只有三条（立即备份 / 自动备份 tick /
//   关闭项目时的收尾推送），都不在快捷键链路上（契约 = DESIGN.md §设置页「快捷键」区）
// - 本页无保存动作时只 preventDefault（全站拦下浏览器原生「保存网页」对话框），不做事、不提示
// - **`false` = 本次未保存**（保存失败 / 已有保存在途 / 表单未就绪）：各页保存动作自己 catch 错误并给
//   可见 UI，promise 一律 resolve ⇒ 只看 rejection 会把「保存失败」当成成功。快捷键已无后续阶段消费
//   这个信号（清理 `SaveHandler` 收窄 + 各页 `return false` 登记在 `docs/design/backlog.md`）。
import { useEffect, useRef } from "react";

/** 保存快捷键主键（`KeyboardEvent.key` 小写；设置页「快捷键」清单的唯一键位来源） */
export const SAVE_SHORTCUT_KEY = "s";

/** 保存快捷键判定（Ctrl 或 Cmd + S；Shift/Alt 组合不视为保存） */
export function isSaveShortcut(e: {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  key: string;
}): boolean {
  return (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === SAVE_SHORTCUT_KEY;
}

/** 保存动作：允许返回 Promise；`false` = 本次未保存（保存失败 / 已有保存在途 / 表单未就绪）。
 * 失败分支各页自己 catch 后 promise 会 resolve，只有这个信号能表达「没保存上」 */
export type SaveHandler = () => void | boolean | Promise<void | boolean>;
const handlers: SaveHandler[] = [];

/** 注册保存动作（栈顶 = 当前生效）；返回注销函数 */
export function registerSaveHandler(handler: SaveHandler): () => void {
  handlers.push(handler);
  return () => {
    const i = handlers.lastIndexOf(handler);
    if (i >= 0) handlers.splice(i, 1);
  };
}

/** 触发当前保存动作；无注册者返回 null（本页没有保存语义，调用方跳过） */
export function triggerSaveShortcut(): Promise<void | boolean> | null {
  const handler = handlers[handlers.length - 1];
  if (!handler) return null;
  return Promise.resolve(handler());
}

/**
 * keydown 判定：命中保存快捷键就 `preventDefault`（**含长按的重复帧**——否则重复帧会落到
 * 浏览器原生「保存网页」对话框），但只有首次按下才继续保存（一次按键只保存一次）。
 * 抽成纯函数是为了单测：模块内的 keydown 监听依赖 `window`，vitest 无 DOM 环境。
 *
 * @returns true = 继续走 `runSaveShortcut()`；false = 本次不保存（非快捷键 / 长按重复帧）
 */
export function resolveSaveKeydown(
  e: Parameters<typeof isSaveShortcut>[0] & { repeat: boolean; preventDefault: () => void },
): boolean {
  if (!isSaveShortcut(e)) return false;
  e.preventDefault();
  return !e.repeat;
}

function handleKeyDown(e: KeyboardEvent): void {
  if (resolveSaveKeydown(e)) runSaveShortcut();
}

/**
 * 快捷键流程（keydown 调用；导出以便单测）：只触发栈顶保存动作。
 * 无注册者 = 本页无保存动作 → 什么都不做（浏览器默认行为已由 `resolveSaveKeydown` 拦下）。
 * 返回 `false` 与 promise 拒绝都只在这里兜底：各页保存失败都有自己的可见 UI，这里不重复提示，
 * 也不写 `.backups/`、不推云端。
 */
export function runSaveShortcut(): void {
  const save = triggerSaveShortcut();
  if (save === null) return;
  void save.then(undefined, (err: unknown) => {
    // 各页保存失败都有自己的可见 UI（错误条/冲突框）；这里只防未处理的 rejection
    console.error("[save-shortcut] 保存动作失败", err);
  });
}

if (typeof window !== "undefined") {
  window.addEventListener("keydown", handleKeyDown);
  // dev HMR：模块重新求值时注销旧监听（防同一页面挂多份 → 一次 Ctrl+S 保存多次）；
  // client tsconfig 未引入 vite/client 类型，故局部窄化 import.meta.hot
  const hot = (import.meta as ImportMeta & { hot?: { dispose(cb: () => void): void } }).hot;
  hot?.dispose(() => window.removeEventListener("keydown", handleKeyDown));
}

/**
 * 页面/行内编辑注册保存快捷键。
 * handler 经 ref 转发：每次渲染刷新最新闭包，注册只随 enabled 变化（避免频繁重排注册栈顺序）。
 * enabled=false（无保存语义/未进入编辑态）时不参与，快捷键落到下层注册者；无人接就只拦默认行为。
 * **返回 Promise 的动作会被等待**（桌面关窗落盘握手以它为准，见 `lib/desktop-flush.ts`）——异步保存请
 * 直接返回它，不要写成 `() => void handleSave()`；失败分支仍按契约 `return false`（见 SaveHandler 注释）。
 */
export function useSaveShortcut(handler: () => void | boolean | Promise<void | boolean>, enabled = true): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!enabled) return;
    return registerSaveHandler(() => ref.current());
  }, [enabled]);
}
