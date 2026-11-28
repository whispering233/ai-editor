// 切章卸载 flush 失败的可见性守卫（源码扫描型，仓内无 jsdom）：
// 组件卸载后 `setSaveError` / `setConflictOpen(true)` / `setContent(null)` 都无处呈现 ⇒ 失败分支必须先判
// 「组件已走」再改走全局 toast（`FeedbackHost` 挂在 AppShell 根部，不随路由卸载）。
// 文案本身（含章标识 / 两种原因不相等）在 lib/manuscript.test.ts 断言。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const chapterEditor = readFileSync(new URL("./chapter-editor.tsx", import.meta.url), "utf8");

/** 取组件内某个函数声明到其闭合行（同缩进的 `  }`）之间的源码 */
function functionSource(start: string): string {
  const from = chapterEditor.indexOf(start);
  expect(from).toBeGreaterThan(-1);
  const end = chapterEditor.indexOf("\n  }\n", from);
  expect(end).toBeGreaterThan(-1);
  return chapterEditor.slice(from, end);
}

describe("卸载标志与 flush 同一个 effect（cleanup 里先置位、再落盘）", () => {
  it("`unmountedRef.current = true` 出现在 `autosave.flush()` 之前，且 setup 复位置 `false`", () => {
    // 拆到另一个 effect 会因 cleanup 顺序让 flush 先跑（标志还是 false），失败仍落到已卸载组件的 state；
    // setup 不复位则 StrictMode 双挂载下 ref 恒真（dev 下正常保存也被当成分离态）
    const from = chapterEditor.indexOf("unmountedRef.current = false");
    expect(from).toBeGreaterThan(-1);
    const end = chapterEditor.indexOf("}, [autosave]);", from);
    expect(end).toBeGreaterThan(from);
    const effect = chapterEditor.slice(from, end);
    const marked = effect.indexOf("unmountedRef.current = true");
    const flushed = effect.indexOf("autosave.flush()");
    expect(marked).toBeGreaterThan(-1);
    expect(flushed).toBeGreaterThan(marked);
    expect(effect).toContain("void autosave.flush()"); // cleanup 内不 await（既有口径）
  });
});

describe("保存失败分支按「是否已卸载」分流", () => {
  it("`saveContent` 的 catch 分支含 `unmountedRef.current`；门内只报告并 `return false`，state 写入全在门后", () => {
    const source = functionSource("async function saveContent");
    const gate = source.indexOf("if (unmountedRef.current) {");
    expect(gate).toBeGreaterThan(-1);
    expect(source.slice(source.indexOf("} catch (err) {"))).toContain("unmountedRef.current");
    // 门内：报告失败 + 立刻返回（挂载中行为不变，组件 state 一律放行给下面的分支）
    const detached = source.slice(gate, source.indexOf('setSaveState("idle")', gate));
    expect(detached).toContain("reportDetachedSaveFailure(action);");
    expect(detached).toContain("return false;");
    for (const write of [
      'setSaveState("idle")',
      "setConflictOpen(true)",
      "setSaveError(failure.message)",
      "setContent(null)",
    ]) {
      expect(source.indexOf(write)).toBeGreaterThan(gate);
    }
    // 卸载后唯一的提示通道：分流与不提示全由纯函数决定（`null` = 不提示），调用点不做映射——
    // 映射写错只会报一句普通失败，用户会当成网络失败；文案本身在 lib/manuscript.test.ts 断言。
    const report = functionSource("function reportDetachedSaveFailure");
    expect(report).toContain("detachedSaveFailureMessage({");
    expect(report).toContain("label: chapterLabel ?? chapterTitle");
    expect(report).toContain("action })"); // action 原样传入，不在调用点映射
    expect(report).toContain("if (message === null) return;");
    expect(report).toMatch(/showToast\(message, "error", "save"\)/);
    // 不得再把 `action` 映射成内部种类（旧写法 `kind: action === "conflict" ? …`）
    expect(report).not.toMatch(/kind:\s*action/);
    expect(report).not.toContain('action === "conflict"');
  });
});
