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

const ROUTES = join(SRC, "routes");
const ROUTE_BANNED: { pattern: RegExp; why: string }[] = [
  { pattern: /c\.json\(\s*ok\(/, why: "成功响应必须走 okParsed / okShared" },
  { pattern: /success:\s*true/, why: "不得在路由手写成功信封" },
  { pattern: /okShared\((?!<)/, why: "okShared 必须显式给类型实参" },
];

function routeOffenders(text: string): string[] {
  return ROUTE_BANNED.filter((rule) => rule.pattern.test(text)).map((rule) => rule.why);
}

describe("响应出口门禁（routes 专用源码守卫）", () => {
  it("routes 不得出现裸 ok() 出口 / 手写成功信封 / 省略类型实参的 okShared", () => {
    const hits = sourceFiles(ROUTES)
      .map((file) => ({ path: file.path, why: routeOffenders(file.text) }))
      .filter(({ why }) => why.length > 0)
      .map(({ path, why }) => `${path}: ${why.join("；")}`);
    expect(hits).toEqual([]);
  });

  it("守卫覆盖面非空（防路径写错导致静默全绿）", () => {
    const files = sourceFiles(ROUTES);
    expect(files.length).toBeGreaterThan(10);
    expect(files.some((file) => file.text.includes("okParsed("))).toBe(true);
    expect(files.some((file) => file.text.includes("okShared<"))).toBe(true);
  });

  it("规则自检", () => {
    expect(routeOffenders("return c.json(ok(payload));")).toHaveLength(1);
    expect(routeOffenders("return c.json({ success: true, data });")).toHaveLength(1);
    expect(routeOffenders("return c.json(okShared(payload));")).toHaveLength(1);
    expect(routeOffenders("return c.json(okShared<ProjectConfig>(payload));")).toEqual([]);
    expect(routeOffenders("return okParsed(c, projectListResSchema, result, \"list\");")).toEqual([]);
  });

  it("ok 已不再对外导出（路由拿不到裸信封）", () => {
    const text = readFileSync(join(SRC, "middleware/error.ts"), "utf8");
    expect(/export function ok\s*[<(]/.test(text)).toBe(false);
  });
});
