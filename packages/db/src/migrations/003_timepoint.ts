// 迁移 003：时间标签点实体化（entities CHECK 扩为 6 种含 timepoint；event.data.time_label → timepoint 实体 + occurs_at 挂载）。
// 数据语义（只处理未软删事件 / 同名合并 / 移除 time_label 并刷 updated_at）见 docs/design/10-data-model.md §9，执行与回滚语义见同文件 §7。
// SQLite 无法 ALTER 改 CHECK ⇒ **必须**四步换表；无外键 + type 无 CHECK ⇒ 不涉及引用完整性；换表后 INSERT/UPDATE 必须重新 prepare（旧语句报 SQLITE_SCHEMA）。

import type { Db } from "../connection.js";
import type { Migration } from "./index.js";
import { generateEntityId, generateId } from "@whispering233/ai-editor-shared";
import { nowIso } from "../storage/atomic.js";

/** v3 entities 表 DDL——列序与 schema.ts 的 CREATE_TABLES_SQL 一致（id/type/name/data/sort_order/created_at/updated_at/deleted_at） */
const ENTITIES_V3_DDL = `
CREATE TABLE entities_v3 (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL CHECK(type IN ('character', 'setting', 'location', 'hook', 'event', 'timepoint')),
  name        TEXT NOT NULL,
  data        TEXT NOT NULL DEFAULT '{}',
  sort_order  INTEGER,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
)
`;

export default {
  version: 3,
  up: (db: Db) => {
 // 1. 建新表（v3 结构：CHECK 含 timepoint）
    db.exec(ENTITIES_V3_DDL);
 // 2. 拷数据（全部列原样复制；time_label 仍在 event.data 内，随后按语义迁移）
    db.exec(
      `INSERT INTO entities_v3 (id, type, name, data, sort_order, created_at, updated_at, deleted_at)
       SELECT id, type, name, data, sort_order, created_at, updated_at, deleted_at FROM entities`,
    );
 // 3. 删旧表
    db.exec("DROP TABLE entities");
 // 4. 新表更名为 entities（此后才能 prepare 针对 entities 的语句）
    db.exec("ALTER TABLE entities_v3 RENAME TO entities");

 // 迁移时间戳：应用层 ISO 8601 统一写入（时间约定，不用 SQLite datetime('now')）
    const now = nowIso();

 // 5. 数据迁移：time_label → timepoint + occurs_at（全部在 runMigrations 事务内）
    const events = db
      .prepare(
        `SELECT id, data FROM entities WHERE type = 'event' AND deleted_at IS NULL
         ORDER BY sort_order IS NULL, sort_order ASC, id ASC`,
      )
      .all() as Array<{ id: string; data: unknown }>;

    const insertTimepoint = db.prepare(
      `INSERT INTO entities (id, type, name, data, sort_order, created_at, updated_at)
       VALUES (?, 'timepoint', ?, '{}', ?, ?, ?)`,
    );
    const insertOccursAt = db.prepare(
      `INSERT INTO relation_records (id, source_type, source_id, target_type, target_id, relation_type, created_at, updated_at)
       VALUES (?, 'timepoint', ?, 'event', ?, 'occurs_at', ?, ?)`,
    );
    const updateEventData = db.prepare("UPDATE entities SET data = ?, updated_at = ? WHERE id = ?");

 /** trim 后标签 → 已建 timepoint（同名合并映射） */
    const timepointByLabel = new Map<string, string>();
    let nextOrder = 0;

    for (const event of events) {
 // data 坏行防御：非法 JSON / 非对象 → 跳过（不建关系、不改 data），其余事件不受影响
      let parsed: unknown = null;
      if (typeof event.data === "string") {
        try {
          parsed = JSON.parse(event.data);
        } catch {
          parsed = null;
        }
      }
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) continue;
      const record = parsed as Record<string, unknown>;
      const label = record.time_label;
 // 非字符串 / trim 后为空 → 未挂载（等价旧「未标注时间」），不建关系、不改 data
      if (typeof label !== "string" || label.trim() === "") continue;
      const name = label.trim();

      let tpId = timepointByLabel.get(name);
      if (tpId === undefined) {
 // 同名合并：首个出现的组新建 timepoint（id 沿用 createEntity 的 generateEntityId 机制 → tp- 前缀）
        tpId = generateEntityId("timepoint");
        timepointByLabel.set(name, tpId);
        insertTimepoint.run(tpId, name, nextOrder, now, now);
        nextOrder += 1;
      }
 // occurs_at 挂载关系（id 沿用 db 关系生成机制 generateId("rel-")，与 createRelation 同款）
      insertOccursAt.run(generateId("rel-"), tpId, event.id, now, now);
 // 从 data 移除 time_label + 刷新 updated_at（迁移改写数据，版本戳刷新使旧提案快照失效）
      delete record.time_label;
      updateEventData.run(JSON.stringify(record), now, event.id);
    }
  },
} satisfies Migration;
