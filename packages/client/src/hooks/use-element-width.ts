// 元素宽度测量（单源）：`ResizeObserver` + callback ref，首帧 `null`。
// 用途 = 写作页页头折叠（T04）与卷章栏瞬态让位（T05）**共用同一个测量值**，
// 避免 CSS 容器查询与 JS 判定两套量法互相漂移（契约见 docs/ui/DESIGN.md `writing-page`）。
//
// 返回 `[ref, width]`：`ref` 是 callback ref（挂载 / 换节点时自动重订阅），
// `width` = 元素的**内容宽**（`contentRect.width`，不含 padding）；未挂载 / 卸载后为 `null`。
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

  // 卸载时断开（换节点由上方的 disconnect 处理）
  useEffect(
    () => () => {
      observerRef.current?.disconnect();
      observerRef.current = null;
    },
    [],
  );

  return [ref, width];
}
