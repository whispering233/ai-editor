let active = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function beginRead(): void {
  active += 1;
  emit();
}

export function endRead(): void {
  active = Math.max(0, active - 1);
  emit();
}

export function getActiveReads(): number {
  return active;
}

export function subscribeActiveReads(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}