/** An Arrow type, as far as it is read here (apache-arrow's `Type`). */
export interface ArrowType {
  typeId: number;
  scale?: number;
  unit?: number;
  children?:
    | {
        name: string;
        type: ArrowType;
      }[]
    | null;
}
export declare const typeName: (type: ArrowType) => string;
/** An Arrow column of one batch, as far as it is read here. */
export interface ArrowColumn {
  type: ArrowType;
  get(row: number): unknown;
  getChildAt(i: number): ArrowColumn | null;
  data: readonly {
    values?: ArrayLike<number>;
    valueOffsets?: ArrayLike<number>;
  }[];
}
/** The value at `row` of `column` as JSON; what is in a list, a record or a map by its own type. */
export declare function valueAt(column: ArrowColumn, row: number): unknown;
//# sourceMappingURL=values.d.ts.map
