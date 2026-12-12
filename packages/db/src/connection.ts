import Database from "better-sqlite3";
import { createTables } from "./schema.js";

export type Db = Database.Database;

export function openDatabase(path: string): Db {
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = FULL");
  createTables(db);
  return db;
}

export function closeDatabase(db: Db): void {
  if (db.open) {
    db.close();
  }
}

export function withTransaction<T>(db: Db, fn: () => T): T {
  return db.transaction(fn)();
}
