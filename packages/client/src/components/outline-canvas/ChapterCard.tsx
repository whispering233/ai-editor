import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { OUTLINE_STATUS_LABEL } from "@whispering233/ai-editor-shared";
import type { CanvasChapterCard } from "../../lib/outline-canvas-layout";
import type { NodeHookMark } from "../../lib/outline-hooks";
import { tagTintClass } from "../../lib/tag-tint";
import { previewOutlineTags } from "../../lib/outline-tags";
import { cn } from "../../lib/utils";
import { NodeHookMarkBadge } from "../outline/node-hook-badge";
import { TypeChip } from "../ui/tag-chip";

export type ChapterCardData = {
  card: CanvasChapterCard;
  marks: NodeHookMark[];
  reading: boolean;
  deduction: boolean;
  filtered: boolean;
};

export type ChapterCardNode = Node<ChapterCardData, "chapter">;

export function ChapterCard({ data, selected }: NodeProps<ChapterCardNode>) {
  const { card, marks, reading, deduction, filtered } = data;
  const title = [
    `${card.volumeLabel === "" ? "" : `${card.volumeLabel}·`}${card.chapterLabel} ${card.title}`,
    card.sceneCount > 0 ? `${card.sceneCount} 场` : "",
    card.tags.map((tag) => `#${tag}`).join(" "),
  ]
    .filter((part) => part !== "")
    .join(" · ");
  const statusLabel =
    card.status === "revision" || card.status === "final"
      ? OUTLINE_STATUS_LABEL[card.status]
      : null;
  const { visible: visibleTags, overflow: tagOverflow } = previewOutlineTags(card.tags);
  return (
    <div
      data-written={card.written ? "true" : "false"}
      data-filtered={filtered ? "true" : "false"}
      className={cn(
        "relative flex h-full w-full flex-col gap-1 rounded-md border bg-card px-3 py-2",
        selected ? "border-primary" : "border-border hover:border-input",
      )}
      title={title}
    >
      {reading && (
        <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 rounded-l-md bg-primary" />
      )}
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />
      <span data-lod="far-number">{card.chapterNumber}</span>
      <span data-lod="head" className="flex min-w-0 items-center gap-1">
        <TypeChip tone="soft" className="min-w-14 justify-center tabular-nums">
          {card.chapterLabel}
        </TypeChip>
        {deduction && (
          <span title="推演边界" className="size-1 shrink-0 rounded-full bg-type-badge-border" />
        )}
        {marks.length > 0 && (
          <span className="ml-auto flex shrink-0 items-center gap-0.5">
            {marks.map((mark) => (
              <NodeHookMarkBadge key={`${mark.relationType}-${mark.hookId}`} mark={mark} />
            ))}
          </span>
        )}
      </span>
      <span data-lod="title" className="min-w-0 truncate text-sm text-foreground">
        {card.title}
      </span>
      {(statusLabel !== null || visibleTags.length > 0) && (
        <span
          data-lod="status"
          className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground"
        >
          {statusLabel !== null && (
            <span className="flex shrink-0 items-center gap-1">
              {card.status === "final" && <span aria-hidden className="size-1 rounded-full bg-primary" />}
              {statusLabel}
            </span>
          )}
          {visibleTags.map((tag) => (
            <span
              key={tag}
              className={cn("min-w-0 truncate rounded-sm px-1 text-foreground", tagTintClass(tag))}
            >
              #{tag}
            </span>
          ))}
          {tagOverflow > 0 && <span className="shrink-0">+{tagOverflow}</span>}
        </span>
      )}
    </div>
  );
}
