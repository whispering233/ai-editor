import { describe, expect, it } from "vitest";
import { isCurrentBook } from "./shelf";

describe("isCurrentBook", () => {
  const book = {
    id: "proj-1",
    name: "同名书",
    path: "/root/books/同名书",
    updatedAt: "2026-09-01T10:00:00Z",
  };

  it("同 id → 当前书", () => {
    expect(isCurrentBook(book, { id: "proj-1" })).toBe(true);
  });

  it("id 不匹配即不高亮——即使 name 相同（同名不同 id 并存）", () => {
    expect(isCurrentBook(book, { id: "proj-2" })).toBe(false);
    expect(isCurrentBook({ ...book, id: "proj-2" }, { id: "proj-1" })).toBe(false);
  });

  it("未打开任何书（config = null）→ 无行高亮", () => {
    expect(isCurrentBook(book, null)).toBe(false);
  });
});
