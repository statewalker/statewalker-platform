// What DuckDB answers (Arrow) as plain JSON values and plain words for their types.

/** An Arrow type, as far as it is read here (apache-arrow's `Type`). */
export interface ArrowType {
  typeId: number;
  scale?: number;
  unit?: number;
  children?: { name: string; type: ArrowType }[] | null;
}

const NAMES: Record<number, string> = {
  2: "number",
  3: "number",
  4: "bytes",
  5: "text",
  6: "true or false",
  7: "number",
  8: "date",
  9: "time",
  10: "date and time",
  11: "interval",
  12: "list",
  13: "record",
  16: "list",
  17: "record",
  19: "bytes",
  20: "text",
};
export const typeName = (type: ArrowType) => NAMES[type.typeId] ?? "other";

/** A whole number as a number, or as its digits where a number would not hold them all. */
const whole = (value: bigint) =>
  value >= Number.MIN_SAFE_INTEGER && value <= Number.MAX_SAFE_INTEGER
    ? Number(value)
    : value.toString();

/** A decimal: its 128 bits, the lowest first, and how many of its digits are behind the point. */
function decimal(words: Uint32Array, scale: number): number | string {
  let bits = 0n;
  for (let i = words.length - 1; i >= 0; i--) bits = (bits << 32n) | BigInt(words[i] as number);
  const size = BigInt(words.length * 32);
  const value = BigInt.asIntN(Number(size), bits);
  if (!scale) return whole(value);
  const digits = (value < 0n ? -value : value).toString().padStart(scale + 1, "0");
  const text = `${value < 0n ? "-" : ""}${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
  // a number that writes the same digits, else the digits
  return digits.length <= 15 ? Number(text) : text;
}

const day = (ms: number) => (Number.isFinite(ms) ? new Date(ms).toISOString() : "");
const clock = (micros: number) => {
  const text = new Date(Math.floor(micros / 1000)).toISOString().slice(11, 23);
  return text.replace(/\.000$/, "");
};

/** A value without parts, of an Arrow column, as JSON. */
function plain(value: unknown, type: ArrowType): unknown {
  if (value === null || value === undefined) return null;
  switch (type.typeId) {
    case 7:
      return decimal(value as Uint32Array, type.scale ?? 0);
    case 8:
      return day(Number(value)).replace(/T.*/, "");
    case 9:
      return clock(Number(value) * ([1e6, 1e3, 1, 1e-3][type.unit ?? 2] as number));
    case 10:
      return day(Number(value))
        .replace("T", " ")
        .replace(/(\.000)?Z$/, "");
    default:
      return json(value);
  }
}

/** A value that has no parts, or whose parts have no type of their own. */
function json(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return whole(value);
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (value instanceof Uint8Array)
    return `\\x${Array.from(value.subarray(0, 64), (b) => b.toString(16).padStart(2, "0")).join("")}${value.length > 64 ? "…" : ""}`;
  return typeof value === "object" ? JSON.parse(JSON.stringify(value)) : value;
}

/** An Arrow column of one batch, as far as it is read here. */
export interface ArrowColumn {
  type: ArrowType;
  get(row: number): unknown;
  getChildAt(i: number): ArrowColumn | null;
  data: readonly { values?: ArrayLike<number>; valueOffsets?: ArrayLike<number> }[];
}

const count = (n: number, one: string) => (n ? [`${n} ${one}${Math.abs(n) === 1 ? "" : "s"}`] : []);

/** An interval in DuckDB's own words: `1 year 2 months 3 days 02:00:00`. */
function interval(values: ArrayLike<number>, row: number): string {
  const [months = 0, days = 0, low = 0, high = 0] = Array.from(
    { length: 4 },
    (_, i) => values[row * 4 + i],
  );
  const nanos = (BigInt(high) << 32n) | BigInt(low >>> 0);
  const micros = Number((nanos < 0n ? -nanos : nanos) / 1000n);
  const [hours, rest] = [Math.floor(micros / 3.6e9), micros % 3.6e9];
  const time = `${nanos < 0n ? "-" : ""}${String(hours).padStart(2, "0")}:${clock(rest).slice(3)}`;
  const parts = [
    ...count(Math.trunc(months / 12), "year"),
    ...count(months % 12, "month"),
    ...count(days, "day"),
    ...(micros ? [time] : []),
  ];
  return parts.join(" ") || "00:00:00";
}

/** The value at `row` of `column` as JSON; what is in a list, a record or a map by its own type. */
export function valueAt(column: ArrowColumn, row: number): unknown {
  const value = column.get(row);
  if (value === null || value === undefined) return null;
  const { type } = column;
  const { values, valueOffsets } = column.data[0] ?? {};
  const child = (i: number) => column.getChildAt(i) as ArrowColumn;
  const range = <T>(get: (i: number) => T): T[] => {
    const size = (value as { length?: number; size?: number }).length ?? 0;
    const from = valueOffsets ? (valueOffsets[row] as number) : row * size;
    const to = valueOffsets ? (valueOffsets[row + 1] as number) : from + size;
    return Array.from({ length: to - from }, (_, i) => get(from + i));
  };
  switch (type.typeId) {
    case 11:
      return values ? interval(values, row) : null;
    case 12:
    case 16: {
      const items = child(0);
      return range((i) => valueAt(items, i));
    }
    case 13:
      return Object.fromEntries(
        (type.children ?? []).map(({ name }, i) => [name, valueAt(child(i), row)]),
      );
    case 17: {
      const entries = child(0);
      const [keys, items] = [entries.getChildAt(0), entries.getChildAt(1)] as ArrowColumn[];
      return Object.fromEntries(
        range((i) => {
          const key = valueAt(keys as ArrowColumn, i);
          return [
            typeof key === "object" ? JSON.stringify(key) : String(key),
            valueAt(items as ArrowColumn, i),
          ];
        }),
      );
    }
    default:
      return plain(value, type);
  }
}
