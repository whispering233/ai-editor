import type Database from "better-sqlite3";
import { CREATE_TABLES_SQL } from "./tables.js";

export const SCHEMA_VERSION = 18;

export function createTables(db: Database.Database): void {
  db.exec(CREATE_TABLES_SQL);
}

export function getUserVersion(db: Database.Database): number {
  return db.pragma("user_version", { simple: true }) as number;
}

export function setUserVersion(db: Database.Database, version: number): void {
  if (!Number.isInteger(version)) {
    throw new Error(`setUserVersion: version 必须是整数，收到 ${String(version)}`);
  }
  db.pragma(`user_version = ${version}`);
}
