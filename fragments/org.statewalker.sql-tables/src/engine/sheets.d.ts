export interface Sheet {
  name: string;
  /** The table it is wanted as; absent when every tab is one. */
  as?: string;
  /** The table's cells, `A3:F120`; absent when the tab is empty. */
  range?: string;
  /** Whether its first row are the names of its columns; absent where that is not known. */
  header?: boolean;
  /** How many of its cells are formulas saved without their results, which read as empty. */
  unsaved: number;
}
interface Row {
  at: number;
  /** The columns that hold something, in order. A year may name a column, as a text does. */
  filled: {
    column: number;
    kind: "text" | "year" | "other";
  }[];
}
/** Reads a tab's rows as its XML comes. */
declare class Rows {
  #private;
  first: Row[];
  last: number;
  /** The first and the last column that hold something below the rows of `first`. */
  left: number;
  right: number;
  unsaved: number;
  add(bytes: Uint8Array, final: boolean): void;
}
/** The table among a tab's rows: it starts at the first row nearly as wide as the widest (a title, a
 * date and a note above it fill a cell or two). `range` says its cells instead. */
export declare function tableAt(
  { first, last, left, right }: Pick<Rows, "first" | "last" | "left" | "right">,
  range?: string,
): Omit<Sheet, "name" | "unsaved">;
/** A table wanted of a file: the tab it is, the first when it says none, and its cells there. */
export interface Wanted {
  name: string;
  sheet?: string;
  range?: string;
}
/** The tabs of the file, in its order; the cells of a tab's table as `ranges` say, where they do.
 * With `wanted`, those tables alone, in that order; one whose tab is gone has no cells. */
export declare function sheetsOf(
  file: Uint8Array,
  ranges?: Readonly<Record<string, string>>,
  wanted?: readonly Wanted[],
): Promise<
  (Sheet & {
    gone?: true;
  })[]
>;
//# sourceMappingURL=sheets.d.ts.map
