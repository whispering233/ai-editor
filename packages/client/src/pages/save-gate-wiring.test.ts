// 详情保存按钮的脏门禁接线（源码扫描）：仓内无 jsdom，页面容器的按钮态测不了。
// 纯 dirty 判定各自有单测（`diffData` / `isOutlineDetailDirty` / `buildEventDetailPatch`）；
// 本文件只守「五处保存按钮都读了同一份 dirty」这一条接线。
// 漏接线的表现：按钮永远可点（回到「点了保存以为存了」），或永远禁用（保存不可达）——两种都不报错。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/** client `src` 根（本文件在 src/pages 下）；`URL.pathname` 在 Windows 上是 `/C:/…`，必须转平台路径 */
const SRC = fileURLToPath(new URL("..", import.meta.url));

/** 去掉注释行（`//` / `*` / `/*` 开头）——注释里提到表达式不算接线 */
function code(rel: string): string {
  return readFileSync(join(SRC, rel), "utf8")
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join("\n");
}

describe("详情保存按钮的脏门禁（源码扫描）", () => {
  it("EntityDetail 两套页头都按 dirty 门禁", () => {
    const source = code("pages/EntityDetail.tsx");
    expect(source.match(/disabled=\{!detail \|\| !dirty \|\| saving\}/g) ?? []).toHaveLength(2);
  });

  it("OutlineDetail / TimelineDetail / HookPanel / 人物详情都按 dirty 门禁", () => {
    expect(code("pages/OutlineDetail.tsx")).toContain("disabled={!dirty || saving}");
    expect(code("pages/TimelineDetail.tsx")).toContain("disabled={!detail || !dirty || saving}");
    const hook = code("pages/HookPanel.tsx");
    expect(hook).toContain("const editDirty =");
    expect(hook).toContain("disabled={editSaving || !editDirty}");
    expect(code("components/character/character-detail.tsx")).toContain(
      "disabled={saving || !dirty}",
    );
  });

  it("参考资料工具条保存不在门禁范围（点击恒发一次 PUT）", () => {
    expect(code("pages/ReferenceDetail.tsx")).not.toContain("disabled={!metadataDirty");
  });
});

describe("参考资料元信息的判脏与守卫（源码扫描）", () => {
  it("状态行读 metadataDirty，且元信息脏时注册离开守卫", () => {
    const source = code("pages/ReferenceDetail.tsx");
    expect(source).toContain("referenceMetadataDirty(detail, form)");
    expect(source).toContain("useUnsavedGuard(metadataDirty");
    expect(source).toContain("state={displayedSaveState}");
  });
});