// 查找条（写作工具条的第二行）：契约 = docs/design/97-find-replace.md §2 与
// docs/ui/DESIGN.md §Components `writing-toolbar`「查找条」。
//
// 只做**显示与输入**：匹配 / 高亮 / 滚动都在 `find-replace.ts` 的扩展句柄里。
// 挂载位置 = 工具条的最后一个子节点 + `basis-full` ⇒ flex 自动把它折到第二行（同一 sticky 容器内）。
import { useEffect, useRef, useState } from "react";
import { Button, Input, Switch, type InputRef } from "antd";
import { CloseOutlined, DownOutlined, UpOutlined } from "@ant-design/icons";
import { cn } from "../../lib/utils";
import { FIND_MAX_MATCHES, FIND_MAX_QUERY_CHARS } from "../../lib/find-replace";
import type { FindReplaceHandle, FindSnapshot } from "./find-replace";

export interface FindBarProps {
  handle: FindReplaceHandle;
  /** 每次 +1 = 请求聚焦输入框（首次打开 / 条已开时再按 `Mod+F`） */
  focusSeq: number;
  /** 打开时带入的选区文本（单块内、已按上限截断；空串 = 不带入） */
  initialQuery: string;
  onClose: () => void;
  className?: string;
}

export function FindBar({ handle, focusSeq, initialQuery, onClose, className }: FindBarProps) {
  const [query, setQuery] = useState(initialQuery);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [snapshot, setSnapshot] = useState<FindSnapshot>({ total: 0, current: -1 });
  const inputRef = useRef<InputRef | null>(null);

  // 订阅命中变化（含文档被输入 / 撤销改动后的重算）
  useEffect(() => handle.subscribe(setSnapshot), [handle]);
  // 关条时清掉装饰（组件卸载 = 条关闭）
  useEffect(() => () => handle.clear(), [handle]);
  // 查询 / 大小写口径变化 → 下发给扩展（失败 / 空查询由扩展侧静默处理）
  useEffect(() => {
    handle.setQuery(query, { caseSensitive });
  }, [handle, query, caseSensitive]);
  // 聚焦请求：`focusSeq` 只在打开 / 重复按 Mod+F 时前进
  useEffect(() => {
    if (focusSeq === 0) return;
    inputRef.current?.focus({ cursor: "all" });
  }, [focusSeq]);

  const noHit = snapshot.total === 0;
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
