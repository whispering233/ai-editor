import { useBackGuard } from "./use-back-guard";
import { useLeaveGuard } from "./use-leave-guard";
import { confirmLeave } from "../lib/leave-guard";

export function useUnsavedGuard(dirty: boolean, confirm: () => Promise<boolean>): void {
  useLeaveGuard(dirty, confirm);
  useBackGuard(dirty, confirmLeave);
}