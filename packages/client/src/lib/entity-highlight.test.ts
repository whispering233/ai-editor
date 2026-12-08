// 内联实体高亮的纯函数测试（契约 = docs/design/96-entity-highlight.md §3–§4）
import { describe, expect, it } from "vitest";
import type { EntityDirectoryItem } from "@whispering233/ai-editor-shared";
import { entityWordToId, toEntityMarkTargets } from "./entity-highlight";

const item = (id: string, name: string, alias?: string): EntityDirectoryItem => ({
  id,
  type: "character",
  name,
  alias,
  summary: {},
  createdAt: "",
  updatedAt: "",
});

describe("toEntityMarkTargets", () => {
  it("保留 name、alias 去空白；空 alias 不传", () => {
    expect(
      toEntityMarkTargets([item("c1", "温河清", "  阿河 "), item("c2", "苏初霁", "  ")]),
    ).toEqual([
      { id: "c1", name: "温河清", alias: "阿河" },
      { id: "c2", name: "苏初霁" },
    ]);
  });
});

describe("entityWordToId", () => {
  it("name + alias 都进映射；重复词先到先得（名录顺序 = id 升序）", () => {
    const map = entityWordToId([
      { id: "c1", name: "顾明", alias: "小明" },
      { id: "c2", name: "顾明远" },
      { id: "c3", name: "小明" },
    ]);
    expect(map.get("顾明")).toBe("c1");
    expect(map.get("顾明远")).toBe("c2");
    expect(map.get("小明")).toBe("c1");
  });
});
