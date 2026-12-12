import type { EntitySummary } from "@whispering233/ai-editor-shared";
import type { RelationSummaryItem } from "./api";

export type TimelineDropInsert =
  { kind: "before"; id: string } | { kind: "after"; id: string } | { kind: "end" };

export function eventDropOrder(
  ids: string[],
  insert: TimelineDropInsert,
  excludeId?: string,
): number {
  const siblings = excludeId === undefined ? ids : ids.filter((id) => id !== excludeId);
  if (insert.kind === "end") return siblings.length;
  const idx = siblings.indexOf(insert.id);
  if (idx === -1) return siblings.length;
  return insert.kind === "before" ? idx : idx + 1;
}

export interface TimepointGroup {
  timepoint: EntitySummary;
  events: EntitySummary[];
}

export interface TimelineModel {
  groups: TimepointGroup[];
  ungrouped: EntitySummary[];
}

export function buildTimelineModel(
  timepoints: readonly EntitySummary[],
  events: readonly EntitySummary[],
  occursAtEdges: readonly RelationSummaryItem[],
): TimelineModel {
  const groups: TimepointGroup[] = timepoints.map((timepoint) => ({ timepoint, events: [] }));
  const groupById = new Map(groups.map((g) => [g.timepoint.id, g]));
  const mountOf = new Map<string, string>();
  for (const edge of occursAtEdges) {
    if (edge.relationType !== "occurs_at" || edge.sourceType !== "timepoint") continue;
    if (mountOf.has(edge.targetId)) continue;
    mountOf.set(edge.targetId, edge.sourceId);
  }
  const ungrouped: EntitySummary[] = [];
  for (const ev of events) {
    const tpId = mountOf.get(ev.id);
    const group = tpId === undefined ? undefined : groupById.get(tpId);
    if (group === undefined) ungrouped.push(ev);
    else group.events.push(ev);
  }
  return { groups, ungrouped };
}

export function eventOrderIntoGroup(
  groups: readonly TimepointGroup[],
  ungrouped: readonly EntitySummary[],
  targetIndex: number,
  side: "before" | "after",
  draggedId: string,
): number {
  const allIds = [
    ...groups.flatMap((g) => g.events.map((e) => e.id)),
    ...ungrouped.map((e) => e.id),
  ];
  let anchor: EntitySummary | undefined;
  if (targetIndex === -1) {
    anchor = side === "before" ? ungrouped[0] : ungrouped[ungrouped.length - 1];
  } else {
    const group = groups[targetIndex];
    if (group !== undefined) {
      if (side === "before") {
        anchor = group.events[0];
        if (anchor === undefined) {
          for (let i = targetIndex + 1; i < groups.length; i++) {
            const first = groups[i].events[0];
            if (first !== undefined) {
              anchor = first;
              break;
            }
          }
        }
      } else {
        anchor = group.events[group.events.length - 1];
        if (anchor === undefined) {
          for (let i = targetIndex - 1; i >= 0; i--) {
            const last = groups[i].events[groups[i].events.length - 1];
            if (last !== undefined) {
              anchor = last;
              break;
            }
          }
        }
      }
    }
  }
  if (anchor !== undefined) {
    return eventDropOrder(allIds, { kind: side, id: anchor.id }, draggedId);
  }
  const first = allIds.find((id) => id !== draggedId);
  return first === undefined ? 0 : eventDropOrder(allIds, { kind: "before", id: first }, draggedId);
}

export function eventTagsOf(item: EntitySummary): string[] {
  const tags = (item.summary as Record<string, unknown>).tags;
  return Array.isArray(tags) ? tags.filter((t): t is string => typeof t === "string") : [];
}

export function eventDescription(item: EntitySummary): string {
  const desc = (item.summary as Record<string, unknown>).description;
  return typeof desc === "string" ? desc : "";
}

export function suggestTags(input: string, allTags: string[], limit = 5): string[] {
  const segments = input.split(/[,，、\n]/);
  const last = segments[segments.length - 1].trim();
  if (last === "") return [];
  const selected = new Set(
    segments
      .slice(0, -1)
      .map((s) => s.trim())
      .filter((s) => s !== ""),
  );
  const needle = last.toLowerCase();
  const out: string[] = [];
  const seen = new Set<string>();
  for (const tag of allTags) {
    if (out.length >= limit) break;
    if (selected.has(tag) || seen.has(tag)) continue;
    if (tag.toLowerCase().includes(needle)) {
      seen.add(tag);
      out.push(tag);
    }
  }
  return out;
}

export function applyTagSuggestion(input: string, tag: string): string {
  const segments = input.split(/[,，、\n]/);
  segments[segments.length - 1] = tag;
  return segments.join("，") + "，";
}

export function collectEventTags(items: EntitySummary[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    for (const tag of eventTagsOf(item)) {
      if (tag !== "" && !seen.has(tag)) {
        seen.add(tag);
        out.push(tag);
      }
    }
  }
  return out;
}

export function filterEventsByTag(items: EntitySummary[], tag: string | null): EntitySummary[] {
  if (tag === null || tag === "") return items;
  return items.filter((item) => eventTagsOf(item).includes(tag));
}

export function parseTagsInput(raw: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(/[,，、\n]/)) {
    const tag = part.trim();
    if (tag !== "" && !seen.has(tag)) {
      seen.add(tag);
      out.push(tag);
    }
  }
  return out;
}

export function tagsToInput(tags: unknown): string {
  return Array.isArray(tags)
    ? tags.filter((t): t is string => typeof t === "string").join("，")
    : "";
}

export interface EventDetailForm {
  name: string;
  description: string;
  tagsInput: string;
}

export function eventFormFromDetail(detail: {
  name: string;
  data: Record<string, unknown>;
}): EventDetailForm {
  const data = detail.data;
  return {
    name: detail.name,
    description: typeof data.description === "string" ? data.description : "",
    tagsInput: tagsToInput(data.tags),
  };
}

export function buildEventDetailPatch(
  original: { name: string; data: Record<string, unknown> },
  form: EventDetailForm,
): { name?: string; data?: Record<string, unknown> } | null {
  const patch: { name?: string; data?: Record<string, unknown> } = {};
  if (form.name.trim() !== original.name) patch.name = form.name.trim();
  const nextData: Record<string, unknown> = {};
  if (form.description.trim() !== "" || original.data.description !== undefined) {
    nextData.description = form.description.trim();
  }
  const tags = parseTagsInput(form.tagsInput);
  if (tags.length > 0 || original.data.tags !== undefined) nextData.tags = tags;
  const changed: Record<string, unknown> = {};
  for (const key of ["description", "tags"] as const) {
    if (JSON.stringify(nextData[key]) !== JSON.stringify(original.data[key])) {
      changed[key] = nextData[key];
    }
  }
  if (Object.keys(changed).length > 0) patch.data = changed;
  return patch.name === undefined && patch.data === undefined ? null : patch;
}

export function filterEventsByName(items: EntitySummary[], query: string): EntitySummary[] {
  const q = query.trim().toLowerCase();
  if (q === "") return items;
  return items.filter((item) => item.name.toLowerCase().includes(q));
}
