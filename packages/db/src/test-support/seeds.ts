import type { Db } from "../connection.js";

const SEED_TIME = "2026-08-01T00:00:00Z";

export function seedDeltaRow(
  db: Db,
  input: { targetId: string; id?: string; nodeId?: string; time?: string },
): void {
  const time = input.time ?? SEED_TIME;
  db.prepare(
    'INSERT INTO delta_records (id, node_id, target_type, target_id, changes, description, "order", created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(
    input.id ?? `delta-${input.targetId}`,
    input.nodeId ?? "sc-1",
    "character",
    input.targetId,
    "[]",
    "测试",
    1,
    time,
    time,
  );
}

export function seedRelationRow(
  db: Db,
  input: { targetId: string; id?: string; sourceId?: string; time?: string },
): void {
  const time = input.time ?? SEED_TIME;
  db.prepare(
    "INSERT INTO relation_records (id, source_type, source_id, target_type, target_id, relation_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(
    input.id ?? `rel-${input.targetId}`,
    "character",
    input.sourceId ?? "char-seed",
    "hook",
    input.targetId,
    "involves",
    time,
    time,
  );
}

export interface EntityRowSeed {
  id: string;
  type: string;
  name?: string;
  time?: string;
}

export function seedEntityRow(db: Db, seed: EntityRowSeed): void {
  const time = seed.time ?? SEED_TIME;
  db.prepare("INSERT INTO entities (id, type, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(
    seed.id,
    seed.type,
    seed.name ?? seed.id,
    time,
    time,
  );
}
