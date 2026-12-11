// 备份命名统计段（人物 / 设定 / 章）——未软删口径（统计对象与“不含回收站”口径单源 = docs/api/20-api-backup.md「设备与统计」）。
// 调用时机 = 备份打包之前（同一连接、同一时刻视角）；统计描述的是**备份内容** ⇒ 重命名备份时一律沿用原文件名里的统计段，**不得**用当前项目状态重算（见 server `renameBackup`）。

import type { BackupStats, OutlineFileTree } from "@whispering233/ai-editor-shared";
import { and, count, eq, isNull } from "drizzle-orm";
import type { Db } from "../connection.js";
import { queryDb } from "../query-db.js";
import { readOutlineFile } from "../storage/outline.js";
import { entities } from "../tables.js";

/** 非软删实体计数（单条 COUNT 查询；类型取值域与 entities CHECK 约束同域） */
function countEntities(db: Db, type: "character" | "setting"): number {
  const row = queryDb(db)
    .select({ n: count() })
    .from(entities)
    .where(and(eq(entities.type, type), isNull(entities.deleted_at)))
    .get();
  return row?.n ?? 0;
}

/** 未软删章节点计数（根下可挂卷或直挂章；卷内为章） */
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

/** 备份命名用的规模快照（未软删口径）：data.db 的实体计数 + 项目目录 outline.json 的章计数。
 * outline.json 损坏时 `readOutlineFile` 抛错（与备份管道一致：不静默产出半成品备份）。 */
export function getBackupStats(db: Db, dir: string): BackupStats {
  return {
    characters: countEntities(db, "character"),
    settings: countEntities(db, "setting"),
    chapters: countChapters(readOutlineFile(dir).children),
  };
}
