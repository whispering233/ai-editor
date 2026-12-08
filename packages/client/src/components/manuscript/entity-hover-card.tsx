// 实体悬停卡（非模态、fixed + portal；卡片本身可交互，指针可从命中段移进来）
//
// 契约 = docs/design/96-entity-highlight.md §5；样式只走语义 token（无硬编码色值）。
// 位置由纯函数 `entityCardPosition` 计算；高度首帧用估计值，测量后立即校正。
// 链接 = 普通 `<a href="#…">`（保住中键 / 新标签页），目标单源 = `entityDetailPath`。

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ENTITY_TYPE_LABELS, type EntityDirectoryItem } from "@whispering233/ai-editor-shared";
import { entityDetailPath } from "../../lib/entity-paths";
import {
  ENTITY_CARD_HEIGHT_ESTIMATE,
  ENTITY_CARD_WIDTH,
  entityCardPosition,
  entitySummaryLines,
  type EntityCardSize,
} from "../../lib/entity-card";

export interface EntityHoverCardProps {
  entity: EntityDirectoryItem;
  /** 命中段的视口矩形（悬停时捕获；滚动 / 缩放由页面关闭） */
  anchor: DOMRect;
  /** 指针进入卡片：取消页面上的关闭宽限 */
  onMouseEnter: () => void;
  /** 指针离开卡片：交给页面按宽限关闭 */
  onMouseLeave: () => void;
  /** 点「查看档案」立即关闭（随后走正常 hash 导航） */
  onClose: () => void;
}

export function EntityHoverCard({
  entity,
  anchor,
  onMouseEnter,
  onMouseLeave,
  onClose,
}: EntityHoverCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<EntityCardSize>({
    width: ENTITY_CARD_WIDTH,
    height: ENTITY_CARD_HEIGHT_ESTIMATE,
  });

  // 测量实际高度（描述行数会变）；宽度固定，仍按实测值参与 clamp。
  useLayoutEffect(() => {
    const rect = cardRef.current?.getBoundingClientRect();
    if (rect === undefined) return;
    setSize((prev) =>
      prev.width === rect.width && prev.height === rect.height
        ? prev
        : { width: rect.width, height: rect.height },
    );
  }, [entity.id]);

  const position = entityCardPosition({
    anchorRect: anchor,
    cardSize: size,
    viewport: { width: window.innerWidth, height: window.innerHeight },
  });
  const lines = entitySummaryLines(entity);
  const href = `#${entityDetailPath(entity.type, entity.id)}`;

  return createPortal(
    <div
      ref={cardRef}
      data-slot="entity-hover-card"
      role="group"
      aria-label={`${entity.name} 档案`}
      className="fixed z-50 rounded-lg bg-popover p-3 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10"
      style={{ top: position.top, left: position.left, width: ENTITY_CARD_WIDTH }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-xs text-muted-foreground">
          {ENTITY_TYPE_LABELS[entity.type]}
        </span>
        <span className="min-w-0 flex-1 truncate font-medium">{entity.name}</span>
      </div>
      {entity.alias !== undefined && entity.alias !== "" && (
        <p className="mt-1 text-xs text-muted-foreground">别名：{entity.alias}</p>
      )}
      {lines.length > 0 && (
        <dl className="mt-2 flex flex-col gap-1">
          {lines.map((line) => (
            <div key={line.label} className="flex gap-2">
              <dt className="shrink-0 text-xs text-muted-foreground">{line.label}</dt>
              <dd className="min-w-0 flex-1 text-xs">{line.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <a href={href} className="inline-link mt-2 inline-block text-xs" onClick={onClose}>
        查看档案
      </a>
    </div>,
    document.body,
  );
}
