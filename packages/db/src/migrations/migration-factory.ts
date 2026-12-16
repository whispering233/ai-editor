import type { Db } from "../connection.js";

export interface SimpleMigration {
  version: number;
  up: (db: Db) => void;
}

export function simpleMigration(version: number, ddl: string): SimpleMigration {
  return {
    version,
    up(db: Db) {
      db.exec(ddl);
    },
  };
}
