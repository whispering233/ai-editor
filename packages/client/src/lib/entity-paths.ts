import type { EntityType } from "@whispering233/ai-editor-shared";

export type ListableEntityType = "character" | "setting" | "location";

const LIST_SEGMENTS: Record<ListableEntityType, string> = {
  character: "characters",
  setting: "setting",
  location: "locations",
};

const DETAIL_SEGMENTS: Record<EntityType, string> = {
  character: "characters",
  setting: "setting",
  location: "locations",
  hook: "hooks",
  event: "timeline",
  timepoint: "timepoints",
  reference: "references",
};

export function entityListPath(type: ListableEntityType): string {
  return `/${LIST_SEGMENTS[type]}`;
}

export function entityDetailPath(type: EntityType, id: string): string {
  return `/${DETAIL_SEGMENTS[type]}/${id}`;
}

export function entityListHost(type: EntityType): string {
  return type === "character" || type === "setting" || type === "location"
    ? `/${LIST_SEGMENTS[type]}`
    : type === "hook"
      ? "/hooks"
      : "/timeline";
}
