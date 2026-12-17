import { describe, expect, it } from "vitest";
import { resolveSaveState } from "./save-status";

describe("resolveSaveState", () => {
  it("saving 优先于 dirty 与 savedAt", () => {
    expect(resolveSaveState({ saving: true, dirty: true, savedAt: new Date() })).toBe("saving");
  });

  it("dirty 优先于 savedAt", () => {
    expect(resolveSaveState({ saving: false, dirty: true, savedAt: new Date() })).toBe("pending");
  });

  it("无改动且已保存 → saved", () => {
    expect(resolveSaveState({ saving: false, dirty: false, savedAt: new Date() })).toBe("saved");
  });

  it("其余 → idle", () => {
    expect(resolveSaveState({ saving: false, dirty: false, savedAt: null })).toBe("idle");
  });
});
