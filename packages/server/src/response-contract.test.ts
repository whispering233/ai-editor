import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const BANNED = /\w+ResSchema\.(?:parse|safeParse)\(/;

function sourceFiles(dir: string = SRC): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "node_modules") continue;
      out.push(...sourceFiles(full));
      continue;
    }
    if (!entry.endsWith(".ts") || entry.endsWith(".test.ts")) continue;
    out.push({ path: relative(SRC, full), text: readFileSync(full, "utf8") });
  }
  return out;
}

function offendersIn(text: string): number[] {
  return text
    .split(/\r?\n/)
    .map((line, index) => ({ line, no: index + 1 }))
    .filter(({ line }) => BANNED.test(line))
    .map(({ no }) => no);
}

describe("响应自检单源（源码守卫）", () => {
  it("server/src 不得在路由层 parse 响应 schema（必须走 okParsed）", () => {
    const hits = sourceFiles()
      .map((file) => ({ path: file.path, lines: offendersIn(file.text) }))
      .filter(({ lines }) => lines.length > 0)
      .map(({ path, lines }) => `${path}:L${lines.join(",")}`);
    expect(hits).toEqual([]);
  });

  it("守卫覆盖面非空（防路径/后缀写错导致静默全绿）", () => {
    const files = sourceFiles();
    expect(files.length).toBeGreaterThan(30);
    expect(files.some((file) => file.text.includes("okParsed("))).toBe(true);
  });

  it("规则自检：命中违规写法、放过参数名与入参解析", () => {
    expect(offendersIn('return c.json(ok(settingsPiDirResSchema.parse(payload)));')).toEqual([1]);
    expect(offendersIn('const x = configFileGetResSchema.safeParse(raw);')).toEqual([1]);
    expect(offendersIn('return okParsed(c, projectListResSchema, result, "list");')).toEqual([]);
    expect(offendersIn("const parsed = schema.parse(payload);")).toEqual([]);
    expect(offendersIn("const body = await parseJsonBody(c, projectAgentsPutReqSchema);")).toEqual(
      [],
    );
  });
});
