import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const PAGE = "pages/HookPanel.tsx";
const LIB = "lib/hook-panel.ts";

function code(rel: string): string {
  return readFileSync(join(SRC, rel), "utf8")
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join("\n");
}

const page = code(PAGE);

function effectOf(source: string, call: string): string {
  const start = source.indexOf(call);
  expect(start).toBeGreaterThan(-1);
  const deps = source.indexOf("}, [", start);
  expect(deps).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf("\n", deps));
}

describe("伏笔页「已写未回收」失败态接线（源码扫描）", () => {
  it("① 失败不清空数据：唯一的数据写入在成功分支（`res.items`），catch 只置失败标记", () => {
    expect(page).not.toMatch(/\.catch\(\(\) => setWrittenUnresolved\(/);
    expect(page.match(/setWrittenUnresolved\(\[\]\)/g) ?? []).toHaveLength(0);

    const block = effectOf(page, "getWrittenUnresolvedHooks()");
    expect(block.match(/setWrittenUnresolved\(/g) ?? []).toHaveLength(1);
    expect(block).toContain("setWrittenUnresolved(res.items)");
    expect(block).toContain("setWrittenUnresolvedFailed(true)");
    expect(block.match(/setWrittenUnresolvedFailed\(false\)/g) ?? []).toHaveLength(1);
  });

  it("② 三态判定走纯函数：页面引用 hookPanelWrittenState(，不自拼 error/empty 三元", () => {
    expect(page).toContain("hookPanelWrittenState(");
    expect(page.match(/writtenState === "error"/g) ?? []).toHaveLength(1);
    expect(page.match(/writtenState === "empty"/g) ?? []).toHaveLength(1);
    expect(page).not.toContain("visibleItems.length === 0");
  });

  it("③ 失败时不渲染「没有命中」：错误条只属于 error 分支，empty 提示只属于 empty 分支", () => {
    expect(page).toContain('message="已写未回收检测失败"');
    const errorAt = page.indexOf("writtenState === \"error\"");
    const emptyAt = page.indexOf("writtenState === \"empty\"");
    expect(errorAt).toBeGreaterThan(-1);
    expect(emptyAt).toBeGreaterThan(errorAt);
    expect(page.indexOf("的伏笔。</span>")).toBeGreaterThan(emptyAt);
  });

  it("③ 重试只重拉本端点：错误条 onRetry 走 writtenRetryTick，不动 reloadTick", () => {
    expect(page).toContain("onRetry={() => setWrittenRetryTick((t) => t + 1)}");
    expect(effectOf(page, "getWrittenUnresolvedHooks()")).toContain(
      "}, [reloadTick, writtenRetryTick]);",
    );
    expect(effectOf(page, 'listEntities("hook"')).toContain("}, [reloadTick]);");
  });

  it("纯函数语义在 lib 里（页面只消费，不复制判定）", () => {
    const lib = code(LIB);
    expect(lib).toContain("export function hookPanelWrittenState(");
    expect(lib).toContain('if (input.enabled && input.failed) return "error";');
    expect(lib).toContain('if (input.count === 0) return "empty";');
  });
});

describe("伏笔编辑弹窗的未保存确认（源码扫描）", () => {
  it("① 三条关闭路径共用一个关闭函数（Esc / 遮罩 / 取消）", () => {
    expect(page).toContain("async function requestCloseEdit(");
    expect(page).toContain("if (!v) void requestCloseEdit();");
    expect(page).toContain("onClick={() => void requestCloseEdit()}");
    expect(page).not.toContain("!v && !editSaving && setEditTarget(null)");
    expect(page).not.toContain('<Button onClick={() => setEditTarget(null)} disabled={editSaving}>');
  });

  it("② 在途早退 + 脏时 confirm（不静默丢草稿）", () => {
    const start = page.indexOf("async function requestCloseEdit(");
    expect(start).toBeGreaterThan(-1);
    const body = page.slice(start, page.indexOf("useSaveShortcut(", start));
    expect(body).toContain("if (editSaving) return;");
    expect(body).toContain("if (editDirty) {");
    expect(body).toContain("await useUiStore.getState().confirm(");
    expect(body).toContain("if (!ok) return;");
    expect(body).toContain("setEditTarget(null);");
  });

  it("③ 脏判定复用保存侧 diffData（页面不另算一套）", () => {
    expect(page).toContain("diffData(editTarget.data, editForm) !== null");
  });
});
