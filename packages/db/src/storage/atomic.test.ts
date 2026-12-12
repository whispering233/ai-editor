import { beforeEach, describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { tempDb } from "../test-support/index.js";
import { nowIso, writeJsonAtomic } from "./atomic.js";

const temp = tempDb("ai-editor-db-atomic-");
let dir: string;

beforeEach(() => {
  dir = temp.dir;
});

const filePath = (): string => join(dir, "outline.json");
const tmpPath = (): string => join(dir, ".outline.json.tmp");

describe("writeJsonAtomic 原子写", () => {
  it("写后读回内容一致（JSON 深比较），临时文件不残留", () => {
    const data = { id: "root", schema_version: 1, children: [{ id: "sc-1", title: "场景" }] };
    writeJsonAtomic(filePath(), data);

    expect(JSON.parse(readFileSync(filePath(), "utf8"))).toEqual(data);
    expect(existsSync(tmpPath())).toBe(false);
    expect(readdirSync(dir)).toEqual(["outline.json"]);
  });

  it("模拟写中断：目标目录不存在时写失败，原文件内容完好、未产生新文件", () => {
    writeJsonAtomic(filePath(), { version: "old" });
    const original = readFileSync(filePath(), "utf8");

    const badPath = join(dir, "nope", "outline.json");
    expect(() => writeJsonAtomic(badPath, { version: "new" })).toThrow();

    expect(readFileSync(filePath(), "utf8")).toBe(original);
    expect(existsSync(tmpPath())).toBe(false);
  });

  it("临时文件残留（上次崩溃现场）时再次写成功，且残留被清理", () => {
    writeFileSync(tmpPath(), '{"partial":true}');
    expect(existsSync(tmpPath())).toBe(true);

    const data = { ok: true };
    writeJsonAtomic(filePath(), data);

    expect(JSON.parse(readFileSync(filePath(), "utf8"))).toEqual(data);
    expect(existsSync(tmpPath())).toBe(false);
  });

  it("覆盖写：旧文件被新内容原子替换，读回为新内容", () => {
    writeJsonAtomic(filePath(), { n: 1 });
    writeJsonAtomic(filePath(), { n: 2 });
    expect(JSON.parse(readFileSync(filePath(), "utf8"))).toEqual({ n: 2 });
  });

  it("序列化格式为 2 空格缩进 + 尾部换行", () => {
    writeJsonAtomic(filePath(), { a: 1 });
    const raw = readFileSync(filePath(), "utf8");
    expect(raw).toBe('{\n  "a": 1\n}\n');
  });
});

describe("nowIso 时间辅助", () => {
  it("返回合法 ISO 8601 字符串", () => {
    const iso = nowIso();
    expect(Number.isNaN(Date.parse(iso))).toBe(false);
    expect(new Date(iso).toISOString()).toBe(iso);
  });
});
