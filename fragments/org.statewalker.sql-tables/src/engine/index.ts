// What an application gives this fragment (`useDuckDb`), and the engine itself, for other fragments.

export { type Answer, Database, type Table } from "./database.js";
export { type DuckDbParts, duckDbParts, fetchDuckDb, hasDuckDb, useDuckDb } from "./parts.js";
