import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { expect, vi } from "vitest";
import type {
  OutlineChapter,
  OutlineNodeMetadata,
  OutlineScene,
  OutlineTree,
  OutlineVolume,
  ProjectConfig,
} from "@whispering233/ai-editor-shared";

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

export function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

export function textareas(html: string): string[] {
  return [...html.matchAll(/<textarea[\s\S]*?<\/textarea>/g)].map((match) => match[0]);
}

export function buttonHtml(html: string, label: string): string {
  const index = html.indexOf(label);
  expect(index, label).toBeGreaterThan(0);
  return html.slice(html.lastIndexOf("<button", index), html.indexOf("</button>", index));
}

export function expectContains(actual: string, fragments: string[]): void {
  for (const fragment of fragments) expect(actual, fragment).toContain(fragment);
}

export function expectMissing(actual: string, fragments: string[]): void {
  for (const fragment of fragments) expect(actual, fragment).not.toContain(fragment);
}

export interface OutlineNodeOptions {
  updatedAt?: string;
  metadata?: OutlineNodeMetadata;
  data?: Record<string, unknown>;
  deleted?: boolean;
  summary?: string;
  children?: OutlineScene[];
  scenes?: string[];
  textLength?: number;
  documentUpdatedAt?: string;
}

export function outlineChapter(
  id: string,
  title: string,
  options: OutlineNodeOptions = {},
): OutlineChapter {
  const {
    updatedAt = "t",
    metadata,
    data,
    deleted,
    summary,
    children,
    scenes,
    textLength,
    documentUpdatedAt,
  } = options;
  const nodeMetadata =
    metadata ??
    (textLength === undefined && documentUpdatedAt === undefined
      ? undefined
      : {
          ...(textLength === undefined ? {} : { textLength }),
          ...(documentUpdatedAt === undefined ? {} : { documentUpdatedAt }),
        });
  const nodeChildren =
    children ??
    scenes?.map((sceneId) => ({
      id: sceneId,
      type: "scene" as const,
      title: sceneId,
      updatedAt,
    }));
  return {
    id,
    type: "chapter",
    title,
    updatedAt,
    ...(nodeChildren === undefined ? {} : { children: nodeChildren }),
    ...(summary === undefined ? {} : { summary }),
    ...(nodeMetadata === undefined ? {} : { metadata: nodeMetadata }),
    ...(data === undefined ? {} : { data }),
    ...(deleted === undefined ? {} : { deleted }),
  };
}

export interface OutlineVolumeOptions {
  updatedAt?: string;
  deleted?: boolean;
  data?: Record<string, unknown>;
  summary?: string;
}

export function outlineVolume(
  id: string,
  title: string,
  children: OutlineChapter[] = [],
  options: OutlineVolumeOptions = {},
): OutlineVolume {
  const { updatedAt = "t", deleted, data, summary } = options;
  return {
    id,
    type: "volume",
    title,
    updatedAt,
    children,
    ...(summary === undefined ? {} : { summary }),
    ...(data === undefined ? {} : { data }),
    ...(deleted === undefined ? {} : { deleted }),
  };
}

export function outlineTree(
  children: OutlineTree["children"],
  options: { schemaVersion?: number } = {},
): OutlineTree {
  return { id: "root", type: "root", schemaVersion: options.schemaVersion ?? 1, children };
}
