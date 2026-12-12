import { describe, expect, it } from "vitest";
import { isCurrentPositionHost } from "./current-position";

describe("isCurrentPositionHost（当前位置仅章）", () => {
  it("chapter → true", () => {
    expect(isCurrentPositionHost("chapter")).toBe(true);
  });

  it("volume / scene → false（卷太粗、场景太碎）", () => {
    expect(isCurrentPositionHost("volume")).toBe(false);
    expect(isCurrentPositionHost("scene")).toBe(false);
  });
});
