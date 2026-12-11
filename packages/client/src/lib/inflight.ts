// 在途「读」计数（GET in flight）：生产方唯一 = `lib/api.ts` 的 `apiFetch`（仅 `GET` 计数），消费方唯一 = `MainToolbar` 的刷新按钮
//（口径与理由见 `docs/ui/DESIGN.md` §Components `active-loads`）。
// 不用 zustand：这不是应用状态而是一次同步进度的可观测值，`useSyncExternalStore` 直接订阅，`lib` 也就不必依赖 `stores`。
let active = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** 一次 GET 开始（`apiFetch` 内部调用） */
export function beginRead(): void {
  active += 1;
  emit();
}

/** 一次 GET 结束（含失败 / abort；`finally` 里调用） */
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