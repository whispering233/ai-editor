export { tempDb } from "./temp-db.js";
export { columnNames, entityCount, tableNames, tableStructure, type TableStructure } from "./schema-shape.js";
export { outlineSeed, softDeleteOutlineNode } from "./outline.js";
export { seedDeltaRow, seedRelationRow, seedEntityRow } from "./seeds.js";
export { legacyDbAt } from "./legacy-db.js";
export {
  ANNOTATION_V17_DDL,
  DELTA_RECORDS_V3_DDL,
  ENTITIES_V1_DDL,
  ENTITIES_V2_DDL,
  ENTITIES_V3_DDL,
  RELATION_RECORDS_V1_DDL,
} from "./legacy-ddl.js";
export { entityDataOf, entityUpdatedAtOf, rawEntityRow } from "./row-readers.js";
