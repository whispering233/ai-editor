import type { ToolContext } from "../context.js";

const SEED_NOW = "2026-08-01T00:00:00Z";

export function timepointSeeder(fixture: { readonly db: ToolContext["db"] }, prefix: string) {
  return (names: string[]): string[] =>
    names.map((name, i) => {
      const id = `${prefix}${i}`;
      fixture.db.prepare(
        `INSERT INTO entities (id, type, name, sort_order, created_at, updated_at)
         VALUES (?, 'timepoint', ?, ?, ?, ?)`,
      ).run(id, name, i, SEED_NOW, SEED_NOW);
      return id;
    });
}
