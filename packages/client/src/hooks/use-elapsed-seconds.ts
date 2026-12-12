import { useEffect, useState } from "react";

export const LONG_TASK_ELAPSED_HINT_MS = 3_000;

export function useElapsedSeconds(active: boolean): number {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!active) {
      setSeconds(0);
      return;
    }
    const startedAt = Date.now();
    setSeconds(0);
    const timer = setInterval(() => {
      setSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1_000);
    return () => clearInterval(timer);
  }, [active]);

  return seconds;
}

export function longTaskElapsedLabel(seconds: number): string | null {
  if (seconds * 1_000 < LONG_TASK_ELAPSED_HINT_MS) return null;
  return `已用时 ${seconds} 秒`;
}