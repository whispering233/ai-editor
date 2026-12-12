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