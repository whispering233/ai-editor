// 伏笔页「只看已写未回收」失败态接线守卫（源码扫描）：仓内无 jsdom，组件交互测不了——
// 失败降级的行为用扫描守住（同 `pages/outline-filter-wiring.test.ts` 的既有做法）。
// 纯判定（error / empty / list）由 `lib/hook-panel.test.ts` 的真值表覆盖；本文件只守三条**接线**：
// ① 失败分支不得把数据清空（清空 = 行内徽标凭空消失，且筛选区变成「没有命中」）
// ② 三态判定必须走纯函数（页面不得自己重复三元）
// ③ 重试只重拉 `written-unresolved` 这一个端点（不连带重拉列表 / 依赖边）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/** client `src` 根（本文件在 src/pages 下）；`URL.pathname` 在 Windows 上是 `/C:/…`，必须转平台路径 */
const SRC = fileURLToPath(new URL("..", import.meta.url));
const PAGE = "pages/HookPanel.tsx";
const LIB = "lib/hook-panel.ts";

/** 去掉注释行（`//` / `*` / `/*` 开头）——注释里提到函数名不算接线 */
function code(rel: string): string {
  return readFileSync(join(SRC, rel), "utf8")
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join("\n");
}

const page = code(PAGE);

/** 取包含某调用的 effect 片段：从该调用到其后第一个依赖数组行（`}, […]);`） */
function effectOf(source: string, call: string): string {
  const start = source.indexOf(call);
  expect(start).toBeGreaterThan(-1);
  const deps = source.indexOf("}, [", start);
  expect(deps).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf("\n", deps));
}

describe("伏笔页「已写未回收」失败态接线（源码扫描）", () => {
  it("① 失败不清空数据：唯一的数据写入在成功分支（`res.items`），catch 只置失败标记", () => {
    // 旧写法（失败分支把数据清空成空集合）一行都不许再出现
    expect(page).not.toMatch(/\.catch\(\(\) => setWrittenUnresolved\(/);
    expect(page.match(/setWrittenUnresolved\(\[\]\)/g) ?? []).toHaveLength(0);

    const block = effectOf(page, "getWrittenUnresolvedHooks()");
    // 整个取数片段里写数据的只有一处，且写的是服务端返回的 items
    expect(block.match(/setWrittenUnresolved\(/g) ?? []).toHaveLength(1);
    expect(block).toContain("setWrittenUnresolved(res.items)");
    // 失败分支可见：置 failed（保留上一次成功的数据）
    expect(block).toContain("setWrittenUnresolvedFailed(true)");
    expect(block.match(/setWrittenUnresolvedFailed\(false\)/g) ?? []).toHaveLength(1);
  });

  it("② 三态判定走纯函数：页面引用 hookPanelWrittenState(，不自拼 error/empty 三元", () => {
    expect(page).toContain("hookPanelWrittenState(");
    // 筛选区的两次渲染分支都消费同一个状态值（页面里不再出现 `visibleItems.length === 0` 的判定）
    expect(page.match(/writtenState === "error"/g) ?? []).toHaveLength(1);
    expect(page.match(/writtenState === "empty"/g) ?? []).toHaveLength(1);
    expect(page).not.toContain("visibleItems.length === 0");
  });

  it("③ 失败时不渲染「没有命中」：错误条只属于 error 分支，empty 提示只属于 empty 分支", () => {
    expect(page).toContain('message="已写未回收检测失败"');
    const errorAt = page.indexOf("writtenState === \"error\"");
    const emptyAt = page.indexOf("writtenState === \"empty\"");
    expect(errorAt).toBeGreaterThan(-1);
    expect(emptyAt).toBeGreaterThan(errorAt); // 两条分支各自独立（不是同一段里的三元）
    // 没有命中提示只留在 empty 分支之后
    expect(page.indexOf("的伏笔。</span>")).toBeGreaterThan(emptyAt);
  });

  it("③ 重试只重拉本端点：错误条 onRetry 走 writtenRetryTick，不动 reloadTick", () => {
    expect(page).toContain("onRetry={() => setWrittenRetryTick((t) => t + 1)}");
    // 本端点独立成 effect：列表 / 依赖边的 effect 只跟 reloadTick，本端点跟两个 tick
    // ⇒ 重试只重拉 `written-unresolved`，不连带重拉列表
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
    // 旧入口（各自直接 setEditTarget(null)）不得复活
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
