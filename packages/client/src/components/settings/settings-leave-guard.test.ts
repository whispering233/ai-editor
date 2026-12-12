import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const DIR = fileURLToPath(new URL(".", import.meta.url));

const DRAFT_SOURCES = [
  "project-rules-section.tsx",
  "config-file-editor.tsx",
  "search-key-panel.tsx",
  "pi-dir-panel.tsx",
  "runtime-params-panel.tsx",
  "cloud-backup-panel.tsx",
  "llm-section.tsx",
];

describe("设置页离开守卫", () => {
  it("七处草稿源都调用 useRegisterDirty(", () => {
    const missing = DRAFT_SOURCES.filter(
      (file) => !readFileSync(DIR + file, "utf8").includes("useRegisterDirty("),
    );
    expect(missing).toEqual([]);
  });

  it("配置文件编辑器按**全部槽位**判脏（切到别的槽再离开也不能丢稿）", () => {
    const source = readFileSync(DIR + "config-file-editor.tsx", "utf8");
    expect(source).toContain("useRegisterDirty(Object.values(files).some(fileDirty))");
  });

  it("备份三级 sub-nav 切项先过 confirmLeave（点已选中项早退）", () => {
    const source = readFileSync(DIR + "backup-section.tsx", "utf8");
    expect(source).toContain("if (next === panel) return;");
    expect(source).toContain("void confirmLeave().then");
  });
});
