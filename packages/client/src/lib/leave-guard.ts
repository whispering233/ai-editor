let guard: (() => Promise<boolean>) | null = null;
let inflight: Promise<boolean> | null = null;

export function setLeaveGuard(next: (() => Promise<boolean>) | null): void {
  guard = next;
}

export function confirmLeave(): Promise<boolean> {
  if (inflight !== null) return inflight;
  const current = guard;
  if (current === null) return Promise.resolve(true);
  const pending = current().finally(() => {
    inflight = null;
  });
  inflight = pending;
  return pending;
}
