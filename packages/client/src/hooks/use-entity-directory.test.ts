// 实体名录 hook 的接线口径（仓内无 jsdom，走源码断言）：
// - 挂载 / 开关打开时首拉（useDataRefresh 有首帧守卫，不能只挂它）
// - 关闭早退、不发请求
// - 迟到响应按 seq 丢弃
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./use-entity-directory.ts", import.meta.url), "utf8");

describe("useEntityDirectory（源码口径）", () => {
  it("挂载首拉 + useDataRefresh 只负责刷新", () => {
    expect(source).toContain("void reload()");
    expect(source).toContain("useDataRefresh(");
    expect(source).toContain("getEntityDirectory()");
  });

  it("关闭早退不发请求；迟到响应按 seq 丢弃", () => {
    expect(source).toContain("if (!enabled)");
    expect(source).toContain("seqRef");
    expect(source).toContain("seqRef.current !== seq");
  });
});
