// 测试装配基座：表结构读取
//
// 只搬「机制」——读 PRAGMA / sqlite_master 拿实测结果，不绑定任何期望值：
// 列名清单 / 表名清单 / 列序表这类期望值逐字留在用例内（共享期望值会让「改表结构时
// 改常量即全绿」的回归静默，口径见 `docs/design/build.md` 的 DAMP 边界）。

import type { Db } from "../connection.js";

export interface TableStructure {
  columns: Array<{
    name: string;
    type: string;
    notNull: boolean;
    defaultValue: string | null;
    primaryKeyPosition: number;
  }>;
  indexes: Array<{ name: string; unique: boolean; partial: boolean; columns: string[] }>;
}

/** 表结构快照（独立比对用，不经 drizzle 声明层）；表不存在 = 空列空索引 */
export function tableStructure(d: Db, table: string): TableStructure {
  const columns = (d.pragma(`table_info(${table})`) as Array<{
    name: string;
    type: string;
    notnull: number;
    dflt_value: string | null;
    pk: number;
  }>).map((c) => ({
    name: c.name,
    type: c.type,
    notNull: c.notnull === 1,
    defaultValue: c.dflt_value,
    primaryKeyPosition: c.pk,
  }));
  const indexes = (d.pragma(`index_list(${table})`) as Array<{
    name: string;
    unique: number;
    origin: string;
    partial: number;
  }>)
    .filter((i) => i.origin === "c") // 只比对显式 CREATE INDEX；主键 autoindex 不算
    .map((i) => ({
      name: i.name,
      unique: i.unique === 1,
      partial: i.partial === 1,
      columns: (d.pragma(`index_info(${i.name})`) as Array<{ seqno: number; name: string }>)
        .sort((a, b) => a.seqno - b.seqno)
        .map((c) => c.name),
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)); // 码元比较（平台无关）
  return { columns, indexes };
}

/** 表列名（PRAGMA table_info，顺序 = DDL 列序）；表不存在 = 空数组 */
export function columnNames(d: Db, table: string): string[] {
  const rows = d.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.map((r) => r.name);
}

/** 业务表名清单（升序；sqlite_* 内部表排除） */
export function tableNames(d: Db): string[] {
  const rows = d
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>;
  return rows.map((r) => r.name);
}

/** entities 行数（迁移「存量数据不动」校验用） */
export function entityCount(d: Db): number {
  return (d.prepare("SELECT COUNT(*) AS c FROM entities").get() as { c: number }).c;
}
