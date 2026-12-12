import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const INDEX_SOURCE = fileURLToPath(new URL("./index.ts", import.meta.url));

describe("API 前缀单源（源码守卫）", () => {
  it("index.ts 不得出现 `/api/v1` 字面量（必须用 shared 的 API_BASE_PATH 拼接）", () => {
    const source = readFileSync(INDEX_SOURCE, "utf8");
    const literalSites = source
      .split(/\r?\n/)
      .map((line, i) => ({ line, no: i + 1 }))
      .filter(({ line }) => line.includes('"/api/v1') || line.includes("'/api/v1"))
      .filter(({ line }) => !/^\s*(\/\/|\*|\/\*)/.test(line));
    expect(literalSites.map((s) => `L${s.no}: ${s.line.trim()}`)).toEqual([]);
  });

  it("index.ts 确实导入了 API_BASE_PATH（防止守卫在「全改成别的常量」时失真）", () => {
    const source = readFileSync(INDEX_SOURCE, "utf8");
    expect(source).toContain("API_BASE_PATH");
  });
});
