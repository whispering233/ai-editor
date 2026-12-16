import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach } from "vitest";
import { closeDatabase, openDatabase, type Db } from "@whispering233/ai-editor-db";
import type { ToolContext } from "../context.js";

export interface ToolFixture {
  readonly dir: string;
  readonly db: Db;
  readonly ctx: ToolContext;
}

export function tempToolFixture(prefix: string, projectId = "proj-test"): ToolFixture {
  let dir: string | undefined;
  let db: Db | undefined;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), prefix));
    db = openDatabase(join(dir, "data.db"));
  });
  afterEach(() => {
    if (db !== undefined) closeDatabase(db);
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    db = undefined;
    dir = undefined;
  });

  const read = <Value>(value: Value | undefined, field: string): Value => {
    if (value === undefined) throw new Error(`tempToolFixture: \`${field}\` 在 beforeEach 之后才能读`);
    return value;
  };
  return {
    get dir(): string {
      return read(dir, "dir");
    },
    get db(): Db {
      return read(db, "db");
    },
    get ctx(): ToolContext {
      return { db: read(db, "db"), outlineDir: read(dir, "dir"), projectId };
    },
  };
}
export { outlineTree, seedOutlineTree, seedOutlineTreeSingleScene, softDeleteNode, type OutlineSeedNode } from "./outline.js";
export { outlineShape, type OutlineChapterShape, type OutlineShape } from "./outline-shape.js";
export { seedChapterText } from "./chapter-text.js";
export { seedProjectConfig } from "./project.js";
export { proposalFactory } from "./proposals.js";
export { abortedSignal } from "./signal.js";
export { relationLinks } from "./relation-links.js";
export { timepointSeeder } from "./timepoint-seeder.js";
