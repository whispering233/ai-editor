import { simpleMigration } from "./migration-factory.js";

const DROP_DECOMPOSE_TABLES_DDL = `
DROP TABLE IF EXISTS decompose_batches;
DROP TABLE IF EXISTS decompose_jobs;
`;

const migration011 = simpleMigration(11, DROP_DECOMPOSE_TABLES_DDL);

export default migration011;
