import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach } from "vitest";
import { closeDatabase, openDatabase, type Db } from "@whispering233/ai-editor-db";

export interface ToolFixture {
  readonly dir: string;
  readonly db: Db;
}

export function tempToolFixture(prefix: string): ToolFixture {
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
  };
}
export { seedOutlineTree, seedOutlineTreeSingleScene, softDeleteNode } from "./outline.js";
export { seedOutlineTreeSingleSceneCompact } from "./outline-compact.js";
