import type { Db } from "../connection.js";

export function entityDataOf(db: Db, id: string): Record<string, unknown> | null {
  const row = db.prepare("SELECT data FROM entities WHERE id = ?").get(id) as { data: string } | undefined;
  if (row === undefined) return null;
  try {
    return JSON.parse(row.data) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function entityUpdatedAtOf(db: Db, id: string): string {
  return (db.prepare("SELECT updated_at FROM entities WHERE id = ?").get(id) as { updated_at: string }).updated_at;
}

export function rawEntityRow(db: Db, id: string): Record<string, unknown> {
  return db.prepare("SELECT * FROM entities WHERE id = ?").get(id) as Record<string, unknown>;
}
