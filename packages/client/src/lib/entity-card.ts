// 实体悬停卡的纯函数（契约 = docs/design/96-entity-highlight.md §5）
//
// 位置与摘要都不在 JSX 里现算：
// - `entityCardPosition` 只吃 anchor / cardSize / viewport，四向 clamp 可单测（仓内无 jsdom）
// - `entitySummaryLines` 把三类摘要投影成「标签 + 值」，卡片只做渲染
// 常量（间距 / 宽度估计 / 悬停延迟）只在本文件定义。

import type { EntityDirectoryItem } from "@whispering233/ai-editor-shared";

/** 卡片锚点（命中段的视口矩形；与 DOMRect 结构兼容） */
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

/** 卡片与命中段的间距（px） */
export const ENTITY_CARD_GAP = 6;
/** 卡片与视口边缘的最小距离（px） */
export const ENTITY_CARD_MARGIN = 8;
/** 卡片固定宽度（px；高度随内容测量） */
export const ENTITY_CARD_WIDTH = 280;
/** 首次测量前的高度估计（px；只影响首帧位置，测量后立即校正） */
export const ENTITY_CARD_HEIGHT_ESTIMATE = 140;
/** 悬停打开延迟（避免扫读时到处弹） */
export const ENTITY_HOVER_OPEN_DELAY_MS = 180;
/** 移开后的关闭宽限（便于把指针移进卡片） */
export const ENTITY_HOVER_CLOSE_GRACE_MS = 120;

/**
 * 计算卡片位置：优先命中段下方；下方放不下翻到上方；左右按视口 clamp。
 * 顶部也 clamp 到 margin（极小视口下可能压到命中段，但不越出视口）。
 */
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

/** 摘要行（标签 + 值） */
export interface EntitySummaryLine {
  label: string;
  value: string;
}

function stringLine(label: string, value: unknown): EntitySummaryLine | null {
  return typeof value === "string" && value.trim() !== "" ? { label, value } : null;
}

/** 三类实体的摘要投影（人物 / 设定 / 地点；空字段不出现） */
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
