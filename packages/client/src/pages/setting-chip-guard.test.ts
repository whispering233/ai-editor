// 设定详情引用 chip 的离开守卫接线（源码扫描）：仓内无 jsdom，chip 的点击行为测不了。
// 纯判定由 `lib/click.test.ts` 覆盖；本文件只守两条接线：
// ① 父 / 子两处层级 chip 都同时给 `to` 与 `onClick`（少了 to 就丢掉中键 / 新标签页语义）；
// ② 两处都走同一个守卫函数（普通左键先 confirmLeave 再 navigate），窄屏返回条同理。
// 漏接线的表现：chip 直接 navigate 而表单是 dirty ⇒ 未保存修改被静默丢弃，类型与纯函数测试都绿。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/** client `src` 根（本文件在 src/pages 下）；`URL.pathname` 在 Windows 上是 `/C:/…`，必须转平台路径 */
const SRC = fileURLToPath(new URL("..", import.meta.url));

/** 去掉注释行（`//` / `*` / `/*` 开头）——注释里提到函数名不算接线 */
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
    // 定义 1 处 + 调用 2 处（上级 / 子设定）
    expect(detail.match(/openSettingWithGuard\(/g) ?? []).toHaveLength(3);
    // 两处 chip 都保留 to（中键 / 修饰键的原生新标签页语义）
    expect(detail.match(/to=\{`\/setting\//g) ?? []).toHaveLength(2);
    expect(detail).toContain("if (!isPlainLeftClick(event)) return;");
    expect(detail).toContain("void confirmLeave().then");
  });

  it("窄屏「设定树」返回条在修饰键 / 中键时早退", () => {
    expect(workbench).toContain("if (!isPlainLeftClick(e)) return;");
  });
});