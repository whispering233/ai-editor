import { afterEach } from "vitest";

type Cleanup = () => void | Promise<void>;

const stack: Cleanup[] = [];

export function onCleanup(fn: Cleanup): void {
  stack.push(fn);
}

afterEach(async () => {
  const pending: Cleanup[] = [];
  while (stack.length > 0) {
    const fn = stack.pop();
    if (fn !== undefined) pending.push(fn);
  }
  const errors: unknown[] = [];
  for (const fn of pending) {
    try {
      await fn();
    } catch (err) {
      errors.push(err);
    }
  }
  if (errors.length > 0) {
    throw errors[0];
  }
});
