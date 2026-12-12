import type { RelationEndpointRef } from "../utils/relation-type.js";

export const ENTITY_TYPES = ["character", "setting", "location", "hook", "event", "timepoint", "reference"] as const;

export type EntityTypeValue = (typeof ENTITY_TYPES)[number];

export const DICTIONARY_ENTITY_TYPES = ["character", "setting", "location"] as const;

export type DictionaryEntityType = (typeof DICTIONARY_ENTITY_TYPES)[number];

export const ENTITY_TYPE_LABELS: Record<EntityTypeValue, string> = {
  character: "人物",
  setting: "设定",
  location: "地点",
  hook: "伏笔",
  event: "事件",
  timepoint: "时间点",
  reference: "参考资料",
};

export const RELATION_TYPES = [
  "belongs_to",
  "owns",
  "masters",
  "ally",
  "rival",
  "mentor",
  "family",
  "kills",
  "appears_in",
  "occurs_at",
  "plot_edge",
  "plants",
  "advances",
  "resolves",
  "depends_on",
  "involves",
  "occurs_in",
] as const;

export type RelationType = (typeof RELATION_TYPES)[number];

export type RelationTypeGroup = "character" | "structure" | "anchor" | "hook" | "mount" | "canvas";

export const RELATION_TYPE_META: Record<
  RelationType,
  {
    label: string;
    group: RelationTypeGroup;
    symmetric?: true;
    endpoints?: readonly { from: RelationEndpointRef; to: RelationEndpointRef }[];
  }
> = {
  belongs_to: {
    label: "所属",
    group: "structure",
    endpoints: [
      { from: { type: "character" }, to: { type: "setting" } },
      { from: { type: "setting" }, to: { type: "setting" } },
    ],
  },
  owns: { label: "拥有", group: "structure", endpoints: [{ from: { type: "character" }, to: { type: "setting" } }] },
  masters: { label: "掌握", group: "structure", endpoints: [{ from: { type: "character" }, to: { type: "setting" } }] },
  ally: { label: "盟友", group: "character", symmetric: true, endpoints: [{ from: { type: "character" }, to: { type: "character" } }] },
  rival: { label: "对手", group: "character", symmetric: true, endpoints: [{ from: { type: "character" }, to: { type: "character" } }] },
  mentor: { label: "师徒", group: "character", endpoints: [{ from: { type: "character" }, to: { type: "character" } }] },
  family: { label: "家族", group: "character", symmetric: true, endpoints: [{ from: { type: "character" }, to: { type: "character" } }] },
  kills: { label: "击杀", group: "character", endpoints: [{ from: { type: "character" }, to: { type: "character" } }] },
  appears_in: { label: "出现于", group: "anchor", endpoints: [{ from: { type: "*" }, to: { type: "outline_node" } }] },
  occurs_at: {
    label: "发生于",
    group: "mount",
    endpoints: [
      { from: { type: "timepoint" }, to: { type: "event" } },
      { from: { type: "outline_node" }, to: { type: "location" } },
    ],
  },
  plot_edge: {
    label: "剧情连线",
    group: "canvas",
    endpoints: [
      { from: { type: "outline_node", nodeType: "chapter" }, to: { type: "outline_node", nodeType: "chapter" } },
    ],
  },
  plants: {
    label: "埋设",
    group: "hook",
    endpoints: [{ from: { type: "outline_node", nodeType: "chapter" }, to: { type: "hook" } }],
  },
  advances: {
    label: "推进",
    group: "hook",
    endpoints: [{ from: { type: "outline_node", nodeType: "chapter" }, to: { type: "hook" } }],
  },
  resolves: {
    label: "回收",
    group: "hook",
    endpoints: [{ from: { type: "outline_node", nodeType: "chapter" }, to: { type: "hook" } }],
  },
  depends_on: { label: "依赖", group: "hook", endpoints: [{ from: { type: "hook" }, to: { type: "hook" } }] },
  involves: { label: "涉及", group: "hook", endpoints: [{ from: { type: "hook" }, to: { type: "*" } }] },
  occurs_in: { label: "锚定于", group: "anchor", endpoints: [{ from: { type: "event" }, to: { type: "outline_node" } }] },
};

export const MAX_ENTITY_LIST_LIMIT = 200;

export const DEFAULT_ENTITY_LIST_LIMIT = 50;

export const CHARACTER_PRIORITIES = ["protagonist", "major", "minor", "extra"] as const;

export type CharacterPriority = (typeof CHARACTER_PRIORITIES)[number];

export const CHARACTER_PRIORITY_LABELS: Record<CharacterPriority, string> = {
  protagonist: "主角",
  major: "主要配角",
  minor: "配角",
  extra: "龙套",
};

export const MAX_ENTITY_NAME_CHARS = 100;

export const DEFAULT_REFERENCE_TYPE = "material";

export const REFERENCE_EXCERPT_PREVIEW_CHARS = 80;

export const HOOK_RELATION_TYPES = ["plants", "advances", "resolves"] as const;

export type HookRelationType = (typeof HOOK_RELATION_TYPES)[number];
