// 实体悬停卡（仓内无 jsdom，走源码断言）：链接单源 = entityDetailPath；位置走纯函数
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./entity-hover-card.tsx", import.meta.url), "utf8");

describe("EntityHoverCard（源码口径）", () => {
  it("类型 / 名字 / 别名 / 摘要 + 查看档案链接", () => {
    expect(source).toContain("ENTITY_TYPE_LABELS[entity.type]");
    expect(source).toContain("别名：");
    expect(source).toContain("entitySummaryLines(entity)");
    expect(source).toContain("查看档案");
  });

  it("链接目标单源 = entityDetailPath；位置走 entityCardPosition", () => {
    expect(source).toContain("entityDetailPath(entity.type, entity.id)");
    expect(source).toContain("entityCardPosition(");
  });
});
