// 源码守卫：API 路径前缀必须来自 shared 的 `API_BASE_PATH`，不得在路由注册处再写 `/api/v1` 字面量。
//
// 为什么用源码扫描而不是逐端点断言：新挂一组路由时最容易漏改前缀，逐端点断言只能覆盖「已知端点」，
// 新增的那一行照样能溜过去。这里守的是**写法**（不许出现字面量），与端点清单解耦。
//
// 已知例外（有意保留字面量）：`index.ts` 里 `path.startsWith("/api/")` 判断的是**根前缀** `/api`，
// 与版本段无关（SPA 静态回退用它区分「API 404 出 JSON」与「其余路径回 index.html」）。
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
      // 注释里提到该前缀属说明性文字，不算路由注册
      .filter(({ line }) => !/^\s*(\/\/|\*|\/\*)/.test(line));
    expect(literalSites.map((s) => `L${s.no}: ${s.line.trim()}`)).toEqual([]);
  });

  it("index.ts 确实导入了 API_BASE_PATH（防止守卫在「全改成别的常量」时失真）", () => {
    const source = readFileSync(INDEX_SOURCE, "utf8");
    expect(source).toContain("API_BASE_PATH");
  });
});
