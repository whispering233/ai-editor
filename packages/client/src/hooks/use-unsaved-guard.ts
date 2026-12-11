// 离开闸门（唯一入口）：把「注册模块槽」与「拦浏览器后退」合成一个调用点（分层与「注册者恒为 1」见 `docs/ui/DESIGN.md` `settings-leave-guard`）。
// 不得拆成两个 hook：后退那一路若在调用点选 `confirm`，传页面本地的 `confirmDiscard` 会绕过 `lib/leave-guard.ts` 的在途单槽（同一时刻弹两个框）；
// 合并后后退恒走 `confirmLeave()`，调用点没有选择的余地。
import { useBackGuard } from "./use-back-guard";
import { useLeaveGuard } from "./use-leave-guard";
import { confirmLeave } from "../lib/leave-guard";

/**
 * 当前页有脏表单：注册离开闸门（`dirty` 由持有表单的**叶子组件**提供，不另算一套；`confirm` 返回 true = 可以离开）。
 * 注册者恒为 1：页面壳不得代注册（模块槽是单槽、后来者静默覆盖）。
 */
export function useUnsavedGuard(dirty: boolean, confirm: () => Promise<boolean>): void {
  useLeaveGuard(dirty, confirm);
  // 后退不传 `confirm`：必须走模块级 `confirmLeave`，与左栏点击共享同一个在途确认
  useBackGuard(dirty, confirmLeave);
}