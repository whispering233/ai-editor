// db 包测试装配基座（**唯一入口**）：约定与边界（DAMP 不 DRY、每导出 ≤2 参数、变体传数据不传开关、用例内断言本体）见 docs/design/build.md「测试装配（test-support）」。
// 迁移用例仍直用 `openDatabase` + `setUserVersion`（那是被测口径，不经本基座）。

export { tempDb } from "./temp-db.js";
export { columnNames, entityCount, tableNames, tableStructure } from "./schema-shape.js";
