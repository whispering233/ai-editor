import { useEffect, useRef, useState } from "react";
import { Button, Input, Switch, type InputRef } from "antd";
import { CloseOutlined, DownOutlined, UpOutlined } from "@ant-design/icons";
import { cn } from "../../lib/utils";
import { FIND_MAX_MATCHES, FIND_MAX_QUERY_CHARS } from "../../lib/find-replace";
import type { FindReplaceHandle, FindSnapshot } from "./find-replace";

export interface FindBarProps {
  handle: FindReplaceHandle;
  focusSeq: number;
  initialQuery: string;
  onReplacedAll?: () => void;
  replaceDisabled?: boolean;
  onClose: () => void;
  className?: string;
}

export function FindBar({
  handle,
  focusSeq,
  initialQuery,
  onReplacedAll,
  replaceDisabled = false,
  onClose,
  className,
}: FindBarProps) {
  const [query, setQuery] = useState(initialQuery);
  const [replacement, setReplacement] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<FindSnapshot>({ total: 0, current: -1 });
  const inputRef = useRef<InputRef | null>(null);

  useEffect(() => handle.subscribe(setSnapshot), [handle]);
  useEffect(() => () => handle.clear(), [handle]);
  useEffect(() => {
    handle.setQuery(query, { caseSensitive });
    setResult(null);
  }, [handle, query, caseSensitive]);
  useEffect(() => {
    if (focusSeq === 0) return;
    inputRef.current?.focus({ cursor: "all" });
  }, [focusSeq]);

  const noHit = snapshot.total === 0;

  function replaceOne(): void {
    const count = handle.replaceCurrent(replacement);
    setResult(count > 0 ? "已替换 1 处" : "没有可替换的命中");
  }

  function replaceEvery(): void {
    if (replaceDisabled) return;
    const count = handle.replaceAll(replacement);
    if (count > 0) onReplacedAll?.();
    setResult(count > 0 ? `已替换 ${count} 处` : "没有可替换的命中");
  }

  const countText =
    query === ""
      ? "输入要查找的内容"
      : noHit
        ? "无结果"
        : `${snapshot.current + 1}/${snapshot.total}${
            snapshot.total >= FIND_MAX_MATCHES ? ` · 仅前 ${FIND_MAX_MATCHES} 处` : ""
          }`;

  return (
    <div
      className={cn(
        "flex basis-full flex-wrap items-center gap-2 border-t border-border px-1 pt-2",
        className,
      )}
    >
      <div className="w-44 min-w-0">
        <Input
          ref={inputRef}
          size="small"
          value={query}
          maxLength={FIND_MAX_QUERY_CHARS}
          placeholder="查找"
          aria-label="查找内容"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              if (event.shiftKey) handle.prev();
              else handle.next();
            } else if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            }
          }}
        />
      </div>
      <span className="flex items-center gap-1">
        <Switch
          size="small"
          checked={caseSensitive}
          onChange={setCaseSensitive}
          aria-label="区分大小写"
        />
        <span className="text-xs text-muted-foreground">Aa</span>
      </span>
      <span className="min-w-16 text-xs text-muted-foreground tabular-nums">{countText}</span>
      <Button
        color="default"
        variant="text"
        size="small"
        disabled={noHit}
        icon={<UpOutlined className="text-xs" />}
        title="上一处"
        aria-label="上一处"
        onClick={() => handle.prev()}
      />
      <Button
        color="default"
        variant="text"
        size="small"
        disabled={noHit}
        icon={<DownOutlined className="text-xs" />}
        title="下一处"
        aria-label="下一处"
        onClick={() => handle.next()}
      />
      <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
      <div className="w-44 min-w-0">
        <Input
          size="small"
          value={replacement}
          placeholder="替换为"
          aria-label="替换内容"
          onChange={(event) => {
            setReplacement(event.target.value);
            setResult(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              replaceOne();
            } else if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            }
          }}
        />
      </div>
      <Button
        color="default"
        variant="text"
        size="small"
        disabled={noHit}
        onClick={replaceOne}
      >
        替换
      </Button>
      <Button
        color="default"
        variant="text"
        size="small"
        disabled={noHit || replaceDisabled}
        onClick={replaceEvery}
      >
        全部替换
      </Button>
      {result !== null && <span className="text-xs text-muted-foreground">{result}</span>}
      <div className="flex-1" />
      <Button
        color="default"
        variant="text"
        size="small"
        icon={<CloseOutlined className="text-xs" />}
        title="关闭查找"
        aria-label="关闭查找"
        onClick={onClose}
      />
    </div>
  );
}
