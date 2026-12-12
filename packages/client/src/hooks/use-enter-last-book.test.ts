import { describe, expect, it } from "vitest";
import type { ProjectConfig, WorkspaceKind } from "@whispering233/ai-editor-shared";
import { shouldEnterLastBook } from "./use-enter-last-book";
import { WORKSPACE_ENTRY_PATH } from "../lib/workspace";

const config: ProjectConfig = {
  id: "proj-1",
  name: "我的小说",
  language: "zh",
  kind: "novel",
  schemaVersion: 1,
  currentPosition: null,
  deductionNodes: [],
  backupFrequencyMinutes: 10,
  premise: "",
  storyConcept: "",
  logline: "",
  createdAt: "2026-08-01T10:00:00Z",
  updatedAt: "2026-08-01T10:00:00Z",
};

describe("shouldEnterLastBook", () => {
  it("已打开项目 + 书架路由（空 hash / #/）→ 进概览", () => {
    expect(shouldEnterLastBook(config, "")).toBe(true);
    expect(shouldEnterLastBook(config, "#/")).toBe(true);
  });

  it("未打开项目 → 不进（留在书架引导 create/open）", () => {
    expect(shouldEnterLastBook(null, "#/")).toBe(false);
  });

  it("首帧已落在具体页面 → 不劫持（尊重地址栏 / 书签）", () => {
    expect(shouldEnterLastBook(config, "#/outline")).toBe(false);
    expect(shouldEnterLastBook(config, "#/preferences")).toBe(false);
  });

  it("未知 hash（回退书架）→ 视为书架路由，进概览", () => {
    expect(shouldEnterLastBook(config, "#/nope")).toBe(true);
  });
});

describe("首帧落点按工作区类型", () => {
  const forKind = (kind: WorkspaceKind): ProjectConfig => ({ ...config, kind });

  it("小说工作区：#/ 首帧 → #/overview（原行为）", () => {
    expect(shouldEnterLastBook(forKind("novel"), "#/")).toBe(true);
    expect(WORKSPACE_ENTRY_PATH.novel).toBe("/overview");
  });

  it("练习工作区：#/ 首帧 → #/practice", () => {
    expect(shouldEnterLastBook(forKind("practice"), "#/")).toBe(true);
    expect(WORKSPACE_ENTRY_PATH.practice).toBe("/practice");
  });
});
