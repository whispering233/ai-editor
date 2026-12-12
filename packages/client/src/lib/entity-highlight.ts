import type { EntityDirectoryItem } from "@whispering233/ai-editor-shared";

export interface EntityMarkTarget {
  id: string;
  name: string;
  alias?: string;
}

export function toEntityMarkTargets(items: readonly EntityDirectoryItem[]): EntityMarkTarget[] {
  return items.map((item) => {
    const alias = item.alias?.trim();
    return {
      id: item.id,
      name: item.name,
      ...(alias !== undefined && alias !== "" ? { alias } : {}),
    };
  });
}

export function entityWordToId(targets: readonly EntityMarkTarget[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const target of targets) {
    for (const candidate of [target.name, target.alias]) {
      const word = candidate?.trim();
      if (word === undefined || word === "" || map.has(word)) continue;
      map.set(word, target.id);
    }
  }
  return map;
}
