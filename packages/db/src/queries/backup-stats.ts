import type { BackupStats, OutlineFileTree } from "@whispering233/ai-editor-shared";
import { and, count, eq, isNull } from "drizzle-orm";
import type { Db } from "../connection.js";
import { queryDb } from "../query-db.js";
import { readOutlineFile } from "../storage/outline.js";
import { entities } from "../tables.js";

function countEntities(db: Db, type: "character" | "setting"): number {
  const row = queryDb(db)
    .select({ n: count() })
    .from(entities)
    .where(and(eq(entities.type, type), isNull(entities.deleted_at)))
    .get();
  return row?.n ?? 0;
}

function countChapters(children: OutlineFileTree["children"]): number {
  let n = 0;
  for (const node of children) {
    if (node.type === "chapter") {
      if (node.deleted !== true) n += 1;
      continue;
    }
    for (const chapter of node.children ?? []) {
      if (chapter.deleted !== true) n += 1;
    }
  }
  return n;
}

export function getBackupStats(db: Db, dir: string): BackupStats {
  return {
    characters: countEntities(db, "character"),
    settings: countEntities(db, "setting"),
    chapters: countChapters(readOutlineFile(dir).children),
  };
}
