import { describe, expect, it } from "vitest";
import { asRecord, isRecord } from "./object";

class Example {
  value = 1;
}

describe("isRecord：只回答「能不能按对象取键」", () => {
  it("普通对象与无原型对象算对象", () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord(Object.create(null))).toBe(true);
  });

  it("null / undefined / 数组 / 基本类型 / 函数不算", () => {
    for (const value of [null, undefined, [], [1], "x", 1, true, Symbol("s"), () => 1]) {
      expect(isRecord(value)).toBe(false);
      expect(asRecord(value)).toBeNull();
    }
  });

  it("类实例算对象（typeof 语义；不校验原型）", () => {
    const instance = new Example();
    expect(isRecord(instance)).toBe(true);
    expect(asRecord(instance)).toBe(instance);
  });
});

describe("asRecord：成功时返回同一引用", () => {
  it("对象原样返回，失败返回 null", () => {
    const value = { a: 1 };
    expect(asRecord(value)).toBe(value);
    expect(asRecord(null)).toBeNull();
    expect(asRecord([value])).toBeNull();
  });
});
