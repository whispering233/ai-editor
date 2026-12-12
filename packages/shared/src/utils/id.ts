import { nanoid } from "nanoid";
import type { EntityType } from "../types/entity.js";
import type { OutlineNodeType } from "../types/outline.js";

export const ENTITY_ID_PREFIX: Record<EntityType, string> = {
  character: "char-",
  setting: "set-",
  location: "loc-",
  hook: "hook-",
  event: "ev-",
  timepoint: "tp-",
  reference: "ref-",
};

export const OUTLINE_NODE_ID_PREFIX: Record<Exclude<OutlineNodeType, "root">, string> = {
  volume: "vol-",
  chapter: "ch-",
  scene: "sc-",
};

export const RUNTIME_ID_PREFIX = {
  proposal: "prop_",
  toolCall: "call_",
} as const;

export type RuntimeIdKind = keyof typeof RUNTIME_ID_PREFIX;

export function generateId(prefix: string): string {
  return `${prefix}${nanoid()}`;
}

export function generateEntityId(type: EntityType): string {
  return generateId(ENTITY_ID_PREFIX[type]);
}

export function generateOutlineNodeId(type: Exclude<OutlineNodeType, "root">): string {
  return generateId(OUTLINE_NODE_ID_PREFIX[type]);
}

export function generateProjectId(): string {
  return generateId("proj-");
}

export function generateRuntimeId(kind: RuntimeIdKind): string {
  return generateId(RUNTIME_ID_PREFIX[kind]);
}
