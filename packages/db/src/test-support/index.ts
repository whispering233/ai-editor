// db 包测试装配基座（唯一入口）
//
// 约定与边界见 `docs/design/build.md`「测试装配（test-support）」：
// - 只搬「与所测行为无关的装配不变量」；断言顺序、文档逐字键集表、旧版本 fixture 留在用例内
//   （DAMP，不是 DRY）。
// - 每个导出最多 2 个参数；变体传数据不传开关。
// - 迁移用例仍直用 `openDatabase` + `setUserVersion`（那是被测口径）。

export { tempDb } from "./temp-db.js";
export type { TempDb } from "./temp-db.js";
export { columnNames, entityCount, tableNames, tableStructure } from "./schema-shape.js";
export type { TableStructure } from "./schema-shape.js";
