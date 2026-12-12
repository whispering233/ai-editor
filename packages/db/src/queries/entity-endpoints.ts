import { inArray } from "drizzle-orm";
import { entities } from "../tables.js";
import { queryDb } from "../query-db.js";
import type { Db } from "../connection.js";

export interface EntityEndpointState {
  name: string;
  deletedAt: string | null;
}

export function loadEntityEndpoints(db: Db, ids: readonly string[]): Map<string, EntityEndpointState> {
  const endpoints = new Map<string, EntityEndpointState>();
  if (ids.length === 0) return endpoints;
  const rows = queryDb(db)
    .select({ id: entities.id, name: entities.name, deleted_at: entities.deleted_at })
    .from(entities)
    .where(inArray(entities.id, [...ids]))
    .all();
  for (const row of rows) endpoints.set(row.id, { name: row.name, deletedAt: row.deleted_at });
  return endpoints;
}
