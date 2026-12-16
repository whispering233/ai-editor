import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { vi } from "vitest";
import type { ProjectConfig } from "@whispering233/ai-editor-shared";

export function renderHtml(node: ReactElement): string {
  return renderToString(node).replace(/<!--[^>]*-->/g, "");
}

export function stubRailStorage(
  key: string,
  layout: { width: number | null; collapsed: boolean; detailCollapsed?: boolean },
): void {
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (k: string) => (k === key ? JSON.stringify(layout) : null),
      setItem: () => {},
    },
  });
}

export function projectConfigFixture(overrides: Partial<ProjectConfig> = {}): ProjectConfig {
  return {
    id: "proj-1",
    name: "我的小说",
    language: "zh",
    kind: "novel",
    authorId: null,
    schemaVersion: 1,
    currentPosition: null,
    deductionNodes: [],
    backupFrequencyMinutes: 10,
    premise: "",
    storyConcept: "",
    logline: "",
    createdAt: "2026-08-01T10:00:00Z",
    updatedAt: "2026-08-01T10:00:00Z",
    ...overrides,
  };
}
