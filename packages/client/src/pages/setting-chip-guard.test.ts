import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("..", import.meta.url));

function code(rel: string): string {
  return readFileSync(join(SRC, rel), "utf8")
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join("\n");
}

const detail = code("pages/EntityDetail.tsx");
const workbench = code("pages/SettingWorkbench.tsx");

describe("设定详情引用 chip 的离开守卫（源码扫描）", () => {
  it("父 / 子两处 chip 都走 openSettingWithGuard（to + onClick 共存）", () => {
    expect(detail.match(/openSettingWithGuard\(/g) ?? []).toHaveLength(3);
    expect(detail.match(/to=\{`\/setting\//g) ?? []).toHaveLength(2);
    expect(detail).toContain("if (!isPlainLeftClick(event)) return;");
    expect(detail).toContain("void confirmLeave().then");
  });

  it("窄屏「设定树」返回条在修饰键 / 中键时早退", () => {
    expect(workbench).toContain("if (!isPlainLeftClick(e)) return;");
  });
});