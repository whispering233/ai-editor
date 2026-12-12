export interface BackGuardHistory {
  pushSentinel(): void;
  onSentinel(): boolean;
  currentHref(): string;
  back(): void;
}

export interface BackGuard {
  setDirty(dirty: boolean): void;
  handlePopState(): void;
  reset(): void;
}

export function createBackGuard(
  history: BackGuardHistory,
  confirmDiscard: () => Promise<boolean>,
): BackGuard {
  let armed = false;
  let sentinelHref: string | null = null;
  let suppressed = false;
  let pending = false;
  let stale = false;
  let disposed = false;

  function arm(): void {
    if (disposed || armed) return;
    armed = true;
    suppressed = false;
    sentinelHref = history.currentHref();
    history.pushSentinel();
  }

  function disarm(): void {
    if (!armed) return;
    armed = false;
    if (!history.onSentinel()) return;
    suppressed = true;
    history.back();
  }

  return {
    setDirty(dirty) {
      if (!dirty) {
        disarm();
        return;
      }
      arm();
    },
    handlePopState() {
      if (disposed) return;
      if (suppressed) {
        suppressed = false;
        return;
      }
      if (pending) {
        stale = true;
        return;
      }
      if (!armed) return;
      if (sentinelHref !== null && history.currentHref() !== sentinelHref) return;
      armed = false;
      pending = true;
      void confirmDiscard().then((ok) => {
        pending = false;
        if (disposed) return;
        const wasStale = stale;
        stale = false;
        if (!ok) {
          arm();
          return;
        }
        if (wasStale) return;
        suppressed = true;
        history.back();
      });
    },
    reset() {
      disarm();
      disposed = true;
    },
  };
}