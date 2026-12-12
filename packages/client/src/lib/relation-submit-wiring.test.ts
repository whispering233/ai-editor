import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const DIALOG = "components/entity/create-relation-dialog.tsx";

function sourceFiles(dir: string = SRC): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full));
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry) || /\.test\.(ts|tsx)$/.test(entry)) continue;
    out.push({ path: relative(SRC, full).split(sep).join("/"), text: readFileSync(full, "utf8") });
  }
  return out;
}

function code(text: string): string {
  return text
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join("\n");
}

const FILES = sourceFiles();

describe("关系提交接线（源码扫描）", () => {
  it("建立关联对话框调用 relationSubmitError（提交判定唯一入口）", () => {
    const dialog = FILES.find((file) => file.path === DIALOG);
    expect(dialog, `${DIALOG} 不存在`).toBeDefined();
    expect(code(dialog!.text)).toContain("relationSubmitError(");
  });

  it("relationTypeSyntaxError 调用点只在 lib/relation-types.ts（对话框不自己查语法）", () => {
    const callers = FILES.filter((file) => code(file.text).includes("relationTypeSyntaxError(")).map(
      (file) => file.path,
    );
    expect(callers).toEqual(["lib/relation-types.ts"]);
  });
});
