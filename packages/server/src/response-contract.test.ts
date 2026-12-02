// 响应自检守卫：`packages/server/src` 里不得出现绕过 `okParsed` 的响应构造。
//
// 为什么是源码扫描而不是逐端点断言：`schema.parse` 失败会冒泡成 `ZodError`，而 `errorHandler`
// 把 `ZodError` 一律当**入参**校验错误转 400 —— 于是「我们自己构造的响应不符合 shared 契约」
// 会被报成「用户参数错」。唯一正确出口是 `middleware/error.ts` 的 `okParsed`（转 500）。
// 这条规则守的是**写法**：只要响应 schema 在路由层被 `.parse`/`.safeParse`，就一定是绕过了它。
//
// 例外：`middleware/error.ts` 内部对**参数** `schema.parse(payload)` 不算（形参名不是 `*ResSchema`）；
// 测试文件（`*.test.ts`）不参与扫描（本文件的夹具就含违规写法）。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL(".", import.meta.url));
/** 响应 schema 在路由层被消费的写法；命中即违规 */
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
    // 唯一正确出口确实在被扫描范围内（否则规则可能在「全改成别的写法」时失真）
    expect(files.some((file) => file.text.includes("okParsed("))).toBe(true);
  });

  it("规则自检：命中违规写法、放过参数名与入参解析", () => {
    expect(offendersIn('return c.json(ok(settingsPiDirResSchema.parse(payload)));')).toEqual([1]);
    expect(offendersIn('const x = configFileGetResSchema.safeParse(raw);')).toEqual([1]);
    expect(offendersIn('return okParsed(c, projectListResSchema, result, "list");')).toEqual([]);
    // 形参名不是 `*ResSchema` ⇒ 不属响应契约面（okParsed 自身实现、其它 schema 复用）
    expect(offendersIn("const parsed = schema.parse(payload);")).toEqual([]);
    expect(offendersIn("const body = await parseJsonBody(c, projectAgentsPutReqSchema);")).toEqual(
      [],
    );
  });
});
