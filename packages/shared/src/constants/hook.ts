export const HOOK_STATUSES = ["planted", "progressing", "resolved", "abandoned"] as const;

export type HookStatus = (typeof HOOK_STATUSES)[number];

export const PAYOFF_TIMING = [
  "immediate",
  "near_term",
  "mid_arc",
  "slow_burn",
  "endgame",
] as const;

export type PayoffTiming = (typeof PAYOFF_TIMING)[number];

export const DEFAULT_HALF_LIFE: Record<PayoffTiming, number> = {
  immediate: 3,
  near_term: 8,
  mid_arc: 15,
  slow_burn: 25,
  endgame: 40,
};

export const HOOK_CATEGORIES = [
  "mystery",
  "relationship",
  "item",
  "character_growth",
  "world_building",
] as const;

export type HookCategory = (typeof HOOK_CATEGORIES)[number];
