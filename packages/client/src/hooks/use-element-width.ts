import { useCallback, useEffect, useRef, useState } from "react";

export type ElementWidthRef<T extends HTMLElement> = (node: T | null) => void;

export function useElementWidth<T extends HTMLElement>(): [ElementWidthRef<T>, number | null] {
  const [width, setWidth] = useState<number | null>(null);
  const observerRef = useRef<ResizeObserver | null>(null);

  const ref = useCallback<ElementWidthRef<T>>((node) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    if (node === null) {
      setWidth(null);
      return;
    }
    setWidth(node.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry === undefined) return;
      setWidth(entry.contentRect.width);
    });
    observer.observe(node);
    observerRef.current = observer;
  }, []);

  useEffect(
    () => () => {
      observerRef.current?.disconnect();
      observerRef.current = null;
    },
    [],
  );

  return [ref, width];
}
