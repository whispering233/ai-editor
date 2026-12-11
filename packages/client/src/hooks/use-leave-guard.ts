// 离开守卫的 React 接线（纯逻辑在 `lib/leave-guard.ts`，七处草稿源与「注册者恒为 1」见 `docs/ui/DESIGN.md` `settings-leave-guard`）：
// `useLeaveGuard` 把「任一草稿脏」映射成模块级注册（`confirm` 经 ref 刷新，effect 不因闭包身份重挂）；
// `LeaveGuardContext` + `useRegisterDirty` 是设置页内的报到通道（不 prop 打洞穿过 `PiConfigSection` / `BackupSection` 两层壳）。
import { createContext, useContext, useEffect, useRef } from "react";
import { setLeaveGuard } from "../lib/leave-guard";
import { setUnsavedChanges } from "../lib/unsaved-changes";

/** 草稿源报到：`token` 区分来源（同一源重复报到按最后一次为准），`dirty = false` 即取消 */
export type DirtyReporter = (token: symbol, dirty: boolean) => void;

/** 设置页提供的报到通道；null = 不在设置页内（SSR 走查 / 单独渲染面板）——静默不注册 */
export const LeaveGuardContext = createContext<DirtyReporter | null>(null);

/** 当前页有未保存草稿：注册离开守卫（`confirm` = 真正去问用户的那一句） */
export function useLeaveGuard(dirty: boolean, confirm: () => Promise<boolean>): void {
  const confirmRef = useRef(confirm);
  confirmRef.current = confirm;

  useEffect(() => {
    if (!dirty) return;
    setLeaveGuard(() => confirmRef.current());
    return () => setLeaveGuard(null);
  }, [dirty]);

  // 浏览器形态的关窗 / 刷新提示（`lib/unsaved-changes.ts`）与离开守卫同源：dirty 即未落盘。
  // 报到与卸载分两条 effect：合并会在 dirty 变化时先报 false 再报 true，白抖一次聚合态。
  useEffect(() => {
    setUnsavedChanges("guard", dirty);
  }, [dirty]);
  useEffect(() => () => setUnsavedChanges("guard", false), []);
}

/** 草稿源报到自己的 dirty（各组件用它已有的 dirty 判定，不另写一套） */
export function useRegisterDirty(dirty: boolean): void {
  const report = useContext(LeaveGuardContext);
  const tokenRef = useRef<symbol>(Symbol("settings-dirty-source"));

  // 报到（含 dirty 变化）；不在设置页内则什么也不做
  useEffect(() => {
    if (report !== null) report(tokenRef.current, dirty);
  }, [report, dirty]);

  // 卸载（= 草稿随面板一起消失）必须撤回报到，否则那一位会永久拦住离开
  // 与上一条分开：合并成一条会在 dirty 变化时先报 false 再报 true，白抖一次聚合态
  useEffect(() => {
    const token = tokenRef.current;
    return () => {
      if (report !== null) report(token, false);
    };
  }, [report]);
}
