import { createContext, useContext, useEffect, useRef } from "react";
import { setLeaveGuard } from "../lib/leave-guard";
import { setUnsavedChanges } from "../lib/unsaved-changes";

export type DirtyReporter = (token: symbol, dirty: boolean) => void;

export const LeaveGuardContext = createContext<DirtyReporter | null>(null);

export function useLeaveGuard(dirty: boolean, confirm: () => Promise<boolean>): void {
  const confirmRef = useRef(confirm);
  confirmRef.current = confirm;

  useEffect(() => {
    if (!dirty) return;
    setLeaveGuard(() => confirmRef.current());
    return () => setLeaveGuard(null);
  }, [dirty]);

  useEffect(() => {
    setUnsavedChanges("guard", dirty);
  }, [dirty]);
  useEffect(() => () => setUnsavedChanges("guard", false), []);
}

export function useRegisterDirty(dirty: boolean): void {
  const report = useContext(LeaveGuardContext);
  const tokenRef = useRef<symbol>(Symbol("settings-dirty-source"));

  useEffect(() => {
    if (report !== null) report(tokenRef.current, dirty);
  }, [report, dirty]);

  useEffect(() => {
    const token = tokenRef.current;
    return () => {
      if (report !== null) report(token, false);
    };
  }, [report]);
}
