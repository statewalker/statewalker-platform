export type Kind = "csv" | "parquet" | "xlsx" | "json" | "arrow";
/** How the name of a database of files ends, and of a query kept in a file. */
export declare const DATABASE = ".database.json";
export declare const isDatabase: (name: string) => boolean;
export declare const isQuery: (name: string) => boolean;
/** The kind of a file; undefined for one that is no table, "xls" for Excel's old format. */
export declare function kindOf(name: string): Kind | "xls" | undefined;
/** The name of the file at `uri`. */
export declare function nameIn(uri: string): string;
//# sourceMappingURL=kinds.d.ts.map
