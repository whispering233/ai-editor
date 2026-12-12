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
  anchor: DOMRect;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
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
