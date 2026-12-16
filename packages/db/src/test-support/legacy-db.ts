import Database from "better-sqlite3";

import { openDatabase, type Db } from "../connection.js";
import { setUserVersion } from "../schema.js";
import type { TempDb } from "./temp-db.js";

export interface LegacyDbSpec {
  path?: string;
  version: number;
  bare?: string;
  exec?: readonly string[];
  seed?: (db: Db) => void;
}

export function legacyDbAt(temp: TempDb, spec: LegacyDbSpec): Db {
  const path = spec.path ?? temp.dbPath;
  const db = spec.bare === undefined ? openDatabase(path) : new Database(path);
  temp.track(db);
  if (spec.bare !== undefined) db.exec(spec.bare);
  for (const sql of spec.exec ?? []) db.exec(sql);
  spec.seed?.(db);
  setUserVersion(db, spec.version);
  return db;
}
