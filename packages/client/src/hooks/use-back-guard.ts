import { useEffect, useRef } from "react";
import { createBackGuard, type BackGuard } from "../lib/back-guard";

const SENTINEL_STATE = { backGuard: true } as const;

export function useBackGuard(dirty: boolean, confirmDiscard: () => Promise<boolean>): void {
  const confirmRef = useRef(confirmDiscard);
  confirmRef.current = confirmDiscard;
  const guardRef = useRef<BackGuard | null>(null);

  useEffect(() => {
    const guard = createBackGuard(
      {
        pushSentinel: () => window.history.pushState(SENTINEL_STATE, "", window.location.href),
        onSentinel: () => (window.history.state as { backGuard?: boolean } | null)?.backGuard === true,
        currentHref: () => window.location.href,
        back: () => window.history.back(),
      },
      () => confirmRef.current(),
    );
    guardRef.current = guard;
    window.addEventListener("popstate", guard.handlePopState);
    return () => {
      window.removeEventListener("popstate", guard.handlePopState);
      guard.reset();
      guardRef.current = null;
    };
  }, []);

  useEffect(() => {
    guardRef.current?.setDirty(dirty);
  }, [dirty]);
}