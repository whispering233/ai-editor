import type { EntityDirectoryItem } from "@whispering233/ai-editor-shared";

export interface EntityCardAnchor {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface EntityCardSize {
  width: number;
  height: number;
}

export interface EntityCardViewport {
  width: number;
  height: number;
}

export type EntityCardPlacement = "below" | "above";

export interface EntityCardPosition {
  top: number;
  left: number;
  placement: EntityCardPlacement;
}

export const ENTITY_CARD_GAP = 6;
export const ENTITY_CARD_MARGIN = 8;
export const ENTITY_CARD_WIDTH = 280;
export const ENTITY_CARD_HEIGHT_ESTIMATE = 140;
export const ENTITY_HOVER_OPEN_DELAY_MS = 180;
export const ENTITY_HOVER_CLOSE_GRACE_MS = 120;

export function entityCardPosition(input: {
  anchorRect: EntityCardAnchor;
  cardSize: EntityCardSize;
  viewport: EntityCardViewport;
}): EntityCardPosition {
  const { anchorRect, cardSize, viewport } = input;
  const belowTop = anchorRect.top + anchorRect.height + ENTITY_CARD_GAP;
  const fitsBelow = belowTop + cardSize.height <= viewport.height - ENTITY_CARD_MARGIN;
  const placement: EntityCardPlacement = fitsBelow ? "below" : "above";
  const rawTop = fitsBelow
    ? belowTop
    : anchorRect.top - cardSize.height - ENTITY_CARD_GAP;
  const rawLeft = Math.min(
    anchorRect.left,
    viewport.width - cardSize.width - ENTITY_CARD_MARGIN,
  );
  return {
    top: Math.max(ENTITY_CARD_MARGIN, rawTop),
    left: Math.max(ENTITY_CARD_MARGIN, rawLeft),
    placement,
  };
}

export interface EntitySummaryLine {
  label: string;
  value: string;
}

function stringLine(label: string, value: unknown): EntitySummaryLine | null {
  return typeof value === "string" && value.trim() !== "" ? { label, value } : null;
}

export function entitySummaryLines(entity: EntityDirectoryItem): EntitySummaryLine[] {
  const summary = entity.summary;
  const lines: EntitySummaryLine[] = [];
  switch (entity.type) {
    case "character": {
      const role = stringLine("定位", summary.role);
      if (role !== null) lines.push(role);
      const description = stringLine("简介", summary.description);
      if (description !== null) lines.push(description);
      const motivation = stringLine("动机", summary.motivation);
      if (motivation !== null) lines.push(motivation);
      break;
    }
    case "setting": {
      if (Array.isArray(summary.tags)) {
        const tags = summary.tags.filter(
          (tag): tag is string => typeof tag === "string" && tag !== "",
        );
        if (tags.length > 0) lines.push({ label: "分类", value: tags.join("、") });
      }
      const description = stringLine("简介", summary.description);
      if (description !== null) lines.push(description);
      break;
    }
    case "location": {
      const type = stringLine("类型", summary.type);
      if (type !== null) lines.push(type);
      const description = stringLine("简介", summary.description);
      if (description !== null) lines.push(description);
      break;
    }
  }
  return lines;
}
