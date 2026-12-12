import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const chapterEditor = readFileSync(new URL("./chapter-editor.tsx", import.meta.url), "utf8");

function functionSource(start: string): string {
  const from = chapterEditor.indexOf(start);
  expect(from).toBeGreaterThan(-1);
  const end = chapterEditor.indexOf("\n  }\n", from);
  expect(end).toBeGreaterThan(-1);
  return chapterEditor.slice(from, end);
}

describe("卸载标志与 flush 同一个 effect（cleanup 里先置位、再落盘）", () => {
  it("`unmountedRef.current = true` 出现在 `autosave.flush()` 之前，且 setup 复位置 `false`", () => {
    const from = chapterEditor.indexOf("unmountedRef.current = false");
    expect(from).toBeGreaterThan(-1);
    const end = chapterEditor.indexOf("}, [autosave]);", from);
    expect(end).toBeGreaterThan(from);
    const effect = chapterEditor.slice(from, end);
    const marked = effect.indexOf("unmountedRef.current = true");
    const flushed = effect.indexOf("autosave.flush()");
    expect(marked).toBeGreaterThan(-1);
    expect(flushed).toBeGreaterThan(marked);
    expect(effect).toContain("void autosave.flush()");
  });
});

describe("保存失败分支按「是否已卸载」分流", () => {
  it("`saveContent` 的 catch 分支含 `unmountedRef.current`；门内只报告并 `return false`，state 写入全在门后", () => {
    const source = functionSource("async function saveContent");
    const gate = source.indexOf("if (unmountedRef.current) {");
    expect(gate).toBeGreaterThan(-1);
    expect(source.slice(source.indexOf("} catch (err) {"))).toContain("unmountedRef.current");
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
    const report = functionSource("function reportDetachedSaveFailure");
    expect(report).toContain("detachedSaveFailureMessage({");
    expect(report).toContain("label: chapterLabel ?? chapterTitle");
    expect(report).toContain("action })");
    expect(report).toContain("if (message === null) return;");
    expect(report).toMatch(/showToast\(message, "error", "save"\)/);
    expect(report).not.toMatch(/kind:\s*action/);
    expect(report).not.toContain('action === "conflict"');
  });
});
