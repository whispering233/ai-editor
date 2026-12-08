// 内联实体高亮的纯函数（契约 = docs/design/96-entity-highlight.md §3–§4）
//
// 装饰层只吃 `{ id, name, alias? }`：位置必须由当前文档现算（不落库、不缓存偏移）。
// 词 → 实体映射与词典同源（name + alias）；同名 / 同 alias 冲突时取名录顺序第一条
// （服务端按 id 升序返回，顺序确定）。

import type { EntityDirectoryItem } from "@whispering233/ai-editor-shared";

/** 装饰层目标（只给 id + 名字；不携带摘要 / 位置） */
export interface EntityMarkTarget {
  id: string;
  name: string;
  alias?: string;
}

/** 名录 → 装饰目标（alias 去空白，空串不传） */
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

/** 词 → 实体 id（name + alias；先到先得，重复词不覆盖） */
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
