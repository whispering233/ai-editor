import { useEffect, useRef } from "react";
import { HIGHLIGHT_CLEAR_MS } from "../lib/ui-timing";

export function useHighlightTimer(target: string | null, clear: () => void): void {
  const clearRef = useRef(clear);
  clearRef.current = clear;
  useEffect(() => {
    if (target === null) return;
    const timer = setTimeout(() => clearRef.current(), HIGHLIGHT_CLEAR_MS);
    return () => clearTimeout(timer);
  }, [target]);
}
