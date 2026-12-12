import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";

import { closeDatabase, openDatabase, type Db } from "../connection.js";
import { DATA_DB_FILE_NAME } from "../queries/migration.js";

const RM_OPTIONS = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 } as const;

export interface TempDb {
  readonly dir: string;
  readonly dbPath: string;
  open(name?: string): Db;
  track(db: Db): Db;
}

export function tempDb(prefix: string): TempDb {
  let dir: string | undefined;
  let opened: Db[] = [];
  const ensureDir = (): string => (dir ??= mkdtempSync(join(tmpdir(), prefix)));

  afterEach(() => {
    for (const db of opened) closeDatabase(db);
    opened = [];
    if (dir !== undefined) rmSync(dir, RM_OPTIONS);
    dir = undefined;
  });

  return {
    get dir(): string {
      return ensureDir();
    },
    get dbPath(): string {
      return join(ensureDir(), DATA_DB_FILE_NAME);
    },
    open(name = DATA_DB_FILE_NAME): Db {
      const db = openDatabase(join(ensureDir(), name));
      opened.push(db);
      return db;
    },
    track(db: Db): Db {
      opened.push(db);
      return db;
    },
  };
}
