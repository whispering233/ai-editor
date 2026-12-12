import type { Db } from "../connection.js";
import type { Migration } from "./index.js";

const DROP_DECOMPOSE_TABLES_DDL = `
DROP TABLE IF EXISTS decompose_batches;
DROP TABLE IF EXISTS decompose_jobs;
`;

const migration011: Migration = {
  version: 11,
  up(db: Db) {
    db.exec(DROP_DECOMPOSE_TABLES_DDL);
  },
};

export default migration011;
