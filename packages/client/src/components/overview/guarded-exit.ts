import { confirmLeave } from "@/lib/leave-guard";

export function leaveAfterConfirm(run: () => void): void {
  void confirmLeave().then((ok) => {
    if (ok) run();
  });
}
