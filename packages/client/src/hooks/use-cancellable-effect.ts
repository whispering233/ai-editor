import { useEffect } from "react";

export type CancelCheck = () => boolean;

export function useCancellableEffect(
  run: (isCancelled: CancelCheck) => void,
  deps: readonly unknown[],
): void {
  useEffect(() => {
    let cancelled = false;
    run(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, deps);
}
