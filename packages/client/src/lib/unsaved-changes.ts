// 浏览器形态的「未落盘改动」登记与关窗 / 刷新提示（2026-12）。
//
// 为什么需要它：桌面版关窗由 flush 握手兜底（`50-desktop.md` §1.1），浏览器形态没有那条通道，
// 刷新 / 关标签页会直接丢掉自动保存节流窗口内的输入。`leave-guard` 只拦站内导航与后退，
// 拦不住浏览器自己的刷新。
//
// 形态判定：只有**浏览器形态**挂 `beforeunload`（`desktopBridge() === null`）。桌面形态再叠一层
// 会与 flush 握手冲突（关窗先弹一次浏览器的「离开此网站？」，再弹一次应用的确认框）。
//
// 来源是**多来源登记**而不是单个布尔：章正文（`saveState`）与站内表单守卫（`useUnsavedGuard`）
// 可能同时脏，单槽会被后者覆盖掉前者。
import { desktopBridge } from "./desktop";

/** 未落盘来源集合（只有「脏」才在集合里；干净即删键） */
const sources = new Set<string>();

/** 登记 / 撤销一个来源的未落盘状态（同一 source 重复登记幂等） */
export function setUnsavedChanges(source: string, dirty: boolean): void {
  if (dirty) sources.add(source);
  else sources.delete(source);
}

/** 是否有任何来源存在未落盘改动 */
export function hasUnsavedChanges(): boolean {
  return sources.size > 0;
}

/** 测试用：清空登记（生产代码不调用） */
export function resetUnsavedChanges(): void {
  sources.clear();
}

/**
 * 是否应该挂 `beforeunload`：**只有浏览器形态**。
 * 桌面版的关窗落盘走主进程的 flush 握手，不叠这一层。
 */
export function shouldGuardBeforeUnload(): boolean {
  return typeof window !== "undefined" && desktopBridge() === null;
}

/**
 * `beforeunload` 处理：**只在有未落盘改动时**拦（无改动不打扰只读用户）。
 * 参数用鸭子类型（`BeforeUnloadEvent` 在 node 测试环境不存在）。
 */
export function handleBeforeUnload(e: { preventDefault: () => void; returnValue: string }): void {
  if (!hasUnsavedChanges()) return;
  e.preventDefault();
  e.returnValue = ""; // 旧内核仍读它；现代浏览器只要 preventDefault
}

if (shouldGuardBeforeUnload()) {
  window.addEventListener("beforeunload", handleBeforeUnload);
  // dev HMR：模块重新求值时注销旧监听（同 `save-shortcut.ts`）
  const hot = (import.meta as ImportMeta & { hot?: { dispose(cb: () => void): void } }).hot;
  hot?.dispose(() => window.removeEventListener("beforeunload", handleBeforeUnload));
}
