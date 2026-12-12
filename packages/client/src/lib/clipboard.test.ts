import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "./clipboard";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("copyText：剪贴板写入", () => {
  it("写成功 → true，且原样写入传入文本", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await expect(copyText("## 原始 markdown")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("## 原始 markdown");
  });

  it("权限被拒 / 写入抛错 → false（不抛）", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
    await expect(copyText("x")).resolves.toBe(false);
  });

  it("能力缺失（无 clipboard / 无 writeText）→ false（不抛）", async () => {
    vi.stubGlobal("navigator", {});
    await expect(copyText("x")).resolves.toBe(false);
    vi.stubGlobal("navigator", { clipboard: {} });
    await expect(copyText("x")).resolves.toBe(false);
  });
});
