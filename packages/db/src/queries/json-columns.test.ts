// JSON 列防御解析单测（唯一实现）
// 覆盖：对象列 / 数组列各自的兜底；数组不能被当成对象（历史 bug：entities.data 曾把 [] 当对象）。
import { describe, expect, it } from "vitest";
import { parseJsonArrayColumn, parseJsonObjectColumn } from "./json-columns.js";

describe("parseJsonObjectColumn", () => {
  it("合法对象原样返回（含空对象）", () => {
    expect(parseJsonObjectColumn('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonObjectColumn("{}")).toEqual({});
  });

  it("非法 / 非字符串 / 空串 / JSON null / 数组 → null", () => {
    expect(parseJsonObjectColumn("{oops")).toBeNull();
    expect(parseJsonObjectColumn(null)).toBeNull();
    expect(parseJsonObjectColumn(42)).toBeNull();
    expect(parseJsonObjectColumn("")).toBeNull();
    expect(parseJsonObjectColumn("null")).toBeNull();
    // 数组不是对象：`entities.data` 兜底为 {} 靠这条（调用点 `?? {}`）
    expect(parseJsonObjectColumn("[]")).toBeNull();
    expect(parseJsonObjectColumn("[1,2]")).toBeNull();
  });

  it("调用点兜底：`?? {}` 得到空对象、`?? null` 得到解析器原值", () => {
    expect(parseJsonObjectColumn("坏") ?? {}).toEqual({});
    expect(parseJsonObjectColumn("坏") ?? null).toBeNull();
  });
});

describe("parseJsonArrayColumn", () => {
  it("合法数组原样返回（含空数组）", () => {
    expect(parseJsonArrayColumn("[1,2]")).toEqual([1, 2]);
    expect(parseJsonArrayColumn("[]")).toEqual([]);
  });

  it("非法 / 非字符串 / 空串 / 对象 / JSON null → 空数组（调用方一律按可迭代处理）", () => {
    expect(parseJsonArrayColumn("[oops")).toEqual([]);
    expect(parseJsonArrayColumn(undefined)).toEqual([]);
    expect(parseJsonArrayColumn("")).toEqual([]);
    expect(parseJsonArrayColumn("null")).toEqual([]);
    expect(parseJsonArrayColumn('{"a":1}')).toEqual([]);
  });
});
