import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type Database from "better-sqlite3";

const cache = new WeakMap<Database.Database, BetterSQLite3Database>();

export function queryDb(db: Database.Database): BetterSQLite3Database {
  let q = cache.get(db);
  if (q === undefined) {
    q = drizzle(db);
    cache.set(db, q);
  }
  return q;
}